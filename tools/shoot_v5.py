"""천마각 v5 캡처 — 「사용량」·「공모전」 탭과 천마각 결정 대기 배너 검수.

preview.html(가짜 대화 데이터 + 실제 공모전 번들)을 데스크톱 1280x800 / 모바일 390x844 로 열어
탭을 옮겨 다니며 캡처하고, 잘림·가로 넘침·버튼 정렬·콘솔 오류를 함께 검사합니다.

  python3 work/ai-office-web/tools/shoot_v5.py            # file:// 미리보기
  python3 work/ai-office-web/tools/shoot_v5.py --live     # 배포본(preview.html)까지

브라우저 라이브러리는 저장소 밖(.browserlibs)에 풀려 있어 LD_LIBRARY_PATH가 필요합니다.
"""

from __future__ import annotations

import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent
PREVIEW = (ROOT / "preview.html").as_uri()
LIVE = "https://skysum102883.github.io/ai-office-web/preview.html"
HIDE_BADGE = ".preview-badge{display:none !important}"

VIEWPORTS = [
    ("desktop", {"width": 1280, "height": 800}, 2),
    ("mobile", {"width": 390, "height": 844}, 3),
]

problems: list[str] = []


def check(cond, msg):
    print(("  ok  " if cond else "  FAIL") + " " + msg)
    if not cond:
        problems.append(msg)


def clipped(page, selector: str) -> list[str]:
    """가로로 잘린(스크롤이 생긴) 요소의 앞부분 텍스트를 돌려준다."""
    return page.evaluate(
        """(sel) => Array.from(document.querySelectorAll(sel))
            .filter(el => el.scrollWidth - el.clientWidth > 1)
            .map(el => (el.className || el.tagName) + ' :: ' + (el.textContent || '').trim().slice(0, 46))""",
        selector,
    )


def run(page, name, viewport, base, live):
    print(f"== {name} {viewport} {'LIVE' if live else 'preview'}")
    errors: list[str] = []
    page.on(
        "console",
        lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None,
    )
    page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))

    page.goto(base + "?idle=1", wait_until="networkidle")
    page.add_style_tag(content=HIDE_BADGE)
    page.wait_for_timeout(900)

    def open_drawer():
        if name.startswith("mobile"):
            page.click("#sidebar-toggle")
            page.wait_for_timeout(420)

    def go(tab):
        open_drawer()
        page.click(f'.tab[data-tab="{tab}"]')
        page.wait_for_timeout(1100)
        page.add_style_tag(content=HIDE_BADGE)

    # ---- 1) 사용량
    go("usage")
    check(page.inner_text("#view-title").strip() == "사용량", "사용량 제목")
    cards = page.eval_on_selector_all(".ucard", "els => els.length")
    bars = page.eval_on_selector_all(".ubar", "els => els.length")
    sums = page.eval_on_selector_all(".usage-sum li", "els => els.length")
    print("   cards/bars/sum:", cards, bars, sums)
    check(cards == 4, "4인 카드 4장")
    check(bars == 4, "가로 막대 4줄")
    check(sums == 4, "요약 4칸")
    for item in clipped(page, ".ucard, .ucard__cell dd, .usage-sum li, .ubar"):
        problems.append("usage clipped: " + item)
        print("  FAIL usage 잘림:", item)
    names = page.eval_on_selector_all(".ucard__name", "els => els.map(e => e.textContent.trim())")
    check(names == ["원영", "서연", "설윤", "카리나"], f"카드 순서 {names}")
    print("   state:", page.eval_on_selector_all(".ucard__state", "els => els.map(e => e.innerText)"))
    page.screenshot(path=f"{OUT}/cheonmagak_v5_{name}_usage.png")

    # 크레딧 입력이 저장되는지 (모바일에서는 카드가 화면 밖이라 먼저 끌어올린다)
    page.eval_on_selector(
        '.ucard__credit-input[data-credit="seoyeon"]',
        "el => el.scrollIntoView({block: 'center'})",
    )
    page.wait_for_timeout(250)
    page.fill('.ucard__credit-input[data-credit="seoyeon"]', "42")
    page.wait_for_timeout(120)
    stored = page.evaluate("() => localStorage.getItem('aio_web_credit_seoyeon')")
    check(stored == "42", f"크레딧 입력 저장({stored})")
    page.evaluate(
        "() => { const p = document.getElementById('tab-usage'); if (p) p.scrollTop = 0; }"
    )

    # ---- 2) 공모전
    go("contests")
    check(page.inner_text("#view-title").strip() == "공모전", "공모전 제목")
    total = page.eval_on_selector_all(".ccard", "els => els.length")
    counts = page.evaluate("() => (window.CONTESTS_DATA && window.CONTESTS_DATA.counts) || {}")
    done_expected = counts.get("submitted") or 0
    print("   cards:", total, "| sub:", page.inner_text("#contest-sub"), "| counts:", counts)
    check(total >= 20, "공모전 카드 20건 이상")
    for item in clipped(page, ".ccard, .ccard__row, .ccard__top"):
        problems.append("contests clipped: " + item)
        print("  FAIL 공모전 잘림:", item)
    page.screenshot(path=f"{OUT}/cheonmagak_v5_{name}_contests.png")

    # 필터 3종 + 정렬 3종
    page.click('#contest-status .seg[data-status="pending"]')
    page.wait_for_timeout(320)
    pending_cards = page.eval_on_selector_all(".ccard", "els => els.length")
    labels = page.eval_on_selector_all(".ccard .badge--pending", "els => els.length")
    check(pending_cards == total - done_expected and labels == pending_cards and pending_cards > 0, f"미응모·대기 필터 {pending_cards}건")
    page.screenshot(path=f"{OUT}/cheonmagak_v5_{name}_contests_pending.png")

    page.click('#contest-status .seg[data-status="done"]')
    page.wait_for_timeout(320)
    done_cards = page.eval_on_selector_all(".ccard", "els => els.length")
    check(done_cards == done_expected, f"제출 완료 필터 {done_cards}건")

    page.click('#contest-mode .seg[data-mode="self"]')
    page.wait_for_timeout(320)
    self_cards = page.eval_on_selector_all(".ccard", "els => els.length")
    check(0 < self_cards < done_cards, f"4인 단독 가능 필터 {self_cards}건")
    page.click('#contest-mode .seg[data-mode="all"]')
    page.click('#contest-status .seg[data-status="all"]')
    page.wait_for_timeout(300)

    for sort in ("prize", "odds", "deadline"):
        page.click(f'#contest-sort .seg[data-sort="{sort}"]')
        page.wait_for_timeout(320)
        count = page.eval_on_selector_all(".ccard", "els => els.length")
        check(count == total, f"정렬 {sort} 후 {count}건 유지")
    first_titles = page.eval_on_selector_all(
        ".ccard .ccard__title", "els => els.slice(0, 3).map(e => e.innerText)"
    )
    print("   앞 3건:", first_titles)

    # ---- 3) 천마각 + 결정 대기 배너
    go("office")
    page.wait_for_timeout(2200)
    check(page.inner_text("#view-title").strip() == "천마각", "천마각 제목")
    banner_hidden = page.eval_on_selector("#office-banner", "el => el.hidden")
    banner = page.inner_text("#office-banner") if not banner_hidden else "(숨김)"
    print("   banner:", banner.replace("\n", " / "))
    check(not banner_hidden, "결정 대기 배너 보임")
    check("승인 대기" in banner, "배너에 승인 대기 수")
    page.screenshot(path=f"{OUT}/cheonmagak_v5_{name}_office.png")

    # 배너 → 공모전 이동
    page.click("#office-banner")
    page.wait_for_timeout(700)
    check(page.inner_text("#view-title").strip() == "공모전", "배너 클릭 → 공모전")
    page.click('.tab[data-tab="office"]') if name == "desktop" else None

    # ---- 4) 전체 가로 넘침
    overflow = page.evaluate("() => document.body.scrollWidth - document.body.clientWidth")
    check(overflow <= 0, f"가로 넘침 없음 ({overflow}px)")

    # ---- 5) 콘솔
    check(not errors, f"콘솔 오류 없음 ({errors[:3]})")
    page.close()


def main():
    live = "--live" in sys.argv
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        for name, viewport, scale in VIEWPORTS:
            page = browser.new_page(viewport=viewport, device_scale_factor=scale)
            run(page, name, viewport, PREVIEW, False)
            if live:
                page = browser.new_page(viewport=viewport, device_scale_factor=scale)
                run(page, name + "_live", viewport, LIVE, True)
        browser.close()
    print("\nRESULT:", "all good" if not problems else problems)


if __name__ == "__main__":
    main()
