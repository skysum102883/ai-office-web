"""단톡(동시 발송) 화면 검수 — 카톡처럼 연달아 보내기와 묶음 표시.

preview.html(가짜 데이터 + 가짜 릴레이)을 데스크톱 1280x800 / 모바일 390x844 로 열어
  1) 기본 모드가 '단톡(동시)'인지, 네 사람이 초대되어 있는지
  2) 답을 기다리는 동안에도 입력창·전송 버튼이 잠기지 않는지(연속 전송)
  3) 같은 원문의 네 사람 답이 한 묶음으로 붙고, 늦은 사람은 '대기 중' 칩인지
  4) 1인 지정이 그 사람에게만 가는지
  5) 가로 넘침·콘솔 오류가 없는지
를 확인하고 캡처를 남깁니다.

  export LD_LIBRARY_PATH=/workspace/work/_libs/usr/lib/x86_64-linux-gnu:/workspace/work/_libs/lib/x86_64-linux-gnu
  python3 work/ai-office-web/tools/shoot_v7.py            # file:// 미리보기
  python3 work/ai-office-web/tools/shoot_v7.py --live     # 배포본 preview.html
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

    page.goto(base, wait_until="networkidle")
    page.add_style_tag(content=HIDE_BADGE)
    page.wait_for_timeout(700)

    if name.startswith("mobile"):
        page.click("#sidebar-toggle")
        page.wait_for_timeout(420)
    page.click('.tab[data-tab="room"]')
    page.wait_for_timeout(900)
    page.add_style_tag(content=HIDE_BADGE)
    check(page.inner_text("#view-title").strip() == "채팅방", "채팅방 제목")

    # ---- 1) 기본 모드 = 단톡(동시), 초대 4인
    modes = page.eval_on_selector_all("#mode-pick .seg", "els => els.map(e => e.innerText.trim())")
    print("   modes:", modes)
    check(modes == ["단톡(동시)", "자동 회의", "티타임", "1인 지정"], f"모드 4종 {modes}")
    active = page.eval_on_selector(
        "#mode-pick .seg.is-active", "el => el.innerText.trim()"
    )
    check(active == "단톡(동시)", f"기본 모드 {active}")
    members = page.eval_on_selector_all(
        "#member-pick .member.is-active", "els => els.map(e => e.innerText.trim())"
    )
    check(members == ["원영", "서연", "설윤", "카리나"], f"기본 초대 {members}")
    check(
        page.eval_on_selector("#members-row", "el => el.hidden") is False,
        "단톡에서 초대 줄 보임",
    )
    check(
        page.eval_on_selector("#room-target-pick", "el => el.hidden") is True,
        "단톡에서는 1인 지정 대상 숨김",
    )
    overflows = clipped(page, ".composer--room .segmented, .seg, .members, .mode-row")
    for item in overflows:
        problems.append("composer clipped: " + item)
        print("  FAIL 잘린 요소:", item)

    # 기존 단톡 묶음이 한 덩어리로 보이는지 (bc2: 2명 답변 + 2명 대기)
    threads = page.eval_on_selector_all(
        ".thread--broadcast",
        """els => els.map(el => ({
            me: el.querySelectorAll(':scope > .msg--me').length,
            replies: el.querySelectorAll('.thread__replies > .msg').length,
            waits: el.querySelectorAll('.thread__replies > .thread__wait').length,
            names: Array.from(el.querySelectorAll('.thread__replies .msg__name')).map(n => n.innerText.trim()),
            waitNames: Array.from(el.querySelectorAll('.thread__replies .thread__name')).map(n => n.innerText.trim())
        }))""",
    )
    print("   threads:", threads)
    check(len(threads) >= 2, f"단톡 묶음 {len(threads)}개")
    check(all(t["me"] == 1 for t in threads), "묶음마다 원문 말풍선 1개")
    check(
        all(t["replies"] + t["waits"] == 4 for t in threads),
        "묶음마다 네 사람 자리(답변+대기)",
    )
    last = threads[-1]
    check(last["waits"] == 2 and last["waitNames"] == ["카리나", "서연"], f"대기 칩 {last['waitNames']}")
    check(
        page.eval_on_selector_all(".thread__wait .chip--wait", "els => els.every(e => e.innerText.trim() === '대기 중')"),
        "'대기 중' 칩 문구",
    )
    status = page.inner_text("#room-status")
    print("   status:", status)
    check("단톡" in status and "대기" in status, f"상태줄 {status}")
    page.screenshot(path=f"{OUT}/cheonmagak_v7_{name}_room.png")

    # ---- 2) 전송 잠금 해제: 응답을 일부러 늦추고 세 줄을 연달아 보냅니다.
    page.evaluate(
        """() => {
            const orig = window.fetch;
            window.fetch = (url, opts) => String(url).includes('/api/muse-chat/send')
                ? new Promise((resolve) => setTimeout(() => resolve(orig(url, opts)), 550))
                : orig(url, opts);
        }"""
    )
    before = page.eval_on_selector_all(".thread--broadcast", "els => els.length")
    lines = ["첫 줄: 정산 공지 제목 후보 봐 줘", "둘째 줄: 문구는 더 담백하게", "셋째 줄: 이모지는 두 개만"]
    states = []
    for line in lines:
        page.fill("#room-input", line)
        page.press("#room-input", "Enter")
        page.wait_for_timeout(90)
        states.append(
            {
                "value": page.input_value("#room-input"),
                "disabled": page.eval_on_selector("#room-form button[type=submit]", "el => el.disabled"),
            }
        )
    print("   after each Enter:", states)
    check(all(s["value"] == "" for s in states), "Enter 직후 입력창이 바로 비워짐")
    check(all(s["disabled"] is False for s in states), "전송 버튼이 잠기지 않음")
    check(
        page.eval_on_selector("#room-input", "el => el.disabled") is False,
        "입력창이 잠기지 않음",
    )
    page.wait_for_timeout(2600)
    after = page.eval_on_selector_all(".thread--broadcast", "els => els.length")
    check(after - before == 3, f"연속 3줄 모두 도착 ({before}→{after})")
    newest = page.eval_on_selector_all(
        ".thread--broadcast",
        """els => {
            const el = els[els.length - 1];
            return {
                me: el.querySelectorAll(':scope > .msg--me').length,
                replies: el.querySelectorAll('.thread__replies > .msg').length,
                waits: el.querySelectorAll('.thread__replies > .thread__wait').length,
                text: el.querySelector(':scope > .msg--me .bubble').innerText.trim().slice(0, 40)
            };
        }""",
    )
    print("   newest:", newest)
    check(newest["me"] == 1, "새 묶음에 원문 1개")
    check(newest["replies"] + newest["waits"] == 4, "새 묶음에 네 사람 자리")
    check("이모지는 두 개만" in newest["text"], "마지막으로 보낸 글이 마지막 묶음")
    page.screenshot(path=f"{OUT}/cheonmagak_v7_{name}_room_burst.png")

    # ---- 3) 1인 지정: 카리나에게만
    page.click('#mode-pick .seg[data-mode="single"]')
    page.wait_for_timeout(250)
    check(
        page.eval_on_selector("#room-target-pick", "el => el.hidden") is False,
        "1인 지정에서 대상 줄 보임",
    )
    targets = page.eval_on_selector_all(
        "#room-target-pick .seg", "els => els.map(e => e.innerText.trim())"
    )
    check(targets == ["원영", "서연", "설윤", "카리나"], f"대상 4인 {targets}")
    page.evaluate(
        """() => {
            window.__sent = [];
            const orig = window.fetch;
            window.fetch = (url, opts) => {
                if (String(url).includes('/api/muse-chat/send') && opts && opts.body) {
                    try { window.__sent.push(JSON.parse(opts.body)); } catch (e) {}
                }
                return orig(url, opts);
            };
        }"""
    )
    page.click('#room-target-pick .seg[data-target="karina"]')
    page.fill("#room-input", "카리나, 이 문구만 봐 줘")
    page.press("#room-input", "Enter")
    page.wait_for_timeout(900)
    sent = page.evaluate("() => window.__sent")
    print("   sent body:", sent)
    check(
        bool(sent) and sent[-1].get("source") == "karina" and sent[-1].get("participants") == ["karina"],
        "1인 지정 요청이 카리나에게 감",
    )
    caption = page.evaluate(
        """() => {
            const nodes = document.querySelectorAll('#chat .msg--me .msg__name');
            const node = nodes[nodes.length - 1];
            return node ? node.innerText.trim() : '';
        }"""
    )
    print("   caption:", caption)
    check(caption == "→ 카리나", f"1인 지정 말풍선 표시 {caption}")
    hint = page.inner_text("#room-hint")
    print("   hint:", hint)
    check("카리나" in hint, "힌트에 지정 대상")
    for item in clipped(page, ".composer--room .segmented, .composer--room .seg"):
        problems.append("single-mode composer clipped: " + item)
        print("  FAIL 1인 지정 잘림:", item)
    page.screenshot(path=f"{OUT}/cheonmagak_v7_{name}_single.png")

    page.click('#mode-pick .seg[data-mode="broadcast"]')
    page.wait_for_timeout(200)
    page.screenshot(path=f"{OUT}/cheonmagak_v7_{name}_composer.png")

    # ---- 3b) 예전 저장값(1회 질문·두 사람 명단)이 새 기본값을 덮지 않는지
    page.evaluate(
        """() => {
            sessionStorage.setItem('aio_web_mode', 'single');
            sessionStorage.setItem('aio_web_members', JSON.stringify(['wonyoung', 'seoyeon']));
        }"""
    )
    page.reload(wait_until="networkidle")
    page.add_style_tag(content=HIDE_BADGE)
    page.wait_for_timeout(600)
    if name.startswith("mobile"):
        page.click("#sidebar-toggle")
        page.wait_for_timeout(400)
    page.click('.tab[data-tab="room"]')
    page.wait_for_timeout(700)
    check(
        page.eval_on_selector("#mode-pick .seg.is-active", "el => el.innerText.trim()")
        == "단톡(동시)",
        "예전 저장값이 있어도 첫 화면은 단톡(동시)",
    )
    check(
        page.eval_on_selector_all("#member-pick .member.is-active", "els => els.length") == 4,
        "예전 명단이 있어도 기본 초대는 네 사람",
    )

    # ---- 4) 가로 넘침 · 콘솔
    overflow = page.evaluate("() => document.body.scrollWidth - document.body.clientWidth")
    check(overflow <= 0, f"가로 넘침 없음 ({overflow}px)")
    chat_overflow = page.eval_on_selector(
        "#chat", "el => el.scrollWidth - el.clientWidth"
    )
    check(chat_overflow <= 1, f"대화 영역 가로 넘침 없음 ({chat_overflow}px)")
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
