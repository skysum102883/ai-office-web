"use strict";

/*
 * AI 비서실 대시보드.
 * 이 파일에는 비밀값이 없습니다. 설정은 config.js(릴레이 주소, 구글 클라이언트 ID)뿐이고,
 * 세션 토큰은 sessionStorage에만 저장합니다.
 */
(function () {
  const CFG = window.AI_OFFICE_CONFIG || {};
  const RELAY = String(CFG.RELAY_URL || "").trim().replace(/\/+$/, "");
  const CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || "").trim();

  const ORDER_POLL_MS = 25000;
  const ROOM_POLL_MS = 28000;

  const K = {
    token: "aio_web_token",
    email: "aio_web_email",
    orders: "aio_web_orders",
    turns: "aio_web_turns",
    mode: "aio_web_mode",
    roomTarget: "aio_web_room_target",
  };

  const AGENTS = {
    pickle: { name: "서연", avatar: "🥒", cls: "pickle" },
    muse: { name: "원영", avatar: "🎼", cls: "muse" },
  };

  const MODES = ["single", "meeting", "lounge"];

  const state = {
    token: sessionStorage.getItem(K.token) || "",
    email: sessionStorage.getItem(K.email) || "",
    tab: "order",
    orderTarget: "muse",
    orders: readJSON(K.orders, []),
    feed: [],
    feedSignature: "",
    mode: parseMode(sessionStorage.getItem(K.mode)),
    turns: parseTurns(sessionStorage.getItem(K.turns)),
    roomTarget: sessionStorage.getItem(K.roomTarget) || "muse",
    hidden: new Set(),
    previousHidden: new Set(),
    orderTimer: null,
    roomTimer: null,
    officeTimer: null,
    acked: new Set(),
    acking: new Set(),
    googleReady: false,
  };

  // ---------------------------------------------------------------- helpers
  function $(id) {
    return document.getElementById(id);
  }

  function readJSON(key, fallback) {
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return fallback;
      const value = JSON.parse(raw);
      return Array.isArray(value) ? value : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      /* 저장 공간이 없어도 화면은 계속 동작합니다. */
    }
  }

  function parseTurns(raw) {
    const allowed = [4, 6, 8];
    const value = Number(raw);
    return allowed.indexOf(value) >= 0 ? value : 4;
  }

  function parseMode(raw) {
    return MODES.indexOf(raw) >= 0 ? raw : "single";
  }

  function isLoungeMode() {
    return state.mode === "lounge";
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function agentFor(source) {
    return source === "pickle" ? AGENTS.pickle : AGENTS.muse;
  }

  function targetLabel(target) {
    return target === "pickle" ? AGENTS.pickle.name : AGENTS.muse.name;
  }

  function formatTime(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  }

  function splitMeetingMessage(message) {
    const text = String(message || "");
    const firstLine = text.split("\n", 1)[0];
    const match = firstLine.match(/^\[자동 회의\s+(\d+)\s*\/\s*(\d+)\]\s*주제:\s*(.*)$/);
    if (!match) return { turn: null, max: null, topic: text };
    const rest = text.slice(firstLine.length).replace(/^\n+/, "");
    return {
      turn: Number(match[1]),
      max: Number(match[2]),
      topic: match[3].trim(),
      body: rest,
    };
  }

  // 티타임 항목인가? kind가 없는 예전 항목은 머리말로 알아냅니다.
  function isLoungeItem(item) {
    if (!item) return false;
    if (item.kind) return item.kind === "lounge";
    return /^\[(자유 대화|티타임)/.test(String(item.message || ""));
  }

  // 서버가 따로 보관한 user_message가 없으면 인용문에서 원문을 되살립니다.
  function loungeText(item) {
    if (item && item.user_message) return item.user_message;
    const lines = String((item && item.message) || "").split("\n");
    const quoted = lines
      .filter(function (line) {
        return line.trim().indexOf(">") === 0;
      })
      .map(function (line) {
        return line.replace(/^>\s?/, "");
      })
      .join("\n")
      .trim();
    return quoted || lines.slice(1).join("\n").trim() || String((item && item.message) || "");
  }

  function toast(message, isError) {
    const node = $("toast");
    node.textContent = message;
    node.className = "toast" + (isError ? " is-error" : "");
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () {
      node.hidden = true;
    }, 3800);
  }

  // ------------------------------------------------------------------- api
  async function api(path, options) {
    const opts = options || {};
    const headers = {};
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (state.token) headers["Authorization"] = "Bearer " + state.token;
    let response;
    try {
      response = await fetch(RELAY + path, {
        method: opts.method || "GET",
        headers: headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      });
    } catch (error) {
      throw new Error("릴레이 서버에 연결하지 못했습니다.");
    }
    let data = {};
    try {
      data = await response.json();
    } catch (error) {
      data = {};
    }
    if (response.status === 401) {
      signOut("세션이 만료됐습니다. 다시 로그인해 주세요.");
      throw new Error("unauthorized");
    }
    if (!response.ok) {
      const detail = data && data.detail;
      throw new Error(
        typeof detail === "string" ? detail : "요청을 처리하지 못했습니다. (" + response.status + ")"
      );
    }
    return data;
  }

  // ----------------------------------------------------------- login gate
  function loadGoogleScript() {
    return new Promise(function (resolve, reject) {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        resolve();
        return;
      }
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = function () {
        resolve();
      };
      script.onerror = function () {
        reject(new Error("구글 로그인 스크립트를 불러오지 못했습니다."));
      };
      document.head.appendChild(script);
    });
  }

  async function setupGoogle() {
    if (state.googleReady) return;
    await loadGoogleScript();
    window.google.accounts.id.initialize({
      client_id: CLIENT_ID,
      callback: handleGoogleCredential,
      auto_select: false,
      cancel_on_tap_outside: true,
    });
    window.google.accounts.id.renderButton($("google-button"), {
      type: "standard",
      theme: "filled_black",
      size: "large",
      shape: "pill",
      text: "signin_with",
      logo_alignment: "left",
      locale: "ko",
    });
    state.googleReady = true;
  }

  async function handleGoogleCredential(response) {
    const error = $("login-error");
    error.hidden = true;
    if (!response || !response.credential) return;
    try {
      const result = await fetch(RELAY + "/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: response.credential }),
      });
      const data = await result.json().catch(function () {
        return {};
      });
      if (!result.ok) {
        if (result.status === 403) {
          setLoginError("허용 목록에 없는 계정입니다. ALLOWED_EMAILS를 확인해 주세요.");
        } else if (result.status === 503) {
          setLoginError("릴레이에 GOOGLE_CLIENT_ID가 설정되지 않았습니다.");
        } else {
          setLoginError(
            "구글 토큰을 확인하지 못했습니다." +
              (data && data.detail ? " (" + data.detail + ")" : " 다시 시도해 주세요.")
          );
        }
        return;
      }
      sessionStorage.setItem(K.token, data.token);
      sessionStorage.setItem(K.email, data.email || "");
      state.token = data.token;
      state.email = data.email || "";
      await enterApp();
    } catch (failure) {
      setLoginError("로그인 요청이 실패했습니다. 잠시 후 다시 시도해 주세요.");
    }
  }

  function setLoginError(message) {
    const node = $("login-error");
    node.textContent = message;
    node.hidden = false;
  }

  function showLogin(message) {
    $("boot").hidden = true;
    $("screen-app").hidden = true;
    $("screen-login").hidden = false;
    if (message) setLoginError(message);
    setupGoogle().catch(function (error) {
      setLoginError(error.message);
    });
  }

  function signOut(message) {
    clearTimeout(state.orderTimer);
    clearTimeout(state.roomTimer);
    clearTimeout(state.officeTimer);
    closeIntelSheet();
    state.token = "";
    state.email = "";
    state.orders = [];
    state.feed = [];
    state.feedSignature = "";
    state.acked = new Set();
    sessionStorage.removeItem(K.token);
    sessionStorage.removeItem(K.email);
    sessionStorage.removeItem(K.orders);
    $("order-list").textContent = "";
    $("chat").textContent = "";
    showLogin(message || "");
    if (window.google && window.google.accounts && window.google.accounts.id) {
      window.google.accounts.id.disableAutoSelect();
    }
  }

  async function enterApp() {
    $("boot").hidden = true;
    $("screen-login").hidden = true;
    $("screen-app").hidden = false;
    $("who").textContent = state.email || "";
    $("who").title = state.email || "";
    applyMode();
    applyOrderTarget();
    renderOrders();
    try {
      await syncRoom({ force: true });
    } catch (error) {
      /* 첫 동기화 실패는 조용히 넘기고 28초 뒤 다시 시도합니다. */
    }
    if (state.tab === "order") pollOrders();
    else scheduleRoom();
  }

  // -------------------------------------------------------------- order tab
  function applyOrderTarget() {
    document.querySelectorAll("#target-pick .seg").forEach(function (button) {
      button.classList.toggle("is-active", button.dataset.target === state.orderTarget);
    });
    const hint = $("order-hint");
    if (hint) {
      hint.textContent =
        targetLabel(state.orderTarget) + "에게 한 번 묻습니다. 보낸 뒤 25초마다 답을 확인합니다.";
    }
    const input = $("order-input");
    if (input) {
      input.placeholder = targetLabel(state.orderTarget) + "에게 한 번 묻습니다";
    }
  }

  function persistOrders() {
    writeJSON(
      K.orders,
      state.orders.map(function (order) {
        return {
          id: order.id,
          message: order.message,
          target: order.target,
          status: order.status,
          reply: order.reply,
          at: order.at,
        };
      })
    );
  }

  function renderOrders() {
    const list = $("order-list");
    list.textContent = "";
    $("order-count").textContent = String(state.orders.length);
    if (!state.orders.length) {
      list.appendChild(el("li", "order__empty", "아직 보낸 지시가 없습니다."));
      return;
    }
    state.orders.forEach(function (order) {
      const item = el("li", "order");
      const head = el("div", "order__head");
      const chip = el(
        "span",
        "chip chip--" + (order.target === "pickle" ? "pickle" : "muse"),
        targetLabel(order.target)
      );
      head.appendChild(chip);
      const statusChip = el(
        "span",
        "chip " + (order.status === "done" ? "chip--done" : "chip--wait"),
        order.status === "done" ? "답변 도착" : "답변 대기"
      );
      head.appendChild(statusChip);
      head.appendChild(el("span", "order__time", formatTime(order.at)));
      item.appendChild(head);
      item.appendChild(el("div", "order__body", order.message));
      if (order.reply) {
        item.appendChild(el("div", "order__reply", order.reply));
      }
      list.appendChild(item);
    });
  }

  async function pollOrders() {
    clearTimeout(state.orderTimer);
    if (state.tab !== "order") return;
    const pending = state.orders.filter(function (order) {
      return order.status === "pending";
    });
    if (!pending.length) return;
    try {
      const data = await api("/api/agent-chat/feed?limit=200");
      const byId = new Map();
      (data.items || []).forEach(function (item) {
        byId.set(item.id, item);
      });
      pending.forEach(function (order) {
        const item = byId.get(order.id);
        if (!item) return;
        if (item.status === "done" && item.reply) {
          order.status = "done";
          order.reply = item.reply;
        }
      });
      persistOrders();
      renderOrders();
      await ackVisibleOrders();
    } catch (error) {
      /* 다음 차례에 다시 시도합니다. */
    }
    scheduleOrder();
  }

  function scheduleOrder() {
    clearTimeout(state.orderTimer);
    if (state.tab !== "order") return;
    const waiting = state.orders.some(function (order) {
      return order.status === "pending";
    });
    if (!waiting) return;
    state.orderTimer = setTimeout(pollOrders, ORDER_POLL_MS);
  }

  async function ackVisibleOrders() {
    if (state.tab !== "order" || document.hidden) return;
    const ids = state.orders
      .filter(function (order) {
        return order.status === "done" && order.reply;
      })
      .map(function (order) {
        return order.id;
      });
    await ackItems(ids);
  }

  async function submitOrder(event) {
    event.preventDefault();
    const input = $("order-input");
    const text = input.value.trim();
    if (!text) return;
    const button = event.target.querySelector("button[type=submit]");
    if (button) button.disabled = true;
    try {
      const data = await api("/api/muse-chat/send", {
        method: "POST",
        body: {
          message: text,
          source: state.orderTarget === "pickle" ? "pickle" : "web",
        },
      });
      const item = data.item;
      state.orders.unshift({
        id: item.id,
        message: text,
        target: state.orderTarget,
        status: "pending",
        reply: null,
        at: item.created_at,
      });
      persistOrders();
      input.value = "";
      autoGrow(input);
      renderOrders();
      scheduleOrder();
      toast(targetLabel(state.orderTarget) + "에게 전달했습니다.");
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  // --------------------------------------------------------------- chat tab
  function groupItems(items) {
    const groups = [];
    const byMeeting = new Map();
    items.forEach(function (item) {
      if (!item.meeting_id) {
        groups.push({ meetingId: null, items: [item], complete: item.status === "done" });
        return;
      }
      let group = byMeeting.get(item.meeting_id);
      if (!group) {
        group = { meetingId: item.meeting_id, items: [], complete: false };
        byMeeting.set(item.meeting_id, group);
        groups.push(group);
      }
      group.items.push(item);
    });
    byMeeting.forEach(function (group) {
      group.items.sort(function (a, b) {
        return (a.turn_index || 1) - (b.turn_index || 1);
      });
      group.complete = group.items.every(function (item) {
        return item.status === "done";
      });
    });
    return groups;
  }

  function meBubble(text, item, badge, caption) {
    const node = el("li", "msg msg--me");
    const col = el("div", "msg__col");
    const bubble = el("div", "bubble bubble--me", text);
    const meta = el("div", "bubble__meta");
    if (badge) meta.appendChild(el("span", "turnbadge", badge));
    meta.appendChild(el("span", null, formatTime(item.created_at)));
    bubble.appendChild(meta);
    col.appendChild(bubble);
    if (caption) col.appendChild(el("div", "msg__name", caption));
    node.appendChild(col);
    return node;
  }

  function agentBubble(item) {
    const agent = agentFor(item.source);
    const node = el("li", "msg msg--agent");
    node.appendChild(el("div", "msg__avatar", agent.avatar));
    const col = el("div", "msg__col");
    const label = el("div", "msg__name");
    label.appendChild(el("span", null, agent.name));
    col.appendChild(label);
    const bubble = el("div", "bubble bubble--" + agent.cls, item.reply);
    const meta = el("div", "bubble__meta");
    if (isLoungeItem(item)) {
      meta.appendChild(el("span", "turnbadge turnbadge--lounge", "☕ 티타임"));
    } else if (item.meeting_id && item.max_turns > 1) {
      meta.appendChild(el("span", "turnbadge", item.turn_index + "/" + item.max_turns));
    }
    meta.appendChild(el("span", null, formatTime(item.replied_at || item.created_at)));
    bubble.appendChild(meta);
    col.appendChild(bubble);
    node.appendChild(col);
    return node;
  }

  function relayBadge(item) {
    const agent = agentFor(item.source);
    const node = el("li", "relay");
    node.appendChild(
      el(
        "span",
        "relay__line",
        "🤝 회의 " + item.turn_index + "/" + item.max_turns + " · " + agent.name + "에게 전달 중"
      )
    );
    return node;
  }

  function loungeBadge(item) {
    const node = el("li", "relay relay--lounge");
    node.appendChild(
      el("span", "relay__line", "☕ 티타임 · 원영의 답을 서연에게 전달 중")
    );
    return node;
  }

  function pendingLine() {
    const node = el("li", "pending");
    node.appendChild(el("span", null, "다음 답변을 기다려요"));
    const dots = el("span", "dots");
    dots.appendChild(el("i"));
    dots.appendChild(el("i"));
    dots.appendChild(el("i"));
    node.appendChild(dots);
    return node;
  }

  function renderItem(item) {
    const fragment = document.createDocumentFragment();
    if (isLoungeItem(item)) {
      if (item.turn_index > 1) {
        fragment.appendChild(loungeBadge(item));
      } else {
        fragment.appendChild(
          meBubble(loungeText(item), item, "☕ 티타임", "→ " + agentFor(item.source).name)
        );
      }
    } else if (item.meeting_id && item.turn_index > 1) {
      fragment.appendChild(relayBadge(item));
    } else if (item.meeting_id) {
      const parsed = splitMeetingMessage(item.message);
      fragment.appendChild(
        meBubble(parsed.topic, item, "1/" + item.max_turns, "자동 회의 주제")
      );
    } else {
      fragment.appendChild(
        meBubble(item.message, item, null, "→ " + agentFor(item.source).name)
      );
    }
    if (item.status === "done" && item.reply) {
      fragment.appendChild(agentBubble(item));
    } else {
      fragment.appendChild(pendingLine());
    }
    return fragment;
  }

  function buildChat() {
    const chat = $("chat");
    const nearBottom = isNearBottom(chat);
    chat.textContent = "";
    const groups = groupItems(state.feed);
    let visible = 0;
    groups.forEach(function (group) {
      if (group.meetingId && state.hidden.has(group.meetingId)) return;
      group.items.forEach(function (item) {
        chat.appendChild(renderItem(item));
        visible += 1;
      });
    });
    if (!visible) {
      chat.appendChild(
        el(
          "li",
          "chat-empty",
          "아직 대화가 없습니다. 아래에서 1회 질문·자동 회의·☕ 티타임 중 하나로 말을 거세요."
        )
      );
    }
    if (nearBottom) scrollToBottom(chat);
    updateTidy();
  }

  function isNearBottom(chat) {
    if (!chat) return true;
    return chat.scrollHeight - chat.scrollTop - chat.clientHeight < 120;
  }

  function scrollToBottom(chat) {
    const node = chat || $("chat");
    node.scrollTop = node.scrollHeight;
  }

  function updateRoomStatus() {
    const status = $("room-status");
    const pending = state.feed
      .filter(function (item) {
        return item.status === "pending";
      })
      .pop();
    if (pending && isLoungeItem(pending)) {
      status.textContent =
        "☕ 티타임 · " + agentFor(pending.source).name + "의 답을 기다려요";
      return;
    }
    if (pending && pending.meeting_id && pending.max_turns > 1) {
      status.textContent =
        "자동 회의 " + pending.turn_index + "/" + pending.max_turns + " 진행 중 · 다음 답변을 기다려요";
      return;
    }
    if (pending) {
      status.textContent = agentFor(pending.source).name + "의 답변을 기다려요";
      return;
    }
    status.textContent = "대화 2명 · 원영 · 서연";
  }

  function updateTidy() {
    $("untidy").hidden = state.hidden.size === 0;
    $("untidy").textContent = "되돌리기" + (state.hidden.size ? " (" + state.hidden.size + ")" : "");
  }

  function tidy() {
    const groups = groupItems(state.feed).filter(function (group) {
      return group.meetingId;
    });
    const completed = groups.filter(function (group) {
      return group.complete;
    });
    if (!completed.length) {
      toast("정리할 완료 회의가 없습니다.");
      return;
    }
    state.previousHidden = new Set(state.hidden);
    completed.slice(0, -1).forEach(function (group) {
      state.hidden.add(group.meetingId);
    });
    buildChat();
    if (state.hidden.size === 0) toast("이미 정리된 상태입니다.");
  }

  function untidy() {
    state.hidden = new Set(state.previousHidden);
    buildChat();
  }

  async function syncRoom(options) {
    const opts = options || {};
    clearTimeout(state.roomTimer);
    try {
      const data = await api("/api/agent-chat/feed?limit=200");
      const items = data.items || [];
      const signature = JSON.stringify(
        items.map(function (item) {
          return [item.id, item.status, item.reply ? 1 : 0, item.acked ? 1 : 0];
        })
      );
      state.feed = items;
      if (opts.force || signature !== state.feedSignature) {
        state.feedSignature = signature;
        buildChat();
        updateRoomStatus();
        await ackVisibleRoomItems();
      }
    } catch (error) {
      if (error.message === "unauthorized") throw error;
    }
    scheduleRoom();
  }

  function scheduleRoom() {
    clearTimeout(state.roomTimer);
    if (state.tab !== "room") return;
    state.roomTimer = setTimeout(function () {
      syncRoom();
    }, ROOM_POLL_MS);
  }

  async function ackVisibleRoomItems() {
    if (state.tab !== "room" || document.hidden) return;
    const ids = state.feed
      .filter(function (item) {
        return item.status === "done" && item.reply;
      })
      .map(function (item) {
        return item.id;
      });
    await ackItems(ids);
  }

  async function ackItems(ids) {
    const fresh = ids.filter(function (id) {
      return id && !state.acked.has(id) && !state.acking.has(id);
    });
    if (!fresh.length) return;
    fresh.forEach(function (id) {
      state.acking.add(id);
    });
    try {
      await api("/api/muse-chat/ack", { method: "POST", body: { ids: fresh } });
      fresh.forEach(function (id) {
        state.acked.add(id);
      });
    } catch (error) {
      /* 확인 실패는 다음 동기화에서 다시 시도합니다. */
    } finally {
      fresh.forEach(function (id) {
        state.acking.delete(id);
      });
    }
  }

  async function submitRoom(event) {
    event.preventDefault();
    const input = $("room-input");
    const text = input.value.trim();
    if (!text) return;
    const meeting = state.mode === "meeting";
    const lounge = isLoungeMode();
    const body = lounge
      ? { message: text, source: "web", mode: "lounge" }
      : {
          message: text,
          topic: meeting ? text : null,
          source: meeting ? "agent-room" : state.roomTarget === "pickle" ? "pickle" : "web",
          meeting_turns: meeting ? state.turns : 1,
          mode: meeting ? "meeting" : "single",
        };
    const button = event.target.querySelector("button[type=submit]");
    if (button) button.disabled = true;
    try {
      await api("/api/muse-chat/send", { method: "POST", body: body });
      input.value = "";
      autoGrow(input);
      await syncRoom({ force: true });
      if (meeting) toast(state.turns + "턴 자동 회의를 시작했습니다.");
      else if (lounge) {
        toast("☕ 티타임에 말을 걸었습니다. 원영 다음에 서연이 답합니다.");
        stage.teaHint = true;
        refreshOffice();
      }
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  // ------------------------------------------------------------ office view
  // 천마각 화면의 상태 문구는 모두 실제 피드에서 계산합니다(없는 수치는 만들지 않음).
  function isToday(iso) {
    if (!iso) return false;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return false;
    const now = new Date();
    return (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate()
    );
  }

  function formatClock(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("ko-KR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }

  function officeStatus() {
    const items = state.feed || [];
    const done = items.filter(function (item) {
      return item.status === "done" && item.reply;
    });
    const pending = items.filter(function (item) {
      return item.status === "pending";
    });
    const meetings = items.filter(function (item) {
      return item.meeting_id && !isLoungeItem(item);
    });
    const pendingMeeting = meetings
      .filter(function (item) {
        return item.status === "pending";
      })
      .pop();
    const lounges = items.filter(isLoungeItem);
    const muse = done.filter(function (item) {
      return item.source !== "pickle";
    });
    const pickle = done.filter(function (item) {
      return item.source === "pickle";
    });
    const openQuestions = pending.filter(function (item) {
      return !item.meeting_id;
    });

    const lastMuse = muse.length ? muse[muse.length - 1] : null;
    const lastPickle = pickle.length ? pickle[pickle.length - 1] : null;
    const lastMeeting = meetings.length ? meetings[meetings.length - 1] : null;

    const hall = pendingMeeting
      ? {
          text: "회의 " + (pendingMeeting.turn_index || 1) + "/" + (pendingMeeting.max_turns || 1) + " 진행",
          live: true,
        }
      : lastMeeting
        ? { text: "회의 " + (formatClock(lastMeeting.created_at) || "대기"), live: false }
        : { text: "자동 회의 대기", live: false };

    const library = lastMuse
      ? { text: "원영 " + (formatClock(lastMuse.replied_at || lastMuse.created_at) || "대기"), live: false }
      : { text: "원영 · 대기", live: false };

    const intel = lastPickle
      ? { text: "서연 " + (formatClock(lastPickle.replied_at || lastPickle.created_at) || "대기"), live: false }
      : { text: "서연 · 대기", live: false };

    const tea = lounges.length
      ? { text: "티타임 " + Math.ceil(lounges.length / 2) + "회", live: false }
      : { text: "티타임 대기", live: false };

    const todayCount = done.filter(function (item) {
      return isToday(item.replied_at || item.created_at);
    }).length;

    const note =
      items.length === 0
        ? "아직 비서실에 오간 기록이 없습니다. 아래 구역에서 첫 말을 걸어 보세요."
        : "오늘 답변 " +
          todayCount +
          "건 · 원영 " +
          muse.length +
          " · 서연 " +
          pickle.length +
          (pending.length ? " · 답변 대기 " + pending.length : " · 대기 없음");

    return { hall: hall, library: library, intel: intel, tea: tea, note: note };
  }

  function refreshOffice() {
    const status = officeStatus();
    ["hall", "library", "intel", "tea"].forEach(function (zone) {
      const sceneText = document.getElementById("scene-" + zone + "-status");
      if (sceneText) sceneText.textContent = status[zone].text;
      document.querySelectorAll('[data-zone-status="' + zone + '"]').forEach(function (node) {
        node.textContent = status[zone].text;
      });
      document.querySelectorAll('[data-zone="' + zone + '"]').forEach(function (node) {
        node.classList.toggle("is-live", status[zone].live);
      });
    });
    const note = $("office-note");
    if (note) note.textContent = status.note;
    stageApply(status);
  }

  async function syncOffice() {
    clearTimeout(state.officeTimer);
    try {
      await syncRoom();
    } catch (error) {
      /* 다음 차례에 다시 시도합니다. */
    }
    refreshOffice();
    scheduleOffice();
  }

  function scheduleOffice() {
    clearTimeout(state.officeTimer);
    if (state.tab !== "office") return;
    state.officeTimer = setTimeout(function () {
      syncOffice();
    }, ROOM_POLL_MS);
  }

  function openZone(zone) {
    if (zone === "intel") {
      openIntelSheet();
      return;
    }
    stage.teaHint = zone === "tea";
    const input = $("room-input");
    if (zone === "hall") {
      state.mode = "meeting";
      sessionStorage.setItem(K.mode, state.mode);
      applyMode();
      switchTab("room");
      if (input) input.focus();
      toast("천마전 — 원영이 먼저 답하는 자동 회의를 준비했습니다.");
      return;
    }
    if (zone === "library") {
      state.mode = "meeting";
      state.roomTarget = "muse";
      sessionStorage.setItem(K.mode, state.mode);
      sessionStorage.setItem(K.roomTarget, state.roomTarget);
      applyMode();
      switchTab("room");
      if (input) input.focus();
      toast("비서 서고 — 공모전·전략 안건을 회의로 정리합니다.");
      return;
    }
    if (zone === "tea") {
      state.mode = "lounge";
      sessionStorage.setItem(K.mode, state.mode);
      applyMode();
      switchTab("room");
      if (input) input.focus();
      toast("매화 다실 — ☕ 티타임으로 들어갑니다.");
      stageSetMode("tea");
    }
  }

  // ------------------------------------------------------------ 천마각 무대
  // 3D 배경 위를 다섯 사람이 실제로 걸어 다닙니다.
  // 좌표는 모두 무대 크기 대비 %(가로/세로)이고, 걷는 길은 아래 길목 그래프를 따라갑니다.
  // (건물 사이를 곧장 가로지르면 파빌리온 지붕 위를 걷는 것처럼 보이기 때문입니다.)
  const STAGE_NODES = {
    hall: [51.5, 34.0],
    steps: [50.5, 41.0],
    plazaN: [46.0, 47.0],
    plazaC: [43.0, 55.0],
    plazaL: [35.0, 57.0],
    libDoor: [33.5, 46.0],
    plazaR: [55.0, 46.5],
    rightWalk: [65.5, 41.5],
    intelDoor: [72.0, 40.5],
    intel: [77.5, 43.5],
    pondN: [55.0, 63.0],
    pavDoor: [64.5, 71.5],
    pav: [69.0, 76.0],
    pavR: [78.0, 75.0],
  };

  const STAGE_LINKS = [
    ["hall", "steps"],
    ["steps", "plazaN"],
    ["plazaN", "plazaC"],
    ["plazaN", "plazaR"],
    ["plazaR", "rightWalk"],
    ["plazaC", "plazaL"],
    ["plazaC", "pondN"],
    ["plazaL", "libDoor"],
    ["rightWalk", "intelDoor"],
    ["intelDoor", "intel"],
    ["pondN", "pavDoor"],
    ["pavDoor", "pav"],
    ["pav", "pavR"],
  ];

  const STAGE_MEMBERS = [
    {
      key: "master",
      node: "hall",
      home: [51.5, 35.5],
      meeting: [50.4, 30.5],
      tea: [65.0, 72.8],
      wander: ["hall", "steps", "plazaN"],
    },
    {
      key: "seoyeon",
      node: "intel",
      home: [75.5, 46.0],
      meeting: [59.5, 34.0],
      tea: [74.5, 78.2],
      wander: ["intel", "rightWalk", "plazaN"],
    },
    {
      key: "wonyoung",
      node: "libDoor",
      home: [33.5, 44.0],
      meeting: [41.5, 34.0],
      tea: [67.5, 78.2],
      wander: ["libDoor", "plazaL", "plazaN"],
    },
    {
      key: "sullyoon",
      node: "pav",
      home: [67.0, 76.5],
      meeting: [45.5, 37.5],
      tea: [70.5, 75.2],
      wander: ["pav", "pondN", "pavDoor"],
    },
    {
      key: "karina",
      node: "pavDoor",
      home: [65.8, 72.0],
      meeting: [55.5, 37.5],
      tea: [76.5, 73.2],
      wander: ["pavDoor", "pondN", "plazaC"],
    },
  ];

  const STAGE_TAGS = {
    idle: {
      master: "",
      seoyeon: " · 대기",
      wonyoung: " · 대기",
      sullyoon: " · 합류 대기",
      karina: " · 합류 대기",
    },
    meeting: {
      master: " · 회의 주재",
      seoyeon: " · 회의 중",
      wonyoung: " · 회의 중",
      sullyoon: " · 회의 중",
      karina: " · 회의 중",
    },
    tea: {
      master: " · 다실",
      seoyeon: " · 티타임",
      wonyoung: " · 티타임",
      sullyoon: " · 티타임",
      karina: " · 티타임",
    },
  };

  const STAGE_INFO = {
    master: "천마 — 천마각의 주인. 회의는 늘 천마전 탁자에서 시작합니다.",
    seoyeon: "서연 — 정보각 담당. 경품·설문 수집과 보고를 맡은 직전제자.",
    wonyoung: "원영 — 비서 서고 담당. 공모전과 전략 안건을 세우는 2대 제자.",
    sullyoon: "설윤 — 매화 다실 쪽에서 합류를 기다리는 멤버.",
    karina: "카리나 — 마당과 다실 길목에서 합류를 기다리는 멤버.",
  };

  const STAGE_GRAPH = (function () {
    const graph = {};
    STAGE_LINKS.forEach(function (link) {
      (graph[link[0]] = graph[link[0]] || []).push(link[1]);
      (graph[link[1]] = graph[link[1]] || []).push(link[0]);
    });
    return graph;
  })();

  const stage = {
    ready: false,
    mode: "idle",
    teaHint: false,
    reduced: false,
    walkers: [],
  };

  function stagePath(from, to) {
    if (!from || !to || from === to) return [];
    const prev = {};
    const seen = {};
    const queue = [from];
    seen[from] = true;
    while (queue.length) {
      const current = queue.shift();
      if (current === to) break;
      (STAGE_GRAPH[current] || []).forEach(function (next) {
        if (seen[next]) return;
        seen[next] = true;
        prev[next] = current;
        queue.push(next);
      });
    }
    if (!prev[to]) return [];
    const path = [];
    let node = to;
    while (node !== from) {
      path.unshift(node);
      node = prev[node];
    }
    return path;
  }

  function stageInit() {
    if (stage.ready) return;
    const root = $("stage-actors");
    if (!root) return;
    stage.reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    STAGE_MEMBERS.forEach(function (cfg, index) {
      const el = root.querySelector('[data-member="' + cfg.key + '"]');
      if (!el) return;
      const walker = {
        cfg: cfg,
        el: el,
        stateEl: el.querySelector(".actor__state"),
        node: cfg.node,
        x: cfg.home[0],
        y: cfg.home[1],
        queue: [],
        stepTimer: null,
        moveTimer: null,
        queueTimer: null,
        walking: false,
        gathered: false,
      };
      stage.walkers.push(walker);
      el.classList.add("actor--s" + (index + 1));
      el.style.setProperty("--walk", "0s");
      el.style.left = cfg.home[0] + "%";
      el.style.top = cfg.home[1] + "%";
      el.style.zIndex = String(12 + Math.round(cfg.home[1]));
      el.addEventListener("click", function (event) {
        event.stopPropagation();
        toast(STAGE_INFO[cfg.key]);
      });
    });

    // 좁은 화면에서는 무대가 가로로 스크롤되므로 가운데(천마전)부터 보여 줍니다.
    const box = document.querySelector(".office-stage");
    if (box && box.scrollWidth > box.clientWidth + 8) {
      box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    }

    stage.ready = true;
    if (stage.reduced) return;
    stage.walkers.forEach(function (walker, index) {
      walker.stepTimer = setTimeout(function () {
        stageIdle(walker);
      }, 1200 + index * 850);
    });
  }

  // 한 걸음: % 거리를 화면 비율로 환산해 걷는 시간을 정합니다(초당 약 9.5%).
  function stageMove(walker, point, instant) {
    const dx = point[0] - walker.x;
    const dy = point[1] - walker.y;
    const dist = Math.sqrt(dx * dx + dy * dy * 0.3167);
    if (dist < 0.4) return 0;

    const duration = instant || stage.reduced ? 0 : Math.min(7, Math.max(0.9, dist / 9.5));
    walker.x = point[0];
    walker.y = point[1];
    walker.el.style.setProperty("--flip", dx < -0.4 ? "-1" : "1");
    walker.el.style.setProperty("--walk", duration.toFixed(2) + "s");
    walker.el.style.zIndex = String(12 + Math.round(walker.y));
    // --walk(이동 시간)를 먼저 확정한 뒤 위치를 옮겨야 transition이 새 시간으로 돕니다.
    void walker.el.offsetWidth;
    walker.el.style.left = walker.x + "%";
    walker.el.style.top = walker.y + "%";

    clearTimeout(walker.moveTimer);
    if (!duration) {
      walker.el.classList.remove("is-walking");
      walker.walking = false;
      return 0;
    }
    walker.walking = true;
    walker.el.classList.add("is-walking");
    walker.moveTimer = setTimeout(function () {
      walker.walking = false;
      walker.el.classList.remove("is-walking");
    }, duration * 1000 + 90);
    return duration;
  }

  // 길목 그래프를 따라 목적지까지 이어서 걷습니다.
  function stageTravel(walker, nodeName, endPoint, done) {
    const path = stagePath(walker.node, nodeName);
    const stops = path.slice(1).map(function (name) {
      return { point: STAGE_NODES[name], node: name };
    });
    if (endPoint) stops.push({ point: endPoint, node: nodeName });
    else if (path.length) stops[stops.length - 1].node = nodeName;
    if (!stops.length) stops.push({ point: endPoint || STAGE_NODES[nodeName], node: nodeName });

    walker.queue = stops;
    walker.done = done || null;
    clearTimeout(walker.queueTimer);
    stageNextStop(walker);
  }

  function stageNextStop(walker) {
    if (!walker.queue.length) {
      walker.node = walker.queueNode || walker.node;
      const done = walker.done;
      walker.done = null;
      if (done) done();
      return;
    }
    const stop = walker.queue.shift();
    walker.queueNode = stop.node;
    const duration = stageMove(walker, stop.point);
    clearTimeout(walker.queueTimer);
    walker.queueTimer = setTimeout(function () {
      stageNextStop(walker);
    }, duration * 1000 + 70);
  }

  function stageIdle(walker) {
    clearTimeout(walker.stepTimer);
    if (stage.mode !== "idle" || walker.gathered) return;
    if (document.hidden) {
      walker.stepTimer = setTimeout(function () {
        stageIdle(walker);
      }, 4000);
      return;
    }
    const pool = walker.cfg.wander.filter(function (name) {
      return name !== walker.node;
    });
    const target = pool.length ? pool[Math.floor(Math.random() * pool.length)] : walker.cfg.node;
    stageTravel(walker, target, walker.cfg.home, function () {
      walker.node = target;
      walker.stepTimer = setTimeout(function () {
        stageIdle(walker);
      }, 1600 + Math.random() * 3200);
    });
  }

  function stageSetMode(mode) {
    stageInit();
    if (!stage.ready || stage.mode === mode) return;
    stage.mode = mode;
    stage.walkers.forEach(function (walker) {
      clearTimeout(walker.stepTimer);
      clearTimeout(walker.queueTimer);
      if (mode === "idle") {
        walker.gathered = false;
        walker.el.classList.remove("is-gathered");
        if (walker.stateEl) walker.stateEl.textContent = STAGE_TAGS.idle[walker.cfg.key];
        stageTravel(walker, walker.cfg.node, walker.cfg.home, function () {
          walker.stepTimer = setTimeout(function () {
            stageIdle(walker);
          }, 1500 + Math.random() * 2500);
        });
        return;
      }
      walker.gathered = true;
      walker.el.classList.add("is-gathered");
      if (walker.stateEl) walker.stateEl.textContent = STAGE_TAGS[mode][walker.cfg.key];
      if (mode === "meeting") {
        stageTravel(walker, "hall", walker.cfg.meeting);
      } else {
        stageTravel(walker, walker.cfg.key === "sullyoon" ? "pav" : "pavDoor", walker.cfg.tea);
      }
    });
  }

  // 피드 상태에 따라 모드를 정합니다: 자동 회의 진행 중 → 천마전, 티타임 → 다실.
  function stageApply(status) {
    stageInit();
    if (!stage.ready) return;
    const mode = status.hall.live ? "meeting" : stage.teaHint ? "tea" : "idle";
    if (mode === "meeting") stage.teaHint = false;
    stageSetMode(mode);
  }

  // ------------------------------------------------------------ intel sheet
  function sheetRow(title, meta) {
    const item = el("li");
    item.appendChild(el("span", null, title));
    if (meta) item.appendChild(el("span", "sheet__meta", meta));
    return item;
  }

  function openIntelSheet() {
    const sheet = $("intel-sheet");
    const body = $("intel-body");
    if (!sheet || !body) return;
    body.textContent = "";

    const items = state.feed || [];
    const done = items.filter(function (item) {
      return item.status === "done" && item.reply;
    });
    const pending = items.filter(function (item) {
      return item.status === "pending";
    });
    const muse = done.filter(function (item) {
      return item.source !== "pickle";
    });
    const pickle = done.filter(function (item) {
      return item.source === "pickle";
    });

    const stats = el("ul", "sheet__stats");
    [
      ["오늘", done.filter(function (item) {
        return isToday(item.replied_at || item.created_at);
      }).length],
      ["서연", pickle.length],
      ["원영", muse.length],
      ["대기", pending.length],
    ].forEach(function (pair) {
      const cell = el("li");
      cell.appendChild(el("b", null, String(pair[1])));
      cell.appendChild(el("span", null, pair[0]));
      stats.appendChild(cell);
    });
    body.appendChild(stats);

    body.appendChild(el("h4", "section-title", "내 최근 지시"));
    const orders = (state.orders || []).slice(0, 3);
    if (orders.length) {
      const list = el("ul", "sheet__list");
      orders.forEach(function (order) {
        const text = String(order.message || "").replace(/\s+/g, " ").trim();
        list.appendChild(
          sheetRow(
            text.length > 54 ? text.slice(0, 54) + "…" : text,
            targetLabel(order.target) + " · " + (order.status === "done" ? "답변 도착" : "답변 대기")
          )
        );
      });
      body.appendChild(list);
    } else {
      body.appendChild(el("p", "sheet__empty", "보낸 지시가 아직 없습니다."));
    }

    body.appendChild(el("h4", "section-title", "최근 도착한 답변"));
    const recent = done.slice(-2).reverse();
    if (recent.length) {
      const list = el("ul", "sheet__list");
      recent.forEach(function (item) {
        const text = String(item.reply || "").replace(/\s+/g, " ").trim();
        list.appendChild(
          sheetRow(
            text.length > 64 ? text.slice(0, 64) + "…" : text,
            agentFor(item.source).name + " · " + formatTime(item.replied_at || item.created_at)
          )
        );
      });
      body.appendChild(list);
    } else {
      body.appendChild(el("p", "sheet__empty", "아직 도착한 답변이 없습니다."));
    }

    const actions = el("div", "sheet__actions");
    const ask = el("button", "primary", "서연에게 수집 현황 묻기");
    ask.type = "button";
    ask.dataset.sheetAsk = "1";
    actions.appendChild(ask);
    body.appendChild(actions);

    body.appendChild(
      el(
        "p",
        "sheet__note",
        "경품·설문 원장은 '자동 쌀먹' 쪽 대시보드에서 따로 돌아갑니다. 정보각에는 비서실에서 오간 기록만 모입니다."
      )
    );

    sheet.hidden = false;
  }

  function closeIntelSheet() {
    const sheet = $("intel-sheet");
    if (sheet) sheet.hidden = true;
  }

  function askIntel() {
    closeIntelSheet();
    state.mode = "single";
    state.roomTarget = "pickle";
    sessionStorage.setItem(K.mode, state.mode);
    sessionStorage.setItem(K.roomTarget, state.roomTarget);
    applyMode();
    switchTab("room");
    const input = $("room-input");
    if (input) {
      if (!input.value.trim()) input.value = "경품·설문 수집 현황 정리해 줘";
      autoGrow(input);
      input.focus();
    }
  }

  // ----------------------------------------------------------- mode / tabs
  function applyMode() {
    const meeting = state.mode === "meeting";
    const lounge = isLoungeMode();
    document.querySelectorAll("#mode-pick .seg").forEach(function (button) {
      button.classList.toggle("is-active", button.dataset.mode === state.mode);
    });
    $("turns-row").hidden = !meeting;
    $("room-target-pick").hidden = meeting || lounge;
    document.querySelectorAll("#turn-pills .pill").forEach(function (pill) {
      pill.classList.toggle("is-active", Number(pill.dataset.turns) === state.turns);
    });
    document.querySelectorAll("#room-target-pick .seg").forEach(function (button) {
      button.classList.toggle("is-active", button.dataset.target === state.roomTarget);
    });
    const input = $("room-input");
    const hint = $("room-hint");
    if (meeting) {
      input.placeholder = state.turns + "턴 회의 주제를 입력하세요";
      hint.textContent =
        state.turns +
        "턴 회의를 시작합니다. 원영이 먼저 답하고 서연이 이어받아 " +
        state.turns +
        "번째 턴에서 끝납니다.";
    } else if (lounge) {
      input.placeholder = "원영에게 편하게 말을 거세요";
      hint.textContent =
        "☕ 티타임 — 원영이 한 번 답하고, 이어서 서연이 한 번 답합니다. 안건도 턴도 없는 짧은 수다예요.";
    } else {
      input.placeholder = targetLabel(state.roomTarget) + "에게 한 번 묻습니다";
      hint.textContent = targetLabel(state.roomTarget) + "에게 한 번 묻습니다.";
    }
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".tab").forEach(function (button) {
      const active = button.dataset.tab === tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    $("tab-order").hidden = tab !== "order";
    $("tab-room").hidden = tab !== "room";
    $("tab-office").hidden = tab !== "office";
    clearTimeout(state.orderTimer);
    clearTimeout(state.roomTimer);
    clearTimeout(state.officeTimer);
    if (tab === "order") {
      renderOrders();
      pollOrders();
      ackVisibleOrders();
    } else if (tab === "room") {
      syncRoom({ force: true });
      scrollToBottom();
    } else {
      refreshOffice();
      syncOffice();
      $("tab-office").scrollTop = 0;
    }
  }

  function autoGrow(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, 132) + "px";
  }

  function wire() {
    $("logout").addEventListener("click", function () {
      signOut("로그아웃했습니다.");
    });

    document.querySelectorAll(".tab").forEach(function (button) {
      button.addEventListener("click", function () {
        switchTab(button.dataset.tab);
      });
    });

    document.querySelectorAll("#target-pick .seg").forEach(function (button) {
      button.addEventListener("click", function () {
        state.orderTarget = button.dataset.target === "pickle" ? "pickle" : "muse";
        applyOrderTarget();
      });
    });

    document.querySelectorAll("#mode-pick .seg").forEach(function (button) {
      button.addEventListener("click", function () {
        state.mode = parseMode(button.dataset.mode);
        sessionStorage.setItem(K.mode, state.mode);
        applyMode();
      });
    });

    document.querySelectorAll("#turn-pills .pill").forEach(function (pill) {
      pill.addEventListener("click", function () {
        state.turns = parseTurns(pill.dataset.turns);
        sessionStorage.setItem(K.turns, String(state.turns));
        applyMode();
      });
    });

    document.querySelectorAll("#room-target-pick .seg").forEach(function (button) {
      button.addEventListener("click", function () {
        state.roomTarget = button.dataset.target === "pickle" ? "pickle" : "muse";
        sessionStorage.setItem(K.roomTarget, state.roomTarget);
        applyMode();
      });
    });

    $("order-form").addEventListener("submit", submitOrder);
    $("room-form").addEventListener("submit", submitRoom);

    [
      ["order-input", "order-form"],
      ["room-input", "room-form"],
    ].forEach(function (pair) {
      const textarea = $(pair[0]);
      const form = $(pair[1]);
      textarea.addEventListener("input", function () {
        autoGrow(textarea);
      });
      textarea.addEventListener("keydown", function (event) {
        if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        if (typeof form.requestSubmit === "function") form.requestSubmit();
        else form.dispatchEvent(new Event("submit", { cancelable: true }));
      });
    });

    $("tidy").addEventListener("click", tidy);
    $("untidy").addEventListener("click", untidy);

    const office = $("tab-office");
    office.addEventListener("click", function (event) {
      const target = event.target.closest("[data-zone]");
      if (target && office.contains(target)) {
        event.preventDefault();
        openZone(target.dataset.zone);
      }
    });
    office.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") return;
      const target = event.target.closest("[data-zone]");
      if (!target) return;
      event.preventDefault();
      openZone(target.dataset.zone);
    });
    $("office-refresh").addEventListener("click", function () {
      refreshOffice();
      syncOffice();
      toast("천마각 상태를 다시 불러왔습니다.");
    });

    document.querySelectorAll("[data-sheet-close]").forEach(function (button) {
      button.addEventListener("click", closeIntelSheet);
    });
    $("intel-body").addEventListener("click", function (event) {
      if (event.target.closest("[data-sheet-ask]")) askIntel();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeIntelSheet();
    });

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        if (state.tab === "room") syncRoom({ force: true });
        else if (state.tab === "office") syncOffice();
        else pollOrders();
      }
    });
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    wire();
    applyMode();
    applyOrderTarget();
    const missing = !RELAY || !CLIENT_ID || /YOUR_|여기에/.test(RELAY + CLIENT_ID);
    if (missing) {
      showLogin("config.js에 RELAY_URL과 GOOGLE_CLIENT_ID를 먼저 채워 주세요.");
      return;
    }
    if (state.token) {
      await enterApp();
    } else {
      showLogin();
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
