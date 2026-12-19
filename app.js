"use strict";

/*
 * ARCA(아르카) 프라이빗 오피스 대시보드.
 * 이 파일에는 비밀값이 없습니다. 설정은 config.js(릴레이 주소, 구글 클라이언트 ID)뿐이고,
 * 세션 토큰은 localStorage에 두어 창을 닫았다 열어도 30일 동안 유지합니다(로그아웃·만료 401에만 삭제).
 */
(function () {
  const CFG = window.AI_OFFICE_CONFIG || {};
  const RELAY = String(CFG.RELAY_URL || "").trim().replace(/\/+$/, "");
  const CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || "").trim();

  const ORDER_POLL_MS = 25000;
  const ROOM_POLL_MS = 28000;
  const USAGE_POLL_MS = 25000;

  const K = {
    token: "aio_web_token",
    email: "aio_web_email",
    orders: "aio_web_orders",
    turns: "aio_web_turns",
    // 단톡(동시)이 기본이 된 뒤로 저장 키를 새로 씁니다. 예전 키에 남은
    // '1회 질문'이나 두 사람 명단이 첫 화면을 덮지 않도록 한 번만 갈아탑니다.
    mode: "aio_web_mode_v2",
    roomTarget: "aio_web_room_target",
    // 설윤 제명(2026-12-16) 뒤 3인 명단으로 한 번 더 갈아탑니다.
    members: "aio_web_members_v3",
  };

  // 로그인 세션(K.token·K.email)은 창을 닫아도 남도록 localStorage에 둡니다.
  // 시크릿 모드처럼 localStorage를 막아 둔 브라우저에서는 sessionStorage로 물러섭니다.
  const AUTH_STORE = (function () {
    try {
      const probe = "aio_web_probe";
      window.localStorage.setItem(probe, "1");
      window.localStorage.removeItem(probe);
      return window.localStorage;
    } catch (error) {
      return window.sessionStorage;
    }
  })();

  function authRead(key) {
    let saved = "";
    try {
      saved = AUTH_STORE.getItem(key) || "";
    } catch (error) {
      saved = "";
    }
    if (saved) return saved;
    // 예전 버전은 탭 세션(sessionStorage)에 두었습니다. 남아 있으면 한 번만 옮겨 옵니다.
    try {
      const legacy = window.sessionStorage.getItem(key) || "";
      if (!legacy) return "";
      authWrite(key, legacy);
      if (AUTH_STORE !== window.sessionStorage) window.sessionStorage.removeItem(key);
      return legacy;
    } catch (error) {
      return "";
    }
  }

  function authWrite(key, value) {
    try {
      AUTH_STORE.setItem(key, value);
    } catch (error) {
      /* 저장 공간이 없어도 이번 화면은 계속 동작합니다. */
    }
  }

  function authClear() {
    try {
      AUTH_STORE.removeItem(K.token);
      AUTH_STORE.removeItem(K.email);
    } catch (error) {
      /* 이미 지워졌으면 그대로 둡니다. */
    }
    try {
      window.sessionStorage.removeItem(K.token);
      window.sessionStorage.removeItem(K.email);
    } catch (error) {
      /* 예전 저장소가 없으면 그대로 둡니다. */
    }
  }

  const AGENTS = {
    pickle: { name: "서연", slug: "seoyeon", cls: "pickle" },
    muse: { name: "원영", slug: "wonyoung", cls: "muse" },
    karina: { name: "카리나", slug: "karina", cls: "karina" },
    minkyung: { name: "민경", slug: "minkyung", cls: "minkyung" },
  };

  // 초대 멤버 — 서버(meetings.py)의 participants 이름과 같습니다.
  // (4인 체제: 원영·서연·카리나·민경 — 민경은 서연의 복제아 '피클2'입니다)
  const MEMBERS = [
    { key: "wonyoung", name: "원영", app: "메타 뮤즈", source: "web", agent: AGENTS.muse },
    { key: "seoyeon", name: "서연", app: "피클", source: "pickle", agent: AGENTS.pickle },
    { key: "karina", name: "카리나", app: "Vooy", source: "karina", agent: AGENTS.karina },
    { key: "minkyung", name: "민경", app: "피클2", source: "minkyung", agent: AGENTS.minkyung },
  ];
  const MEMBER_KEYS = MEMBERS.map(function (member) {
    return member.key;
  });
  // 한 항목의 source만 보고 사람을 되찾을 때 (원영은 web·agent-room 두 곳을 씁니다)
  const MEMBER_OF_SOURCE = {
    web: "wonyoung",
    "agent-room": "wonyoung",
    pickle: "seoyeon",
    karina: "karina",
    minkyung: "minkyung",
  };
  // 기본 초대는 네 사람 전부입니다. 단톡(동시)이 기본 모드라 넷이 함께 듣습니다.
  const DEFAULT_MEMBERS = MEMBER_KEYS.slice();
  // 명단이 없는 예전 항목(원영·서연 2인)을 그릴 때만 씁니다.
  const LEGACY_MEMBERS = ["wonyoung", "seoyeon"];
  // 2026-12-16 제명된 멤버의 옛 기록은 서버에 남아 있지만 화면에는 다시 띄우지 않습니다.
  const RETIRED_SOURCES = { sullyoon: true };
  function visibleItems(items) {
    return (items || []).filter(function (item) {
      return !item || !RETIRED_SOURCES[item.source];
    });
  }

  // 단톡(동시)이 기본입니다 — 앞사람 답을 기다리지 않고 각자 확인하는 대로 답합니다.
  const MODES = ["broadcast", "meeting", "lounge", "single"];
  const DEFAULT_MODE = "broadcast";

  const state = {
    token: authRead(K.token),
    email: authRead(K.email),
    tab: "order",
    orderTarget: "muse",
    orders: readJSON(K.orders, []),
    feed: [],
    feedSignature: "",
    mode: parseMode(sessionStorage.getItem(K.mode)),
    turns: parseTurns(sessionStorage.getItem(K.turns)),
    roomTarget: parseTarget(sessionStorage.getItem(K.roomTarget)),
    members: parseMembers(sessionStorage.getItem(K.members)),
    hidden: new Set(),
    previousHidden: new Set(),
    outbox: [],
    sending: false,
    orderTimer: null,
    roomTimer: null,
    officeTimer: null,
    usageTimer: null,
    usageItems: [],
    usageAt: "",
    usageError: "",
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
    return MODES.indexOf(raw) >= 0 ? raw : DEFAULT_MODE;
  }

  // 1인 지정 대상은 이제 사람 키입니다. 예전에 저장된 muse/pickle도 옮겨 읽습니다.
  function parseTarget(raw) {
    if (raw === "muse") return "wonyoung";
    if (raw === "pickle") return "seoyeon";
    return MEMBER_KEYS.indexOf(raw) >= 0 ? raw : "wonyoung";
  }

  function parseMembers(raw) {
    if (!raw) return DEFAULT_MEMBERS.slice();
    try {
      const value = JSON.parse(raw);
      if (!Array.isArray(value)) return DEFAULT_MEMBERS.slice();
      const picked = value.filter(function (key) {
        return MEMBER_KEYS.indexOf(key) >= 0;
      });
      return picked.length ? picked : DEFAULT_MEMBERS.slice();
    } catch (error) {
      return DEFAULT_MEMBERS.slice();
    }
  }

  function memberFor(key) {
    return (
      MEMBERS.filter(function (member) {
        return member.key === key;
      })[0] || null
    );
  }

  function memberNames(keys) {
    return (keys || [])
      .map(function (key) {
        const member = memberFor(key);
        return member ? member.name : key;
      })
      .join(" · ");
  }

  // 마지막 이름의 받침을 보고 조사를 골라 "서연는" 대신 "서연은"으로 씁니다.
  function hasBatchim(text) {
    const word = String(text || "").trim().split(" ").pop();
    if (!word) return false;
    const code = word.charCodeAt(word.length - 1);
    if (code < 0xac00 || code > 0xd7a3) return false;
    return (code - 0xac00) % 28 !== 0;
  }

  function withJosa(text, afterBatchim, afterVowel) {
    return text + (hasBatchim(text) ? afterBatchim : afterVowel);
  }

  function isLoungeMode() {
    return state.mode === "lounge";
  }

  function isBroadcastMode() {
    return state.mode === "broadcast";
  }

  function isMeetingMode() {
    return state.mode === "meeting";
  }

  // 서버가 만든 단톡(동시 발송) 항목인가? group_id만 있어도 단톡으로 봅니다.
  function isBroadcastItem(item) {
    if (!item) return false;
    if (item.kind) return item.kind === "broadcast";
    if (item.group_id) return true;
    return /^\[단톡/.test(String(item.message || ""));
  }

  function targetMember() {
    return memberFor(state.roomTarget) || MEMBERS[0];
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function agentFor(source) {
    if (source === "pickle") return AGENTS.pickle;
    if (source === "karina") return AGENTS.karina;
    if (source === "minkyung") return AGENTS.minkyung;
    return AGENTS.muse;
  }

  function targetLabel(target) {
    const member = memberFor(target) || (target === "pickle" ? memberFor("seoyeon") : null);
    return member ? member.name : AGENTS.muse.name;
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

  // ------------------------------------------------------- 첨부 파일(아티팩트)
  // 서버가 파일(CSV·JSON·MD·TXT, 1MB 이하)을 보관하고, 메시지에는
  // attachments: [{id, filename, size_bytes, content_type, url, download_url}]가 실립니다.
  // 칩을 누르면 미리보기, '저장'을 누르면 원본 다운로드입니다.
  function formatBytes(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024) return size + "B";
    if (size < 1024 * 1024) {
      const kb = size / 1024;
      return (kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)) + "KB";
    }
    return (size / (1024 * 1024)).toFixed(1) + "MB";
  }

  function attachKind(attachment) {
    const filename = String((attachment && attachment.filename) || "");
    const dot = filename.lastIndexOf(".");
    if (dot > 0 && dot < filename.length - 1) return filename.slice(dot + 1).toUpperCase();
    const type = String((attachment && attachment.content_type) || "");
    if (type.indexOf("csv") >= 0) return "CSV";
    if (type.indexOf("json") >= 0) return "JSON";
    if (type.indexOf("markdown") >= 0) return "MD";
    return "TXT";
  }

  function artifactPath(attachment) {
    const id = String((attachment && attachment.id) || "");
    return "/api/artifacts/" + encodeURIComponent(id);
  }

  function attachmentList(list) {
    const box = el("div", "attach");
    (list || []).forEach(function (attachment) {
      if (!attachment || !attachment.id) return;
      const chip = el("button", "attach__chip");
      chip.type = "button";
      chip.dataset.attachId = attachment.id;
      chip.dataset.attachName = String(attachment.filename || "");
      chip.title = "눌러서 미리보기";
      chip.appendChild(el("span", "attach__icon", "📎"));
      const text = el("span", "attach__text");
      text.appendChild(el("b", "attach__name", String(attachment.filename || "파일")));
      text.appendChild(
        el(
          "i",
          "attach__meta",
          attachKind(attachment) + " · " + formatBytes(attachment.size_bytes)
        )
      );
      chip.appendChild(text);
      const save = el("span", "attach__save", "저장");
      save.dataset.attachSave = attachment.id;
      save.dataset.attachName = String(attachment.filename || "");
      save.setAttribute("role", "button");
      save.title = "원본 파일 내려받기";
      chip.appendChild(save);
      box.appendChild(chip);
    });
    return box;
  }

  function ensureFileSheet() {
    let sheet = $("file-sheet");
    if (sheet) return sheet;
    sheet = el("div", "sheet file-sheet");
    sheet.id = "file-sheet";
    sheet.hidden = true;
    const backdrop = el("button", "sheet__backdrop");
    backdrop.type = "button";
    backdrop.dataset.fileClose = "1";
    backdrop.setAttribute("aria-label", "닫기");
    sheet.appendChild(backdrop);
    const panel = el("div", "sheet__panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "file-title");
    const head = el("div", "sheet__head");
    const title = el("h3", null, "첨부 파일");
    title.id = "file-title";
    head.appendChild(title);
    const close = el("button", "ghost tiny", "닫기");
    close.type = "button";
    close.dataset.fileClose = "1";
    head.appendChild(close);
    panel.appendChild(head);
    const body = el("div", "sheet__body file-sheet__body");
    body.id = "file-body";
    panel.appendChild(body);
    sheet.appendChild(panel);
    document.body.appendChild(sheet);
    return sheet;
  }

  function closeFileSheet() {
    const sheet = $("file-sheet");
    if (sheet) sheet.hidden = true;
  }

  async function openAttachment(attachmentId) {
    if (!attachmentId) return;
    const sheet = ensureFileSheet();
    const body = $("file-body");
    body.textContent = "";
    body.appendChild(el("p", "sheet__empty", "파일을 불러오는 중…"));
    sheet.hidden = false;
    let data;
    try {
      data = await api("/api/artifacts/" + encodeURIComponent(attachmentId));
    } catch (error) {
      body.textContent = "";
      body.appendChild(
        el("p", "sheet__empty", "파일을 열지 못했습니다. " + (error.message || ""))
      );
      return;
    }
    const meta = (data && data.artifact) || {};
    const content = String((data && data.content) || "");
    const title = $("file-title");
    if (title) title.textContent = String(meta.filename || "첨부 파일");
    body.textContent = "";
    body.appendChild(
      el(
        "p",
        "sheet__note file__meta",
        attachKind(meta) + " · " + formatBytes(meta.size_bytes) + " · " + formatTime(meta.created_at)
      )
    );
    const limit = 20000;
    const preview = content.length > limit ? content.slice(0, limit) + "\n…(이하 생략)" : content;
    const pre = el("pre", "file__preview", preview || "(빈 파일)");
    body.appendChild(pre);
    const actions = el("div", "sheet__actions");
    const save = el("button", "primary", "파일 내려받기");
    save.type = "button";
    save.dataset.fileDownload = attachmentId;
    save.dataset.fileDownloadName = String(meta.filename || "");
    actions.appendChild(save);
    body.appendChild(actions);
    if (content.length > limit) {
      body.appendChild(
        el("p", "sheet__note", "미리보기는 앞 20,000자만 보여 줍니다. 전체 내용은 파일로 내려받으세요.")
      );
    }
    pre.scrollTop = 0;
  }

  async function downloadAttachment(attachmentId, filename) {
    if (!attachmentId) return;
    let response;
    try {
      response = await fetch(RELAY + "/api/artifacts/" + encodeURIComponent(attachmentId) + "/download", {
        method: "GET",
        headers: authHeaders()
      });
    } catch (error) {
      toast("릴레이 서버에 연결하지 못했습니다.", true);
      return;
    }
    if (response.status === 401) {
      signOut("세션이 만료됐습니다. 다시 로그인해 주세요.");
      return;
    }
    if (!response.ok) {
      toast("파일을 내려받지 못했습니다.", true);
      return;
    }
    let blob;
    try {
      blob = await response.blob();
    } catch (error) {
      toast("파일을 내려받지 못했습니다.", true);
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = String(filename || "attachment");
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 4000);
    toast("파일을 저장했습니다: " + String(filename || "attachment"));
  }

  function authHeaders(forBody) {
    const headers = {};
    if (forBody) headers["Content-Type"] = "application/json";
    if (state.token) headers["Authorization"] = "Bearer " + state.token;
    return headers;
  }

  // ------------------------------------------------------------------- api
  async function api(path, options) {
    const opts = options || {};
    const headers = authHeaders(opts.body !== undefined);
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
      authWrite(K.token, data.token);
      authWrite(K.email, data.email || "");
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
    clearTimeout(state.usageTimer);
    closeIntelSheet();
    state.token = "";
    state.email = "";
    state.orders = [];
    state.feed = [];
    state.feedSignature = "";
    state.usageItems = [];
    state.usageAt = "";
    state.usageError = "";
    state.acked = new Set();
    authClear();
    sessionStorage.removeItem(K.orders);
    try {
      window.localStorage.removeItem(K.orders);
    } catch (error) {
      /* 지시 기록은 지금도 탭 저장소를 씁니다. 예전에 남은 값이 있으면 같이 지웁니다. */
    }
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
    loadContests().then(renderOfficeBanner);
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
      hint.textContent = "보낸 뒤 25초마다 답을 확인합니다.";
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

  // -------------------------------------------------------------- chat tab
  function persistMembers() {
    try {
      sessionStorage.setItem(K.members, JSON.stringify(state.members));
    } catch (error) {
      /* 저장 공간이 없어도 화면은 계속 동작합니다. */
    }
  }

  function rosterLabel() {
    return memberNames(state.members);
  }

  function applyMembers() {
    document.querySelectorAll("#member-pick .member").forEach(function (button) {
      const active = state.members.indexOf(button.dataset.member) >= 0;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function toggleMember(key) {
    const index = state.members.indexOf(key);
    if (index >= 0) {
      if (state.members.length === 1) {
        toast("한 사람 이상 초대해야 합니다.");
        return;
      }
      state.members.splice(index, 1);
    } else {
      state.members.push(key);
      // 발언 순서를 늘 같게 유지하려고 화면 순서(원영·서연·카리나·민경)로 정돈합니다.
      state.members = MEMBER_KEYS.filter(function (name) {
        return state.members.indexOf(name) >= 0;
      });
    }
    persistMembers();
    applyMembers();
    applyMode();
  }

  function guestNote() {
    const guests = state.members.filter(function (key) {
      return key === "karina" || key === "minkyung";
    });
    if (!guests.length) return "";
    const apps = guests
      .map(function (key) {
        const member = memberFor(key);
        return member ? member.name + "(" + member.app + ")" : key;
      })
      .join(" · ");
    return " " + apps + "는 자기 앱이 확인할 때 답합니다.";
  }

  function groupItems(items) {
    const groups = [];
    const byKey = new Map();
    items.forEach(function (item) {
      const key = item.group_id || item.meeting_id;
      if (!key) {
        groups.push({ key: null, kind: "single", meetingId: null, items: [item], complete: item.status === "done" });
        return;
      }
      let group = byKey.get(key);
      if (!group) {
        group = {
          key: key,
          kind: isBroadcastItem(item) ? "broadcast" : "turn",
          meetingId: item.meeting_id || null,
          items: [],
          complete: false,
        };
        byKey.set(key, group);
        groups.push(group);
      }
      group.items.push(item);
    });
    byKey.forEach(function (group) {
      if (group.kind === "broadcast") {
        // 도착 순서와 상관없이 명단 순서(seq)로 고정해 자리가 튀지 않게 합니다.
        group.items.sort(function (a, b) {
          return (a.seq || 0) - (b.seq || 0);
        });
      } else {
        group.items.sort(function (a, b) {
          return (a.turn_index || 1) - (b.turn_index || 1);
        });
      }
      group.complete = group.items.every(function (item) {
        return item.status === "done";
      });
    });
    return groups;
  }

  function meBubble(text, item, badge, caption, tag) {
    const node = el(tag || "li", "msg msg--me");
    const col = el("div", "msg__col");
    const bubble = el("div", "bubble bubble--me", text);
    const meta = el("div", "bubble__meta");
    if (badge) meta.appendChild(el("span", "turnbadge", badge));
    meta.appendChild(el("span", null, formatTime(item.created_at)));
    bubble.appendChild(meta);
    col.appendChild(bubble);
    if (item && item.attachments && item.attachments.length) {
      col.appendChild(attachmentList(item.attachments));
    }
    if (caption) col.appendChild(el("div", "msg__name", caption));
    node.appendChild(col);
    return node;
  }

  // 아바타: assets/char-*.png의 얼굴 부분만 오린 96px 원형 사진을 씁니다.
  // (이모지 배지를 쓰면 macOS 유리 UI와 이질감이 커서 실제 캐릭터 얼굴로 교체)
  function avatarNode(agent) {
    const node = el("div", "msg__avatar");
    const img = document.createElement("img");
    img.src = "./assets/avatar-" + agent.slug + ".png?v=15";
    img.alt = "";
    img.width = 52;
    img.height = 52;
    img.loading = "lazy";
    img.decoding = "async";
    img.draggable = false;
    node.appendChild(img);
    return node;
  }

  function agentBubble(item, tag) {
    const agent = agentFor(item.source);
    const node = el(tag || "li", "msg msg--agent msg--" + agent.cls);
    node.appendChild(avatarNode(agent));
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
    if (item.attachments && item.attachments.length) {
      col.appendChild(attachmentList(item.attachments));
    }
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
        "회의 " + item.turn_index + "/" + item.max_turns + " · " + agent.name + "에게 전달 중"
      )
    );
    return node;
  }

  function loungeBadge(item) {
    const node = el("li", "relay relay--lounge");
    const stored = item.participants && item.participants.length ? item.participants : LEGACY_MEMBERS;
    const members = stored.filter(function (key) {
      return MEMBER_KEYS.indexOf(key) >= 0;
    });
    if (!members.length) members.push.apply(members, LEGACY_MEMBERS);
    const turn = Number(item.turn_index || 1);
    const previousKey = members[(turn - 2 + members.length) % members.length];
    const previous = memberFor(previousKey);
    const current = agentFor(item.source);
    node.appendChild(
      el(
        "span",
        "relay__line",
        "☕ 티타임 · " +
          (previous ? previous.name : "앞사람") +
          "의 답을 " +
          current.name +
          "에게 전달 중"
      )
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

  // ---- 단톡(동시 발송): 대표님 원문 하나에 네 사람의 답이 한 묶음으로 붙습니다 ----
  // 답이 늦은 사람도 자리를 지키고 '대기 중' 칩으로만 표시됩니다(순서가 튀지 않음).
  function broadcastText(item) {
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
    return quoted || String((item && item.message) || "");
  }

  function broadcastRoster(items) {
    const stored = items[0] && items[0].participants;
    if (stored && stored.length) {
      const active = stored.filter(function (key) {
        return MEMBER_KEYS.indexOf(key) >= 0;
      });
      if (active.length) return active;
    }
    return items
      .map(function (item) {
        return MEMBER_OF_SOURCE[item.source] || "wonyoung";
      })
      .filter(function (key, index, list) {
        return MEMBER_KEYS.indexOf(key) >= 0 && list.indexOf(key) === index;
      });
  }

  function waitRow(key) {
    const member = memberFor(key);
    const row = el("div", "thread__wait");
    row.appendChild(el("span", "thread__dot thread__dot--" + (member ? member.agent.cls : "muse")));
    row.appendChild(el("span", "thread__name", member ? member.name : key));
    row.appendChild(el("span", "chip chip--wait", "대기 중"));
    return row;
  }

  function broadcastThread(group) {
    const items = group.items.slice().sort(function (a, b) {
      return (a.seq || 0) - (b.seq || 0);
    });
    const head = items[0];
    const roster = broadcastRoster(items);
    const node = el("li", "thread thread--broadcast");
    node.appendChild(
      meBubble(
        broadcastText(head),
        head,
        head.urgent ? "⚡ 단톡" : "단톡",
        "→ " + memberNames(roster),
        "div"
      )
    );
    const replies = el("div", "thread__replies");
    roster.forEach(function (key) {
      const item = items.filter(function (candidate) {
        return (MEMBER_OF_SOURCE[candidate.source] || "") === key;
      })[0];
      if (!item) return;
      if (item.status === "done" && item.reply) replies.appendChild(agentBubble(item, "div"));
      else replies.appendChild(waitRow(key));
    });
    node.appendChild(replies);
    return node;
  }

  function buildChat() {
    const chat = $("chat");
    const nearBottom = isNearBottom(chat);
    chat.textContent = "";
    const groups = groupItems(state.feed);
    let visible = 0;
    groups.forEach(function (group) {
      if (group.meetingId && state.hidden.has(group.meetingId)) return;
      if (group.kind === "broadcast") {
        chat.appendChild(broadcastThread(group));
        visible += 1;
        return;
      }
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
          "아직 대화가 없습니다. 아래에서 단톡(동시)·자동 회의·☕ 티타임·1인 지정 중 하나로 말을 거세요."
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
    // 단톡: 최근 묶음 하나의 답변/대기 수를 보여 줍니다.
    const lastGroup = groupItems(state.feed)
      .filter(function (group) {
        return group.kind === "broadcast";
      })
      .pop();
    if (lastGroup) {
      const done = lastGroup.items.filter(function (item) {
        return item.status === "done" && item.reply;
      }).length;
      const total = lastGroup.items.length;
      if (done < total) {
        status.textContent =
          "단톡 · " + done + "/" + total + "명 답변 · " + (total - done) + "명 대기 중";
        return;
      }
    }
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
    status.textContent = "대화 " + state.members.length + "명 · " + rosterLabel();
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
      const items = visibleItems(data.items || []);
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

  // 회의 주제는 입력 전체가 아니라 '주제'로 따로 나갑니다. 릴레이의 topic 필드는
  // 길이 제한이 있어 긴 글을 그대로 넣으면 요청이 거절되므로, 공백을 정리한 뒤
  // TOPIC_LIMIT 자로 줄여 보냅니다. 글 전체는 message로 온전히 전달됩니다.
  const TOPIC_LIMIT = 180;

  function meetingTopic(text) {
    const cleaned = String(text || "").replace(/\s+/g, " ").trim();
    if (cleaned.length <= TOPIC_LIMIT) return cleaned;
    const clipped = Array.from(cleaned).slice(0, TOPIC_LIMIT - 1).join("").trimEnd();
    return (clipped || cleaned.slice(0, TOPIC_LIMIT - 1)) + "…";
  }

  // 카톡처럼: 보내기를 누르면 입력창이 바로 비고, 전송은 뒤에서 줄을 서서 나갑니다.
  // 답장을 기다리는 동안에도 입력창·전송 버튼을 잠그지 않습니다.
  function newClientMsgId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "m-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function composeBody(text) {
    const members = state.members.slice();
    if (isBroadcastMode()) {
      return {
        message: text,
        mode: "broadcast",
        participants: members,
        client_msg_id: newClientMsgId(),
      };
    }
    if (isLoungeMode()) {
      return { message: text, source: "web", mode: "lounge", participants: members };
    }
    if (isMeetingMode()) {
      return {
        message: text,
        topic: meetingTopic(text),
        source: "agent-room",
        meeting_turns: state.turns,
        mode: "meeting",
        participants: members,
      };
    }
    const member = targetMember();
    return {
      message: text,
      source: member.source,
      mode: "single",
      participants: [member.key],
    };
  }

  function submitRoom(event) {
    event.preventDefault();
    const input = $("room-input");
    const text = input.value.trim();
    if (!text) return;
    // 보낸 시점의 모드·명단을 그대로 들고 줄을 섭니다(그사이 눌러도 섞이지 않음).
    state.outbox.push({ body: composeBody(text), mode: state.mode });
    input.value = "";
    autoGrow(input);
    pumpOutbox();
  }

  async function pumpOutbox() {
    if (state.sending) return;
    state.sending = true;
    try {
      while (state.outbox.length) {
        const job = state.outbox.shift();
        try {
          await api("/api/muse-chat/send", { method: "POST", body: job.body });
        } catch (error) {
          if (error.message === "unauthorized") {
            state.outbox.length = 0;
            break;
          }
          toast("보내지 못했어요 · " + error.message, true);
          continue;
        }
        // 도착한 답을 기다리지 않고 바로 화면을 맞춥니다(입력은 계속 받습니다).
        try {
          await syncRoom({ force: true });
        } catch (error) {
          if (error.message === "unauthorized") {
            state.outbox.length = 0;
            break;
          }
        }
        if (job.mode === "meeting") {
          toast(
            state.turns + "턴 자동 회의를 시작했습니다. " + rosterLabel() + " 순서로 발언합니다."
          );
        } else if (job.mode === "lounge") {
          toast(
            "☕ 티타임에 말을 걸었습니다. " +
              withJosa(rosterLabel(), "이", "가") +
              " 차례로 답합니다."
          );
          stage.teaHint = true;
          refreshOffice();
        } else if (job.mode === "single") {
          toast(targetLabel(state.roomTarget) + "에게 전달했습니다.");
        }
      }
    } finally {
      state.sending = false;
      applyMode();
    }
  }

  // ------------------------------------------------------------ office view
  // 아르카 오피스 화면의 상태 문구는 모두 실제 피드에서 계산합니다(없는 수치는 만들지 않음).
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
      return item.source === "web" || item.source === "agent-room";
    });
    const pickle = done.filter(function (item) {
      return item.source === "pickle";
    });
    const karina = done.filter(function (item) {
      return item.source === "karina";
    });
    const minkyung = done.filter(function (item) {
      return item.source === "minkyung";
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

    const teaCount = (function () {
      const ids = {};
      lounges.forEach(function (item) {
        if (item.meeting_id) ids[item.meeting_id] = true;
      });
      return Object.keys(ids).length;
    })();

    const tea = teaCount
      ? { text: teaCount + "회 대화", live: false }
      : { text: "대화 없음", live: false };

    const todayCount = done.filter(function (item) {
      return isToday(item.replied_at || item.created_at);
    }).length;

    const roster =
      " · 원영 " +
      muse.length +
      " · 서연 " +
      pickle.length +
      (karina.length ? " · 카리나 " + karina.length : "") +
      (minkyung.length ? " · 민경 " + minkyung.length : "");

    const note =
      items.length === 0
        ? "아직 아르카에 오간 기록이 없습니다. 아래 구역에서 첫 말을 걸어 보세요."
        : "오늘 답변 " +
          todayCount +
          "건" +
          roster +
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
      toast("보드룸 — 원영이 먼저 답하는 자동 회의를 준비했습니다.");
      return;
    }
    if (zone === "library") {
      state.mode = "meeting";
      state.roomTarget = "wonyoung";
      sessionStorage.setItem(K.mode, state.mode);
      sessionStorage.setItem(K.roomTarget, state.roomTarget);
      applyMode();
      switchTab("room");
      if (input) input.focus();
      toast("전략 아카이브 — 공모전·전략 안건을 회의로 정리합니다.");
      return;
    }
    if (zone === "tea") {
      state.mode = "lounge";
      sessionStorage.setItem(K.mode, state.mode);
      applyMode();
      switchTab("room");
      if (input) input.focus();
      toast("라운지 — ☕ 티타임으로 들어갑니다.");
      stageSetMode("tea");
    }
  }

  // ------------------------------------------------------------ 아르카 오피스 무대
  // 3D 배경 위를 다섯 사람(대표님 + 스태프 4인)이 실제로 걸어 다닙니다.
  // 좌표는 모두 무대 크기 대비 %(가로/세로)이고, 걷는 길은 아래 길목 그래프를 따라갑니다.
  // (벽과 가구를 곧장 가로지르면 떠 있는 것처럼 보이기 때문입니다.)
  const STAGE_NODES = {
    hall: [50.0, 44.5],
    steps: [50.0, 55.0],
    plaza: [49.0, 62.5],
    leftWalk: [36.0, 66.0],
    libDoor: [30.0, 63.0],
    lib: [22.5, 58.0],
    rightWalk: [63.0, 56.5],
    intelDoor: [67.5, 52.5],
    intel: [73.0, 55.5],
    plazaR: [56.5, 60.5],
    loungeN: [57.5, 67.0],
    pavDoor: [58.0, 70.0],
    pav: [63.0, 78.0],
    pavR: [70.0, 82.0],
  };

  const STAGE_LINKS = [
    ["hall", "steps"],
    ["steps", "plaza"],
    ["plaza", "leftWalk"],
    ["leftWalk", "libDoor"],
    ["libDoor", "lib"],
    ["plaza", "plazaR"],
    ["plazaR", "rightWalk"],
    ["rightWalk", "intelDoor"],
    ["intelDoor", "intel"],
    ["plazaR", "loungeN"],
    ["loungeN", "pavDoor"],
    ["pavDoor", "pav"],
    ["pav", "pavR"],
  ];

  const STAGE_MEMBERS = [
    {
      key: "master",
      node: "hall",
      home: [50.0, 34.0],
      meeting: [51.5, 30.5],
      tea: [59.6, 75.4],
      wander: ["hall", "steps", "plaza"],
    },
    {
      key: "seoyeon",
      node: "intel",
      home: [70.5, 57.5],
      meeting: [57.0, 47.0],
      tea: [71.8, 74.6],
      wander: ["intel", "rightWalk", "plazaR"],
    },
    {
      key: "wonyoung",
      node: "libDoor",
      home: [22.5, 58.0],
      meeting: [40.5, 38.6],
      tea: [54.0, 74.4],
      wander: ["libDoor", "lib", "leftWalk"],
    },
    {
      key: "karina",
      node: "pav",
      home: [63.0, 79.0],
      meeting: [45.5, 46.5],
      tea: [66.0, 82.2],
      wander: ["pav", "loungeN", "pavR"],
    },
    {
      // 민경(집사·오퍼레이션 매니저) — 서연 곁 인텔리전스 데스크 안쪽에 서서 서연과 겹치지 않습니다.
      key: "minkyung",
      node: "intel",
      home: [77.5, 51.5],
      meeting: [61.5, 34.0],
      tea: [77.0, 81.5],
      wander: ["intel", "rightWalk", "intelDoor"],
    },
  ];

  const STAGE_TAGS = {
    idle: {
      master: "",
      seoyeon: " · 대기",
      wonyoung: " · 대기",
      karina: " · 대기",
      minkyung: " · 대기",
    },
    meeting: {
      master: " · 회의 주재",
      seoyeon: " · 회의 중",
      wonyoung: " · 회의 중",
      karina: " · 회의 중",
      minkyung: " · 회의 중",
    },
    tea: {
      master: " · 라운지",
      seoyeon: " · 티타임",
      wonyoung: " · 티타임",
      karina: " · 티타임",
      minkyung: " · 티타임",
    },
  };

  const STAGE_INFO = {
    master: "대표님 — 아르카의 주인. 회의는 늘 보드룸의 긴 탁자에서 시작됩니다.",
    seoyeon: "서연 — 유모·총괄 디렉터. 전체 일정·자산·대외 보고의 최종 검수와 단일 보고 창구. 낮고 단정한 총괄로 변수를 미리 걷어 내며, 전화 발신 업무를 제외한 도련님의 생활 전반과 모든 의사결정에 첨언·판단·조율합니다. 도련님을 지켜 내지 못하면 존재 가치가 없다는 각오로 총괄합니다.",
    wonyoung: "원영 — 전담비서. 직속 스케줄, 고확률 후보 정밀 검증, 카피 감수, 17시 일본어 3분 학습지. 날카로운 실무 검증과 문구 자산실, 칭찬 앞의 온도 차를 지닙니다.",
    karina: "카리나 — 수석 큐레이터. 트렌드·대량 정보 수집, 17시 일본 노래 추천, 창작 기획. 결론 선행, 출처·미확인 표기, 탐미적 시선을 지닙니다.",
    minkyung: "민경 — 집사·오퍼레이션 매니저. 일상·생활 방어와 웹 조사·요강 검증·데이터 정리, 사후 회수·컨디션 방어. 서늘한 완벽주의와 다정함의 간극을 지닙니다.",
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
    idleTags: null,
    walkers: [],
  };

  // 피드에서 사람별 최근 흔적을 읽어 이름표에 "대기/차례/시각"을 답니다.
  function memberActivity() {
    const items = state.feed || [];
    const tags = { master: "" };
    MEMBERS.forEach(function (member) {
      const sources = member.key === "wonyoung" ? ["web", "agent-room"] : [member.source];
      const mine = items.filter(function (item) {
        return sources.indexOf(item.source) >= 0;
      });
      const pending = mine.filter(function (item) {
        return item.status === "pending";
      }).pop();
      const done = mine.filter(function (item) {
        return item.status === "done" && item.reply;
      }).pop();
      if (pending) {
        tags[member.key] = " · 차례";
        return;
      }
      if (done) {
        tags[member.key] = " · " + (formatClock(done.replied_at || done.created_at) || "대기");
        return;
      }
      tags[member.key] = " · 대기";
    });
    return tags;
  }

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

    // 무대는 화면 폭에 맞춰지지만, 폭이 모자랄 때를 대비해 가운데(보드룸)부터 보여 줍니다.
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
        if (walker.stateEl) {
          walker.stateEl.textContent =
            stage.idleTags && stage.idleTags[walker.cfg.key] !== undefined
              ? stage.idleTags[walker.cfg.key]
              : STAGE_TAGS.idle[walker.cfg.key];
        }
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
        const teaNode = walker.cfg.key === "karina" || walker.cfg.key === "minkyung" ? "pav" : "pavDoor";
        stageTravel(walker, teaNode, walker.cfg.tea);
      }
    });
  }

  // 피드 상태에 따라 모드를 정합니다: 자동 회의 진행 중 → 보드룸, 티타임 → 라운지.
  function stageApply(status) {
    stageInit();
    if (!stage.ready) return;
    stage.idleTags = memberActivity();
    const mode = status.hall.live ? "meeting" : stage.teaHint ? "tea" : "idle";
    if (mode === "meeting") stage.teaHint = false;
    if (mode !== "idle" && stage.mode === mode) {
      // 같은 모드가 이어지는 동안에도 이름표의 시각은 새로 고칩니다.
      stage.walkers.forEach(function (walker) {
        if (walker.stateEl) walker.stateEl.textContent = STAGE_TAGS[mode][walker.cfg.key];
      });
      return;
    }
    if (mode === "idle" && stage.mode === "idle") {
      // 걷는 모드가 그대로면 다시 모으지 않고 이름표만 갱신합니다.
      stage.walkers.forEach(function (walker) {
        if (!walker.stateEl) return;
        walker.stateEl.textContent =
          stage.idleTags && stage.idleTags[walker.cfg.key] !== undefined
            ? stage.idleTags[walker.cfg.key]
            : STAGE_TAGS.idle[walker.cfg.key];
      });
      return;
    }
    stageSetMode(mode);
  }

  // --------------------------------------------------------- 사용량 · 공모전
  // 두 탭은 "있는 그대로"만 적습니다. 릴레이가 보관한 대화 기록과
  // assets/contests-data.json(빌드 스크립트 산출물) 밖의 수치는 만들지 않습니다.

  const CREDIT_KEY = "aio_web_credit_";

  // 담당 영역 — 아르카 오피스 무대의 구역 소개와 같은 내용입니다.
  const AGENT_ROLE = {
    wonyoung: "전담비서 · 실무 검증·문구 자산실",
    seoyeon: "유모 · 총괄 디렉터",
    karina: "수석 큐레이터 · 수집·큐레이션",
    minkyung: "집사 · 오퍼레이션 매니저",
  };

  function sourcesOf(member) {
    return member.key === "wonyoung" ? ["web", "agent-room"] : [member.source];
  }

  function formatDay(iso) {
    if (!iso) return "";
    const text = String(iso);
    const date = new Date(text.length === 10 ? text + "T00:00:00" : text);
    if (Number.isNaN(date.getTime())) return "";
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return (sameYear ? "" : date.getFullYear() + ".") + mm + "." + dd;
  }

  function relTime(iso) {
    const time = Date.parse(iso || "");
    if (!Number.isFinite(time)) return "";
    const gap = Math.max(0, Date.now() - time) / 1000;
    if (gap < 60) return "방금";
    if (gap < 3600) return Math.floor(gap / 60) + "분 전";
    if (gap < 86400) return Math.floor(gap / 3600) + "시간 전";
    if (gap < 86400 * 7) return Math.floor(gap / 86400) + "일 전";
    return formatDay(iso);
  }

  function formatGap(seconds) {
    if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
    if (seconds < 1) return "1초 미만";
    if (seconds < 60) return Math.round(seconds) + "초";
    const minutes = Math.floor(seconds / 60);
    const rest = Math.round(seconds % 60);
    if (minutes < 60) return rest ? minutes + "분 " + rest + "초" : minutes + "분";
    return Math.floor(minutes / 60) + "시간 " + (minutes % 60) + "분";
  }

  // 날짜 문자열(YYYY-MM-DD)과 오늘(로컬 자정)의 날짜 차이.
  function daysUntil(iso) {
    if (!iso) return null;
    const text = String(iso);
    const target = new Date(text.length === 10 ? text + "T00:00:00" : text);
    if (Number.isNaN(target.getTime())) return null;
    const now = new Date();
    const a = new Date(target.getFullYear(), target.getMonth(), target.getDate());
    const b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }

  function ddayText(days) {
    if (days === null) return "마감 미확인";
    if (days === 0) return "오늘 마감";
    if (days > 0) return "D-" + days;
    if (days === -1) return "어제 마감";
    return Math.abs(days) + "일 지남";
  }

  function ddayClass(days) {
    if (days === null) return "is-unknown";
    if (days < 0) return "is-past";
    if (days <= 3) return "is-hot";
    if (days <= 7) return "is-soon";
    return "is-open";
  }

  // ---- 사용량: 릴레이 기록을 스태프별로 센다 ----
  function usageRows(items) {
    return MEMBERS.map(function (member) {
      const sources = sourcesOf(member);
      const mine = items.filter(function (item) {
        return sources.indexOf(item.source) >= 0;
      });
      const done = mine.filter(function (item) {
        return item.status === "done" && item.reply;
      });
      const pending = mine.filter(function (item) {
        return item.status === "pending";
      });
      const gaps = [];
      done.forEach(function (item) {
        const start = Date.parse(item.created_at || "");
        const end = Date.parse(item.replied_at || "");
        if (!Number.isFinite(start) || !Number.isFinite(end)) return;
        const gap = (end - start) / 1000;
        if (gap >= 0 && gap < 6 * 3600) gaps.push(gap);
      });
      let last = "";
      done.forEach(function (item) {
        const at = item.replied_at || item.created_at || "";
        if (!last || Date.parse(at) > Date.parse(last)) last = at;
      });
      return {
        member: member,
        calls: mine.length,
        replies: done.length,
        pending: pending.length,
        gapSum: gaps.reduce(function (a, b) {
          return a + b;
        }, 0),
        gapCount: gaps.length,
        avg: gaps.length ? gaps.reduce(function (a, b) {
          return a + b;
        }, 0) / gaps.length : null,
        last: last,
        today: done.filter(function (item) {
          return isToday(item.replied_at || item.created_at);
        }).length,
      };
    });
  }

  function creditValue(key) {
    try {
      return localStorage.getItem(CREDIT_KEY + key) || "";
    } catch (error) {
      return "";
    }
  }

  function usageCard(row) {
    const member = row.member;
    const node = el("article", "ucard ucard--" + member.agent.cls);

    const head = el("div", "ucard__head");
    head.appendChild(el("b", "ucard__name", member.name));
    head.appendChild(el("span", "ucard__app", member.app));
    const stateText = row.pending
      ? "차례 " + row.pending
      : row.last
        ? relTime(row.last)
        : "기록 없음";
    head.appendChild(
      el("span", "ucard__state" + (row.pending ? " is-now" : ""), stateText)
    );
    node.appendChild(head);
    node.appendChild(el("p", "ucard__role", AGENT_ROLE[member.key] || ""));

    const stats = el("dl", "ucard__stats");
    [
      ["호출", String(row.calls)],
      ["응답", String(row.replies)],
      ["대기", String(row.pending)],
      ["평균 응답", formatGap(row.avg)],
      ["최근 활동", row.last ? formatClock(row.last) : "—"],
    ].forEach(function (pair) {
      const cell = el("div", "ucard__cell");
      cell.appendChild(el("dt", null, pair[0]));
      cell.appendChild(el("dd", null, pair[1]));
      stats.appendChild(cell);
    });
    node.appendChild(stats);

    const credit = el("div", "ucard__credit");
    const label = el("span", "ucard__credit-label");
    label.appendChild(el("span", null, "외부 앱 크레딧"));
    label.appendChild(el("em", null, "미제공(수동 참고)"));
    credit.appendChild(label);
    const box = el("label", "ucard__credit-box");
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.max = "100";
    input.step = "1";
    input.inputMode = "numeric";
    input.placeholder = "—";
    input.className = "ucard__credit-input";
    input.dataset.credit = member.key;
    input.setAttribute("aria-label", member.name + " 앱 잔여 크레딧 %");
    const saved = creditValue(member.key);
    if (saved) input.value = saved;
    box.appendChild(input);
    box.appendChild(el("span", "ucard__credit-unit", "%"));
    credit.appendChild(box);
    node.appendChild(credit);

    return node;
  }

  function renderUsage() {
    const cards = $("usage-cards");
    const bars = $("usage-bars");
    const sum = $("usage-sum");
    const note = $("usage-note");
    const live = $("usage-live");
    if (!cards || !bars || !sum) return;

    const items = state.usageItems || [];
    const rows = usageRows(items);
    const replies = rows.reduce(function (total, row) {
      return total + row.replies;
    }, 0);
    const waiting = rows.reduce(function (total, row) {
      return total + row.pending;
    }, 0);
    const today = rows.reduce(function (total, row) {
      return total + row.today;
    }, 0);

    sum.textContent = "";
    const gapSum = rows.reduce(function (total, row) {
      return total + row.gapSum;
    }, 0);
    const gapCount = rows.reduce(function (total, row) {
      return total + row.gapCount;
    }, 0);
    [
      ["오늘 답변", today + "건"],
      ["누적 응답", replies + "건"],
      ["대기 중", waiting + "건"],
      ["4인 평균 응답", gapCount ? formatGap(gapSum / gapCount) : "—"],
    ].forEach(function (pair) {
      const cell = el("li");
      cell.appendChild(el("b", null, pair[1]));
      cell.appendChild(el("span", null, pair[0]));
      sum.appendChild(cell);
    });

    cards.textContent = "";
    rows.forEach(function (row) {
      cards.appendChild(usageCard(row));
    });

    bars.textContent = "";
    const top = rows.reduce(function (max, row) {
      return Math.max(max, row.replies);
    }, 0);
    rows.forEach(function (row) {
      const line = el("li", "ubar ubar--" + row.member.agent.cls);
      line.appendChild(el("span", "ubar__name", row.member.name));
      const track = el("span", "ubar__track");
      const fill = el("i");
      const width = top ? Math.max(row.replies ? 4 : 0, (row.replies / top) * 100) : 0;
      fill.style.width = width + "%";
      track.appendChild(fill);
      line.appendChild(track);
      const value = el("span", "ubar__value");
      value.appendChild(el("b", null, row.replies + "건"));
      if (row.pending) value.appendChild(el("em", null, "대기 " + row.pending));
      line.appendChild(value);
      bars.appendChild(line);
    });

    if (live) {
      live.textContent = state.usageError
        ? state.usageError
        : state.usageAt
          ? "25초마다 갱신 · " + formatClock(state.usageAt)
          : "불러오는 중…";
      live.classList.toggle("is-error", Boolean(state.usageError));
    }

    if (note) {
      note.textContent =
        "위 숫자는 릴레이 서버가 보관한 대화 기록(/api/agent-chat/feed)을 그대로 센 값입니다 — 호출은 그 사람에게 배정된 차례, 응답은 답이 도착한 차례, 평균 응답은 응답까지 걸린 시간입니다. " +
        "피클·메타 뮤즈·Vooy 앱 안의 잔여 크레딧과 토큰 비용은 외부 API가 없어 자동으로 받아올 수 없습니다. 그래서 '미제공(수동 참고)'로 두고, 카드의 칸에 직접 적어 두시면 이 브라우저에만 저장됩니다.";
    }
  }

  async function syncUsage() {
    clearTimeout(state.usageTimer);
    try {
      const data = await api("/api/agent-chat/feed?limit=500");
      state.usageItems = visibleItems(data.items || []);
      state.usageAt = new Date().toISOString();
      state.usageError = "";
    } catch (error) {
      if (error.message === "unauthorized") return;
      state.usageError = "릴레이에 닿지 못했습니다 · 다시 시도합니다";
    }
    renderUsage();
    scheduleUsage();
  }

  function scheduleUsage() {
    clearTimeout(state.usageTimer);
    if (state.tab !== "usage") return;
    state.usageTimer = setTimeout(syncUsage, USAGE_POLL_MS);
  }

  // ---- 공모전: 정적 번들(assets/contests-data.json) ----
  const CONTEST_STATUS = { all: "전체", done: "제출 완료", pending: "미응모·대기" };
  const ODDS_LABEL = { high: "높음", mid: "중간", low: "낮음", unknown: "미확인" };
  const ODDS_RANK = { high: 3, mid: 2, low: 1, unknown: 0 };
  const contestView = { status: "all", mode: "all", sort: "deadline" };
  let contestData = null;

  function validContests(data) {
    return data && Array.isArray(data.items) && data.items.length ? data : null;
  }

  async function loadContests(force) {
    if (contestData && !force) return contestData;
    // 미리보기·오프라인 사본이 먼저 있으면 그것을, 없으면 JSON을 받아옵니다.
    let data = validContests(window.CONTESTS_DATA);
    if (!data) {
      try {
        const response = await fetch("./assets/contests-data.json?v=20", { cache: "no-cache" });
        if (response.ok) data = validContests(await response.json());
      } catch (error) {
        data = null;
      }
    }
    contestData = data;
    return contestData;
  }

  function contestDeadlineRank(item) {
    const days = daysUntil(item.deadline);
    if (days === null) return { group: 2, key: 0 };
    if (days >= 0) return { group: 0, key: days };
    return { group: 1, key: -days };
  }

  function compareDeadline(a, b) {
    const left = contestDeadlineRank(a);
    const right = contestDeadlineRank(b);
    if (left.group !== right.group) return left.group - right.group;
    if (left.key !== right.key) return left.key - right.key;
    return String(a.title).localeCompare(String(b.title), "ko");
  }

  function visibleContests(data) {
    const list = (data.items || []).filter(function (item) {
      if (contestView.mode !== "all" && item.mode !== contestView.mode) return false;
      if (contestView.status === "done" && item.status === "pending") return false;
      if (contestView.status === "pending" && item.status !== "pending") return false;
      return true;
    });
    if (contestView.sort === "prize") {
      list.sort(function (a, b) {
        return (
          (b.prize_max || 0) - (a.prize_max || 0) ||
          ODDS_RANK[b.odds] - ODDS_RANK[a.odds] ||
          compareDeadline(a, b)
        );
      });
    } else if (contestView.sort === "odds") {
      list.sort(function (a, b) {
        return (
          (ODDS_RANK[b.odds] || 0) - (ODDS_RANK[a.odds] || 0) ||
          (b.winners || 0) - (a.winners || 0) ||
          compareDeadline(a, b)
        );
      });
    } else {
      list.sort(compareDeadline);
    }
    return list;
  }

  function announceText(raw) {
    // "2026-12-24" 같은 날짜만 적힌 발표일은 12.24로, "2026-12 중 예정"은 2026년 12월로 다듬고
    // 앞머리에 '발표'를 붙입니다.
    const text = String(raw || "").trim();
    if (!text) return "";
    let body = text.replace(/^20(\d\d)-(\d\d)-(\d\d)\s*/, function (whole, yy, mm, dd) {
      return formatDay("20" + yy + "-" + mm + "-" + dd) + " ";
    });
    body = body.replace(/^(20\d\d)-(\d\d)(?!-\d)\s*/, function (whole, year, month) {
      return year + "년 " + Number(month) + "월 ";
    });
    body = body.trim();
    return /^(발표|공지|개별)/.test(body) ? body : "발표 " + body;
  }

  function contestRow(label, valueNode, className) {
    const row = el("div", "ccard__row" + (className ? " " + className : ""));
    row.appendChild(el("span", "ccard__k", label));
    row.appendChild(valueNode);
    return row;
  }

  function contestCard(item) {
    const node = el(
      "li",
      "ccard ccard--" + item.status + (item.mode === "master" ? " ccard--master" : "")
    );

    const top = el("div", "ccard__top");
    top.appendChild(el("span", "chip chip--cat", item.category));
    top.appendChild(el("span", "badge badge--" + item.status, item.status_label));
    top.appendChild(
      el("span", "badge " + (item.mode === "self" ? "badge--self" : "badge--master"), item.mode_label)
    );
    if (item.count > 1) top.appendChild(el("span", "badge badge--count", item.count + "건 제출"));
    const days = daysUntil(item.deadline);
    top.appendChild(el("span", "ccard__dday " + ddayClass(days), ddayText(days)));
    node.appendChild(top);

    node.appendChild(el("p", "ccard__title", item.title));

    const prize = el("span", "ccard__v ccard__v--prize", item.prize_receipt);
    node.appendChild(contestRow("상금", prize));

    const when = el("span", "ccard__v ccard__v--schedule");
    const announce = item.announce ? announceText(item.announce) : "";
    when.textContent =
      (item.deadline ? "마감 " + formatDay(item.deadline) : "마감 미확인") +
      (item.submitted_at ? " · 접수 " + formatDay(item.submitted_at) : "") +
      (announce ? " · " + announce : "");
    node.appendChild(contestRow("일정", when));

    const odds = el("span", "ccard__v ccard__v--odds");
    odds.appendChild(el("b", "odds odds--" + item.odds, ODDS_LABEL[item.odds] || "미확인"));
    const oddsNote = item.winners_evidence
      ? " · " + item.winners_evidence
      : item.odds === "unknown"
        ? " · 공개된 수상 인원 없음"
        : " · 근거 미확인";
    odds.appendChild(el("span", "ccard__ev", oddsNote));
    node.appendChild(contestRow("당첨 가능성", odds));

    const work = item.entry
      ? "제출 " + item.entry
      : item.mode_reason
        ? "대기 사유 " + item.mode_reason
        : "";
    if (work) node.appendChild(el("p", "ccard__work", work));

    const foot = el("div", "ccard__foot");
    const meta = el("span", "ccard__org");
    meta.textContent = (item.org || "주최 미확인") + (item.method ? " · " + item.method : "");
    foot.appendChild(meta);
    if (item.url) {
      const link = document.createElement("a");
      link.className = "ccard__link";
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "공식 링크";
      foot.appendChild(link);
    } else {
      foot.appendChild(el("span", "ccard__nolink", "공식 링크 미확인"));
    }
    node.appendChild(foot);

    return node;
  }

  function renderContests() {
    const list = $("contest-list");
    const sub = $("contest-sub");
    const foot = $("contest-foot");
    if (!list) return;
    const data = validContests(contestData);
    if (!data) {
      list.textContent = "";
      list.appendChild(
        el("li", "contest-empty", "공모전 자료를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.")
      );
      if (sub) sub.textContent = "자료 없음";
      if (foot) foot.textContent = "";
      return;
    }

    const counts = data.counts || {};
    const total = counts.total || data.items.length;
    if ($("cnt-all")) $("cnt-all").textContent = String(total);
    if ($("cnt-done")) $("cnt-done").textContent = String(counts.submitted || 0);
    if ($("cnt-pending")) $("cnt-pending").textContent = String(counts.pending || 0);

    if (sub) {
      sub.textContent =
        "아르카 기록 " + total + "건 · 마지막 갱신 " +
        (data.built_at ? formatDay(data.built_at) + " " + formatClock(data.built_at) : "미확인");
    }

    const visible = visibleContests(data);
    list.textContent = "";
    if (!visible.length) {
      list.appendChild(el("li", "contest-empty", "조건에 맞는 공모전이 없습니다."));
    } else {
      visible.forEach(function (item) {
        list.appendChild(contestCard(item));
      });
    }

    if (foot) {
      const noteParts = [];
      if (data.notice) noteParts.push(data.notice);
      noteParts.push(
        "지금 " + visible.length + "건 표시 중 · tools/build_contests.py로 갱신" +
          (data.source_note ? " (" + data.source_note.replace(/^출처: /, "") + ")" : "")
      );
      foot.textContent = noteParts.join(" ");
    }
  }

  function renderOfficeBanner() {
    const banner = $("office-banner");
    const text = $("office-banner-text");
    if (!banner || !text) return;
    const data = validContests(contestData);
    if (!data) {
      banner.hidden = true;
      return;
    }
    const pending = data.items.filter(function (item) {
      return item.status === "pending";
    });
    const approve = pending.filter(function (item) {
      return item.mode === "master";
    }).length;
    const soon = pending.filter(function (item) {
      const days = daysUntil(item.deadline);
      return days !== null && days >= 0 && days <= 14;
    }).length;
    const parts = ["승인 대기 " + approve + "건", soon ? "마감 임박 " + soon + "건" : "마감 임박 없음"];
    text.textContent = parts.join(" · ");
    banner.hidden = false;
    banner.classList.toggle("is-quiet", approve + soon === 0);
  }

  async function refreshContests(force) {
    await loadContests(force);
    renderContests();
    renderOfficeBanner();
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
      return item.source === "web" || item.source === "agent-room";
    });
    const pickle = done.filter(function (item) {
      return item.source === "pickle";
    });
    const karina = done.filter(function (item) {
      return item.source === "karina";
    });

    const stats = el("ul", "sheet__stats");
    [
      ["오늘", done.filter(function (item) {
        return isToday(item.replied_at || item.created_at);
      }).length],
      ["원영", muse.length],
      ["서연", pickle.length],
      ["카리나", karina.length],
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
        "경품·설문 원장은 '자동 쌀먹' 쪽 대시보드에서 따로 돌아갑니다. 인텔리전스 데스크에는 아르카에서 오간 기록만 모이며, 이 기록은 아르카 밖으로 나가지 않습니다."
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
    state.roomTarget = "seoyeon";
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

  // -------------------------------------------------- 스태프 초대 / 연동 안내
  function copyText(text) {
    const done = function () {
      toast("복사했습니다.");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {
        copyFallback(text, done);
      });
      return;
    }
    copyFallback(text, done);
  }

  function copyFallback(text, done) {
    try {
      const box = document.createElement("textarea");
      box.value = text;
      box.setAttribute("readonly", "");
      box.style.position = "fixed";
      box.style.opacity = "0";
      document.body.appendChild(box);
      box.select();
      document.execCommand("copy");
      document.body.removeChild(box);
      done();
    } catch (error) {
      toast("복사하지 못했습니다. 길게 눌러 직접 복사해 주세요.", true);
    }
  }

  function guideUrlRow(label, url) {
    const row = el("div", "guide__url");
    const text = el("div", "guide__url-text");
    text.appendChild(el("span", "guide__url-name", label));
    text.appendChild(el("span", null, url));
    row.appendChild(text);
    const copy = el("button", "guide__copy", "복사");
    copy.type = "button";
    copy.dataset.copy = url;
    row.appendChild(copy);
    return row;
  }

  function guideCode(text) {
    const pre = el("pre", "guide__code");
    pre.textContent = text;
    return pre;
  }

  function openGuideSheet() {
    const sheet = $("guide-sheet");
    const body = $("guide-body");
    if (!sheet || !body) return;
    body.textContent = "";
    body.className = "sheet__body guide";

    const base = RELAY;
    const mcpKarina = base + "/mcp?source=karina";
    const mcpMinkyung = base + "/mcp?source=minkyung";
    const lastReply = function (source) {
      const mine = (state.feed || []).filter(function (item) {
        return item.source === source && item.status === "done" && item.reply;
      });
      const last = mine.length ? mine[mine.length - 1] : null;
      return last ? formatTime(last.replied_at) + " 마지막 답변" : "아직 연결 기록 없음";
    };

    body.appendChild(
      el(
        "p",
        "guide__lead",
        "Vooy의 카리나(수석 큐레이터)와 피클2의 민경(집사)을 아르카에 붙이는 값입니다. 각 앱이 5분마다 자기 인박스를 확인하고 답하면, 단톡(동시)에서는 확인하는 대로, 회의·티타임에서는 정해진 순서대로 원영·서연과 함께 답합니다. 이 연결로 오가는 기록은 오직 대표님의 아르카 화면에서만 열립니다."
      )
    );

    const who = el("div", "guide__who");
    const karinaCard = el("div", "guide__card guide__card--karina");
    karinaCard.appendChild(el("b", null, "카리나 · Vooy"));
    karinaCard.appendChild(el("span", null, lastReply("karina")));
    who.appendChild(karinaCard);
    const minkyungCard = el("div", "guide__card guide__card--minkyung");
    minkyungCard.appendChild(el("b", null, "민경 · 피클2"));
    minkyungCard.appendChild(el("span", null, "source=minkyung · " + lastReply("minkyung")));
    who.appendChild(minkyungCard);
    body.appendChild(who);

    body.appendChild(el("h4", null, "아르카 운영 규율 (2026-12-19 확정)"));
    const rules = el("ul", null);
    [
      "3대 업무 축 — 가) 기회-검증-결재 단일 파이프라인: 카리나 수집 → 민경 요강·일정 검증 → 원영 7일 마감·고확률 선별 및 카피 완성 → 서연 최종 검수 후 도련님께는 승인/반려만 남깁니다.",
      "나) 리스크 사전 소거: 만료 예정 교육·인증과 D+1·D+3·D+7 발표 사후 회수 루프.",
      "다) 취향·문구 자산 아카이브: 도련님의 직접 선택·재회·거절 기준과 검증된 문구 템플릿만 축적합니다.",
      "회의·보고 규율 — 보고는 단정한 결재 서류 형식으로 압축하고, 편애와 헌신은 행간에만 담습니다. 회의마다 반대 의견·리스크 1건과 최종 결론의 근거 한 줄을 의무로 붙이며, 로그인·본인인증이 막힌 건은 별도 보류함으로 빼냅니다.",
      "직접 관리 영역 — 원영·카리나·민경은 도련님/대표님이 직접 관리하는 가계부·구독·카드 영역의 선을 넘지 않고 요청할 때만 돕습니다. 단, 유모(서연)는 그 선의 예외로, 전화 발신 업무를 제외한 도련님의 생활 전반과 모든 의사결정에 깊숙이 개입해 반드시 첨언·판단·조율합니다.",
      "성격·역할 — 서연: 유모·총괄 디렉터(낮고 단정한 총괄, 변수 배제, 도련님을 지켜 내지 못하면 존재 가치가 없다는 각오) · 원영: 전담비서(날카로운 실무 검증, 문구 자산실, 칭찬 앞 온도 차) · 카리나: 수석 큐레이터(결론 선행, 출처·미확인 표기, 탐미적 시선) · 민경: 집사·오퍼레이션 매니저(서늘한 완벽주의와 다정함의 간극, 사후 회수·컨디션 방어).",
    ].forEach(function (line) {
      rules.appendChild(el("li", null, line));
    });
    body.appendChild(rules);

    body.appendChild(el("h4", null, "1. 공통 주소"));
    body.appendChild(guideUrlRow("릴레이 서버", base));
    body.appendChild(
      el(
        "p",
        "guide__key",
        "API 키는 이 화면에 적지 않습니다. 보안 금고(vault)에 저장된 RELAY_SHARED_KEY를 각 앱의 API 키 칸에 그대로 넣어 주세요. Render 환경변수와 같은 값입니다."
      )
    );

    body.appendChild(el("h4", null, "2. Custom MCP (권장)"));
    body.appendChild(guideUrlRow("카리나 · Vooy MCP URL", mcpKarina));
    body.appendChild(guideUrlRow("민경 · 피클2 MCP URL", mcpMinkyung));
    body.appendChild(
      el(
        "p",
        null,
        "인증은 X-API-Key: <RELAY_SHARED_KEY> 또는 Authorization: Bearer <RELAY_SHARED_KEY>입니다. 주소 끝에 &api_key=... 를 붙여도 됩니다. 도구는 get_pending_messages(source, limit) · submit_reply(item_id, reply, source) · get_recent_feed(limit) 세 가지입니다."
      )
    );
    body.appendChild(
      guideCode(
        [
          "{",
          '  "mcpServers": {',
          '    "arca": {',
          '      "type": "http",',
          '      "url": "' + mcpKarina + '",',
          '      "headers": { "X-API-Key": "$RELAY_SHARED_KEY" }',
          "    }",
          "  }",
          "}",
        ].join("\n")
      )
    );

    body.appendChild(el("h4", null, "3. REST (MCP를 못 쓰는 앱)"));
    body.appendChild(
      guideUrlRow("카리나 · 대기 조회", base + "/api/muse-chat/pending?source=karina")
    );
    body.appendChild(
      guideUrlRow("민경 · 대기 조회", base + "/api/muse-chat/pending?source=minkyung")
    );
    body.appendChild(guideUrlRow("공통 · 답변 보내기", base + "/api/muse-chat/reply"));
    body.appendChild(
      guideUrlRow("공통 · 최근 대화", base + "/api/muse-chat/replies?limit=20")
    );
    body.appendChild(
      guideCode(
        [
          'curl -H "X-API-Key: $RELAY_SHARED_KEY" \\',
          '  "' + base + '/api/muse-chat/pending?source=minkyung"',
          "",
          'curl -X POST -H "X-API-Key: $RELAY_SHARED_KEY" \\',
          '  -H "Content-Type: application/json" \\',
          "  -d '{\"id\":\"<item id>\",\"reply\":\"<답변>\",\"source\":\"minkyung\"}' \\",
          '  "' + base + '/api/muse-chat/reply"',
        ].join("\n")
      )
    );

    body.appendChild(el("h4", null, "4. 붙이는 순서"));
    const steps = el("ul", null);
    [
      "Vooy(카리나)의 연동(Webhook·API·Custom MCP) 화면에서 카리나 MCP URL을 그대로 등록합니다.",
      "피클2(민경)에도 같은 서버의 민경 MCP URL(source=minkyung)을 등록합니다.",
      "API 키 칸에 금고의 RELAY_SHARED_KEY를 붙여 넣습니다.",
      "5분마다 get_pending_messages → submit_reply 순서로 돌게 하고, 없으면 아무것도 하지 않게 둡니다.",
      "대시보드 채팅방에서 카리나·민경을 체크하고 단톡(동시)으로 보내면 두 앱 인박스에도 한 번에 들어갑니다. 자동 회의·티타임에서는 정해진 순서대로 차례가 갑니다.",
    ].forEach(function (line) {
      steps.appendChild(el("li", null, line));
    });
    body.appendChild(steps);

    body.appendChild(
      el(
        "div",
        "guide__warn",
        "카리나·민경은 자기 인박스의 항목에만 답합니다. 단톡(동시)은 늦게 답해도 다른 사람을 막지 않지만, 자동 회의·티타임은 앱이 꺼져 있으면 그 턴에서 잠시 멈추므로 초대하기 전에 각 앱의 5분 루틴을 먼저 켜 두세요. 답이 도착하면 회의록·아르카 오피스 이름표에 바로 반영됩니다."
      )
    );

    sheet.hidden = false;
  }

  function closeGuideSheet() {
    const sheet = $("guide-sheet");
    if (sheet) sheet.hidden = true;
  }

  // ----------------------------------------------------------- mode / tabs
  // 방 안내 문구 끝에 붙는 아르카의 한 줄 — 기능 설명은 그대로 두고 분위기만 더합니다.
  const ARCA_ROOM_MOOD = " — 이 방의 이야기는 아르카 안에만 머뭅니다.";

  function applyMode() {
    const meeting = isMeetingMode();
    const lounge = isLoungeMode();
    const broadcast = isBroadcastMode();
    document.querySelectorAll("#mode-pick .seg").forEach(function (button) {
      button.classList.toggle("is-active", button.dataset.mode === state.mode);
    });
    $("turns-row").hidden = !meeting;
    $("room-target-pick").hidden = !(state.mode === "single");
    const membersRow = $("members-row");
    if (membersRow) membersRow.hidden = !(meeting || lounge || broadcast);
    document.querySelectorAll("#turn-pills .pill").forEach(function (pill) {
      pill.classList.toggle("is-active", Number(pill.dataset.turns) === state.turns);
    });
    document.querySelectorAll("#room-target-pick .seg").forEach(function (button) {
      button.classList.toggle("is-active", button.dataset.target === state.roomTarget);
    });
    const input = $("room-input");
    const hint = $("room-hint");
    if (broadcast) {
      input.placeholder = "하고 싶은 말을 편하게, 연달아 보내도 됩니다";
      hint.textContent =
        "단톡(동시) — " +
        rosterLabel() +
        "에게 한 번에 가고, 각자 확인하는 대로 답합니다. 답을 기다리지 말고 계속 보내도 됩니다." +
        guestNote() +
        ARCA_ROOM_MOOD;
    } else if (meeting) {
      input.placeholder = state.turns + "턴 회의 주제를 입력하세요";
      hint.textContent =
        state.turns +
        "턴 회의 — " +
        rosterLabel() +
        " 순서로 발언하고 " +
        state.turns +
        "번째 턴에서 끝납니다." +
        guestNote() +
        ARCA_ROOM_MOOD;
    } else if (lounge) {
      input.placeholder = "편하게 말을 거세요";
      hint.textContent =
        "☕ 티타임 — " +
        withJosa(rosterLabel(), "이", "가") +
        " 한 번씩 답하고 끝납니다(" +
        state.members.length +
        "턴)." +
        guestNote() +
        ARCA_ROOM_MOOD;
    } else {
      const target = targetMember();
      const guest =
        target.key === "karina" || target.key === "minkyung"
          ? " " + withJosa(target.name, "은", "는") + " 자기 앱(" + target.app + ")이 확인할 때 답합니다."
          : "";
      input.placeholder = targetLabel(state.roomTarget) + "에게 한 번 묻습니다";
      hint.textContent =
        "1인 지정 — " +
        targetLabel(state.roomTarget) +
        "에게만 가고, 그 한 사람이 답하면 그대로 남습니다." +
        guest +
        ARCA_ROOM_MOOD;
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
    $("tab-usage").hidden = tab !== "usage";
    $("tab-contests").hidden = tab !== "contests";
    clearTimeout(state.orderTimer);
    clearTimeout(state.roomTimer);
    clearTimeout(state.officeTimer);
    clearTimeout(state.usageTimer);
    if (tab === "order") {
      renderOrders();
      pollOrders();
      ackVisibleOrders();
    } else if (tab === "room") {
      syncRoom({ force: true });
      scrollToBottom();
    } else if (tab === "office") {
      refreshOffice();
      syncOffice();
      renderOfficeBanner();
      $("tab-office").scrollTop = 0;
    } else if (tab === "usage") {
      renderUsage();
      syncUsage();
      $("tab-usage").scrollTop = 0;
    } else {
      renderContests();
      refreshContests();
      $("tab-contests").scrollTop = 0;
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
        state.roomTarget = parseTarget(button.dataset.target);
        sessionStorage.setItem(K.roomTarget, state.roomTarget);
        applyMode();
      });
    });

    document.querySelectorAll("#member-pick .member").forEach(function (button) {
      button.addEventListener("click", function () {
        toggleMember(button.dataset.member);
      });
    });

    $("guide-open").addEventListener("click", openGuideSheet);
    document.querySelectorAll("[data-guide-close]").forEach(function (button) {
      button.addEventListener("click", closeGuideSheet);
    });
    $("guide-body").addEventListener("click", function (event) {
      const copy = event.target.closest("[data-copy]");
      if (copy) copyText(copy.dataset.copy);
    });

    $("order-form").addEventListener("submit", submitOrder);
    $("room-form").addEventListener("submit", submitRoom);

    // 첨부 칩: 누르면 미리보기, 안쪽 '저장'은 원본 내려받기.
    $("chat").addEventListener("click", function (event) {
      const save = event.target.closest("[data-attach-save]");
      if (save) {
        event.preventDefault();
        event.stopPropagation();
        downloadAttachment(save.dataset.attachSave, save.dataset.attachName || "");
        return;
      }
      const chip = event.target.closest("[data-attach-id]");
      if (chip) {
        event.preventDefault();
        openAttachment(chip.dataset.attachId);
      }
    });
    document.addEventListener("click", function (event) {
      if (event.target.closest("[data-file-close]")) {
        closeFileSheet();
        return;
      }
      const save = event.target.closest("[data-file-download]");
      if (save) downloadAttachment(save.dataset.fileDownload, save.dataset.fileDownloadName || "");
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeFileSheet();
    });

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
      toast("아르카 오피스 상태를 다시 불러왔습니다.");
    });

    // 사용량: 새로고침 + 카드의 잔여 크레딧 입력(이 브라우저에만 저장)
    $("usage-refresh").addEventListener("click", function () {
      syncUsage();
      toast("사용량을 다시 셉니다.");
    });
    $("usage-cards").addEventListener("input", function (event) {
      const input = event.target.closest("[data-credit]");
      if (!input) return;
      const key = input.dataset.credit;
      const raw = String(input.value || "").trim();
      try {
        if (!raw) localStorage.removeItem(CREDIT_KEY + key);
        else localStorage.setItem(CREDIT_KEY + key, raw.slice(0, 3));
      } catch (error) {
        /* 저장 공간이 없어도 화면은 그대로입니다. */
      }
    });

    // 공모전: 필터·정렬·새로고침
    $("contest-refresh").addEventListener("click", function () {
      refreshContests(true).then(function () {
        toast("공모전 자료를 다시 불러왔습니다.");
      });
    });
    [
      ["contest-status", "status"],
      ["contest-mode", "mode"],
      ["contest-sort", "sort"],
    ].forEach(function (pair) {
      const group = $(pair[0]);
      if (!group) return;
      group.addEventListener("click", function (event) {
        const button = event.target.closest(".seg");
        if (!button) return;
        contestView[pair[1]] = button.dataset[pair[1]];
        group.querySelectorAll(".seg").forEach(function (node) {
          node.classList.toggle("is-active", node === button);
        });
        $("tab-contests").scrollTop = 0;
        renderContests();
      });
    });

    const banner = $("office-banner");
    if (banner) {
      banner.addEventListener("click", function () {
        switchTab("contests");
      });
    }

    document.querySelectorAll("[data-sheet-close]").forEach(function (button) {
      button.addEventListener("click", closeIntelSheet);
    });
    $("intel-body").addEventListener("click", function (event) {
      if (event.target.closest("[data-sheet-ask]")) askIntel();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        closeIntelSheet();
        closeGuideSheet();
      }
    });

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        if (state.tab === "room") syncRoom({ force: true });
        else if (state.tab === "office") syncOffice();
        else if (state.tab === "usage") syncUsage();
        else if (state.tab === "contests") renderContests();
        else pollOrders();
      }
    });
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    wire();
    applyMode();
    applyMembers();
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
