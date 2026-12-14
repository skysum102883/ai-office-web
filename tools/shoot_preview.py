"""천마각 무대 스크린샷 (로컬 http 서버 + headless chromium).

사용법:
    python3 tools/shoot_preview.py            # 데스크톱 1280px
    python3 tools/shoot_preview.py 430        # 모바일 폭
"""

import sys
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8765"
OUT = "/workspace/work"
width = int(sys.argv[1]) if len(sys.argv) > 1 else 1280
suffix = "" if width == 1280 else "-" + str(width)

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
    page = browser.new_page(viewport={"width": width, "height": 960}, device_scale_factor=2)
    errors = []
    page.on(
        "console",
        lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None,
    )
    page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))

    # 1) 평상시(?idle=1): 각자 자리에서 걷고 있는 무대
    page.goto(BASE + "/preview.html?idle=1", wait_until="networkidle")
    page.wait_for_timeout(1000)
    page.click('[data-tab="office"]')
    page.wait_for_timeout(3200)
    page.query_selector(".office-stage").screenshot(path=f"{OUT}/cheonmagak_v2_preview{suffix}.png")
    page.screenshot(path=f"{OUT}/cheonmagak_v2_page{suffix}.png")
    print("idle png ok", width)

    if width == 1280:
        # 2) 자동 회의 진행 중: 천마전으로 모이기 (카드로 이동해 겹침을 피함)
        page.click('.zcard[data-zone="hall"]')
        page.wait_for_timeout(400)
        page.fill("#room-input", "무대 점검용 회의")
        page.click("#room-form button[type=submit]")
        page.wait_for_timeout(1500)
        page.click('[data-tab="office"]')
        page.wait_for_timeout(14000)
        page.mouse.move(5, 5)
        page.query_selector(".office-stage").screenshot(path=f"{OUT}/cheonmagak_v2_meeting.png")
        print("meeting png ok")

        # 3) 티타임: 다실로 모이기 (진행 중 회의가 없는 상태에서 따로 확인)
        page.goto(BASE + "/preview.html?idle=1", wait_until="networkidle")
        page.wait_for_timeout(800)
        page.click('[data-tab="office"]')
        page.wait_for_timeout(600)
        page.click('.zcard[data-zone="tea"]')
        page.wait_for_timeout(400)
        page.fill("#room-input", "다실에서 잠깐 이야기하자")
        page.click("#room-form button[type=submit]")
        page.wait_for_timeout(1200)
        page.click('[data-tab="office"]')
        page.wait_for_timeout(15000)
        page.mouse.move(5, 5)
        page.query_selector(".office-stage").screenshot(path=f"{OUT}/cheonmagak_v2_tea.png")
        print("tea png ok")

    print("errors:", errors[:10])
    browser.close()
