/*
 * macOS Finder 스타일 껍데기(shell)만 맡는 파일입니다.
 * 화면 전환·데이터는 app.js 그대로이고, 여기서는
 *   1) 왼쪽 사이드바 드로어(좁은 화면)
 *   2) 툴바 제목·‹ › 이동 기록
 *   3) 사이드바의 '스태프 초대' 바로가기
 * 만 다룹니다. app.js보다 뒤에 불러옵니다.
 */
(function () {
  "use strict";

  const finder = document.getElementById("finder");
  if (!finder) return;

  const TITLES = {
    order: "지시",
    room: "채팅방",
    office: "아르카 오피스",
    usage: "사용량",
    contests: "공모전",
  };
  const TAB_ORDER = ["order", "room", "office", "usage", "contests"];

  const titleEl = document.getElementById("view-title");
  const sidebar = document.getElementById("sidebar");
  const toggle = document.getElementById("sidebar-toggle");
  const scrim = document.getElementById("sidebar-scrim");
  const backBtn = document.getElementById("nav-back");
  const fwdBtn = document.getElementById("nav-fwd");
  const guideShortcut = document.getElementById("sidebar-guide");

  /* ---------------------------------------------------------- 1) 드로어 */
  const narrow = window.matchMedia("(max-width: 768px)");

  function navOpen() {
    return finder.classList.contains("is-nav-open");
  }

  function openNav() {
    if (!narrow.matches) return;
    finder.classList.add("is-nav-open");
    if (scrim) scrim.hidden = false;
    if (toggle) toggle.setAttribute("aria-expanded", "true");
  }

  function closeNav() {
    finder.classList.remove("is-nav-open");
    if (scrim) scrim.hidden = true;
    if (toggle) toggle.setAttribute("aria-expanded", "false");
  }

  if (toggle) {
    toggle.addEventListener("click", function () {
      if (navOpen()) closeNav();
      else openNav();
    });
  }
  if (scrim) scrim.addEventListener("click", closeNav);

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && navOpen()) closeNav();
  });

  // 넓은 화면으로 돌아가면 드로어 상태를 접습니다.
  const onWide = function (event) {
    if (!event.matches) closeNav();
  };
  if (typeof narrow.addEventListener === "function") narrow.addEventListener("change", onWide);
  else if (typeof narrow.addListener === "function") narrow.addListener(onWide);

  /* -------------------------------------------------- 2) 제목 · 이동 기록 */
  let trail = ["order"];
  let cursor = 0;
  let navigatingTo = "";

  function visibleTab() {
    for (let i = 0; i < TAB_ORDER.length; i += 1) {
      const panel = document.getElementById("tab-" + TAB_ORDER[i]);
      if (panel && !panel.hidden) return TAB_ORDER[i];
    }
    return "";
  }

  function paint() {
    const tab = visibleTab();
    if (titleEl && tab && TITLES[tab]) titleEl.textContent = TITLES[tab];
    if (backBtn) backBtn.disabled = cursor <= 0;
    if (fwdBtn) fwdBtn.disabled = cursor >= trail.length - 1;
    document.querySelectorAll(".sidebar__item.tab").forEach(function (button) {
      button.setAttribute("aria-current", button.dataset.tab === tab ? "page" : "false");
    });
  }

  function goTo(tab) {
    const button = document.querySelector('.sidebar__item.tab[data-tab="' + tab + '"]');
    if (!button) return;
    navigatingTo = tab;
    button.click();
  }

  // app.js의 switchTab()은 패널의 hidden만 바꿉니다. 그 변화를 보고 제목과 기록을 맞춥니다.
  TAB_ORDER.forEach(function (tab) {
    const panel = document.getElementById("tab-" + tab);
    if (!panel || typeof MutationObserver !== "function") return;
    new MutationObserver(function () {
      const current = visibleTab();
      if (!current) return;
      if (navigatingTo && current === navigatingTo) {
        navigatingTo = "";
      } else if (trail[cursor] !== current) {
        trail = trail.slice(0, cursor + 1);
        trail.push(current);
        cursor = trail.length - 1;
      }
      paint();
      closeNav();
    }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  });

  if (backBtn) {
    backBtn.addEventListener("click", function () {
      if (cursor <= 0) return;
      cursor -= 1;
      goTo(trail[cursor]);
    });
  }

  if (fwdBtn) {
    fwdBtn.addEventListener("click", function () {
      if (cursor >= trail.length - 1) return;
      cursor += 1;
      goTo(trail[cursor]);
    });
  }

  // 사이드바의 탭을 고르면 좁은 화면에서는 드로어를 접습니다.
  document.querySelectorAll(".sidebar__item.tab").forEach(function (button) {
    button.addEventListener("click", closeNav);
  });

  /* ------------------------------------------------- 3) 스태프 초대 바로가기 */
  if (guideShortcut) {
    guideShortcut.addEventListener("click", function () {
      const opener = document.getElementById("guide-open");
      if (opener) opener.click();
      closeNav();
    });
  }

  // 로그인 화면에서는 사이드바가 없으니 토글도 감춥니다.
  const screen = document.getElementById("screen-app");
  if (screen && toggle) {
    toggle.hidden = screen.hidden;
    if (typeof MutationObserver === "function") {
      new MutationObserver(function () {
        toggle.hidden = screen.hidden;
        if (screen.hidden) closeNav();
      }).observe(screen, { attributes: true, attributeFilter: ["hidden"] });
    }
  }

  paint();
})();
