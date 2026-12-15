"""천마각 v4 캡처 — 컴팩트 타이포그래피·말풍선·모바일 무대 확인.

preview.html(가짜 데이터)을 file:// 로 열어 데스크톱 1280x800 / 모바일 390x844 에서
지시·채팅방·천마각·비서 초대 시트를 찍고, 잘림·가로 넘침·콘솔 오류를 함께 검사합니다.
"""

from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent
PREVIEW = (ROOT / "preview.html").as_uri()
HIDE_BADGE = ".preview-badge{display:none !important}"

VIEWPORTS = [
    ("desktop", {"width": 1280, "height": 800}, 2),
    ("mobile", {"width": 390, "height": 844}, 3),
]

problems = []


def check(cond, msg):
    print(("  ok  " if cond else "  FAIL") + " " + msg)
    if not cond:
        problems.append(msg)


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
    for name, viewport, dsf in VIEWPORTS:
        print(f"== {name} {viewport}")
        page = browser.new_page(viewport=viewport, device_scale_factor=dsf)
        errors = []
        page.on(
            "console",
            lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None,
        )
        page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))

        page.goto(PREVIEW + "?idle=1", wait_until="networkidle")
        page.add_style_tag(content=HIDE_BADGE)
        page.wait_for_timeout(900)

        # 1) 지시 탭
        check(page.inner_text("#view-title").strip() == "지시", "첫 화면 제목 '지시'")
        page.screenshot(path=f"{OUT}/cheonmagak_v4_{name}_order.png")

        def open_drawer():
            if name == "mobile":
                page.click("#sidebar-toggle")
                page.wait_for_timeout(420)

        # 2) 채팅방
        open_drawer()
        page.click('.tab[data-tab="room"]')
        page.wait_for_timeout(900)
        check(page.inner_text("#view-title").strip() == "채팅방", "채팅방 제목 바뀜")
        page.add_style_tag(content=HIDE_BADGE)
        page.screenshot(path=f"{OUT}/cheonmagak_v4_{name}_room.png")

        # 3) 천마각
        open_drawer()
        page.click('.tab[data-tab="office"]')
        page.wait_for_timeout(2600)
        check(page.inner_text("#view-title").strip() == "천마각", "천마각 제목 바뀜")
        stage = page.evaluate(
            "() => { const r = document.querySelector('#stage').getBoundingClientRect();"
            " return {w: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right)}; }"
        )
        print("   stage:", stage, "viewport:", viewport["width"])
        check(stage["left"] >= 0 and stage["right"] <= viewport["width"], "무대가 화면 폭 안에 들어옴")
        chips = page.evaluate(
            "() => Array.from(document.querySelectorAll('.hotspot__chip')).map(c => {"
            " const r = c.getBoundingClientRect(); return {t: c.textContent.trim().slice(0, 10),"
            " l: Math.round(r.left), r: Math.round(r.right)}; })"
        )
        print("   chips:", chips)
        check(all(c["l"] >= 0 and c["r"] <= viewport["width"] for c in chips), "구역 표찰 좌우 잘림 없음")
        hidden_actors = page.evaluate(
            "() => Array.from(document.querySelectorAll('.actor')).filter(a => {"
            " const r = a.getBoundingClientRect(); return r.left < -2 || r.right > window.innerWidth + 2; }).length"
        )
        check(hidden_actors == 0, "5인 캐릭터 모두 화면 안")
        page.add_style_tag(content=HIDE_BADGE)
        page.screenshot(path=f"{OUT}/cheonmagak_v4_{name}_office.png")

        # 4) 가로 넘침
        overflow = page.evaluate("() => document.body.scrollWidth - document.body.clientWidth")
        check(overflow <= 0, f"가로 넘침 없음 (scrollWidth-clientWidth={overflow})")

        # 5) 비서 초대 시트
        page.click("#guide-open")
        page.wait_for_timeout(450)
        check(page.is_visible("#guide-sheet .sheet__panel"), "비서 초대 시트 열림")
        page.add_style_tag(content=HIDE_BADGE)
        page.screenshot(path=f"{OUT}/cheonmagak_v4_{name}_guide.png")
        page.click("#guide-sheet .sheet__head [data-guide-close]")
        page.wait_for_timeout(300)

        if name == "mobile":
            page.click("#sidebar-toggle")
            page.wait_for_timeout(450)
            page.add_style_tag(content=HIDE_BADGE)
            page.screenshot(path=f"{OUT}/cheonmagak_v4_{name}_drawer.png")
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)

        if errors:
            problems.extend(errors)
            print("  ERRORS:", errors)
        page.close()
    browser.close()

print("\nRESULT:", "all good" if not problems else problems)
