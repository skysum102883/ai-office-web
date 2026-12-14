"""폰트·초대 UI 스크린샷과 콘솔 오류 점검 (로컬 http 서버 + headless chromium).

사용법:
    python3 tools/shoot_redesign.py            # 데스크톱 1280px
    python3 tools/shoot_redesign.py 430        # 모바일 폭
"""

import sys

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8765"
OUT = "/workspace/work"
width = int(sys.argv[1]) if len(sys.argv) > 1 else 1280
suffix = "" if width == 1280 else "-" + str(width)

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
    page = browser.new_page(viewport={"width": width, "height": 940}, device_scale_factor=2)
    errors = []
    page.on(
        "console",
        lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None,
    )
    page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))

    page.goto(BASE + "/preview.html?idle=1", wait_until="networkidle")
    page.wait_for_timeout(900)

    # 1) 채팅방: 새 발화자(설윤) 말풍선 배지
    page.click('[data-tab="room"]')
    page.wait_for_timeout(900)
    page.screenshot(path=f"{OUT}/font_chat{suffix}.png", full_page=False)

    # 2) 초대 체크와 안내 문구 (자동 회의 모드)
    page.click('#mode-pick .seg[data-mode="meeting"]')
    page.wait_for_timeout(300)
    page.click('#member-pick .member[data-member="sullyoon"]')
    page.click('#member-pick .member[data-member="karina"]')
    page.wait_for_timeout(400)
    page.screenshot(path=f"{OUT}/font_members{suffix}.png")
    print(
        "members:",
        page.eval_on_selector_all(
            "#member-pick .member",
            "els => els.map(e => e.dataset.member + ':' + (e.classList.contains('is-active') ? 'on' : 'off'))",
        ),
    )
    print("hint:", page.text_content("#room-hint"))

    # 3) 비서 초대 시트
    page.click("#guide-open")
    page.wait_for_timeout(500)
    page.screenshot(path=f"{OUT}/font_guide{suffix}.png")
    print("guide rows:", page.eval_on_selector_all(".guide__url", "els => els.length"))

    page.keyboard.press("Escape")
    page.wait_for_timeout(200)

    # 4) 천마각: 이름표 상태(차례/시각)
    page.click('[data-tab="office"]')
    page.wait_for_timeout(2600)
    page.query_selector(".office-stage").screenshot(path=f"{OUT}/font_office{suffix}.png")
    print(
        "actors:",
        page.eval_on_selector_all(
            ".actor__tag", "els => els.map(e => e.textContent.trim())"
        ),
    )

    # 5) 폰트 확인
    print("font:", page.evaluate("getComputedStyle(document.body).fontFamily"))
    print("pretendard loaded:", page.evaluate("document.fonts.check('16px Pretendard Variable')"))
    print("errors:", errors[:10])
    browser.close()
