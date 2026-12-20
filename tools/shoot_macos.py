"""천마각 macOS Finder UI 스크린샷 + 동작 점검.

- 데스크톱 1280x800, 모바일 390x844 에서 지시/채팅방/천마각 + 모바일 드로어를 찍습니다.
- 사이드바 탭 전환, ‹ › 이동 기록, 툴바 제목, 모바일 드로어 열기/닫기를 함께 확인합니다.
- preview.html 전용 배지는 화면 확인용이라 캡처할 때만 숨깁니다.
"""

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8765"
OUT = "/workspace/work"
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
        page.on("console", lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))

        page.goto(BASE + "/preview.html?idle=1", wait_until="networkidle")
        page.add_style_tag(content=HIDE_BADGE)
        page.wait_for_timeout(1000)

        check(page.inner_text("#view-title").strip() == "지시", "첫 화면 제목 '지시'")
        page.screenshot(path=f"{OUT}/cheonmagak_macos_{name}.png")

        def open_drawer():
            if name == "mobile":
                page.click("#sidebar-toggle")
                page.wait_for_timeout(450)

        def close_drawer():
            if name == "mobile":
                page.click("#sidebar-scrim", force=True)
                page.wait_for_timeout(350)

        # 채팅방
        open_drawer()
        page.click('.tab[data-tab="room"]')
        page.wait_for_timeout(800)
        check(page.inner_text("#view-title").strip() == "채팅방", "채팅방 제목 바뀜")
        check(page.is_visible("#chat"), "채팅 말풍선 영역 보임")
        check(page.is_visible("#room-form textarea"), "채팅 입력창 보임")
        page.add_style_tag(content=HIDE_BADGE)
        page.screenshot(path=f"{OUT}/cheonmagak_macos_{name}_room.png")

        # 천마각
        open_drawer()
        page.click('.tab[data-tab="office"]')
        page.wait_for_timeout(2400)
        check(page.inner_text("#view-title").strip() == "천마각", "천마각 제목 바뀜")
        check(page.is_visible("#stage"), "무대 그림 보임")
        check(page.is_visible(".zcard--tea"), "구역 카드 보임")
        page.add_style_tag(content=HIDE_BADGE)
        page.screenshot(path=f"{OUT}/cheonmagak_macos_{name}_office.png")

        # ‹ 기록 되돌아가기
        page.click("#nav-back")
        page.wait_for_timeout(700)
        check(page.inner_text("#view-title").strip() == "채팅방", "‹ 로 채팅방 복귀")
        page.click("#nav-back")
        page.wait_for_timeout(700)
        check(page.inner_text("#view-title").strip() == "지시", "‹ 로 지시 복귀")
        check(page.is_disabled("#nav-back"), "더 못 가면 ‹ 비활성")
        page.click("#nav-fwd")
        page.wait_for_timeout(700)
        check(page.inner_text("#view-title").strip() == "채팅방", "› 로 채팅방 전진")

        # 모바일 드로어
        if name == "mobile":
            page.click("#sidebar-toggle")
            page.wait_for_timeout(500)
            check(page.is_visible("#sidebar"), "드로어 열림")
            page.add_style_tag(content=HIDE_BADGE)
            page.screenshot(path=f"{OUT}/cheonmagak_macos_{name}_drawer.png")
            page.click('.tab[data-tab="order"]')
            page.wait_for_timeout(500)
            box = page.evaluate("() => document.querySelector('#sidebar').getBoundingClientRect().right")
            check(box <= 1, "탭을 고르면 드로어가 접힘")

        # 가로 스크롤 없음
        overflow = page.evaluate("() => document.body.scrollWidth - document.body.clientWidth")
        check(overflow <= 0, f"가로 넘침 없음 (scrollWidth-clientWidth={overflow})")

        # 비서 초대 시트 (모바일/데스크톱 공통)
        page.click("#guide-open")
        page.wait_for_timeout(400)
        check(page.is_visible("#guide-sheet .sheet__panel"), "비서 초대 시트 열림")
        page.click("#guide-sheet .sheet__head [data-guide-close]")
        page.wait_for_timeout(300)

        if errors:
            problems.extend(errors)
            print("  ERRORS:", errors)
        page.close()
    browser.close()

print("\nRESULT:", "all good" if not problems else problems)
