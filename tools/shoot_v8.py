"""천마각 4인 체제(원영·서연·카리나·민경) 검수 — 민경(피클2) 합류 반영 확인.

- preview.html(file://, 가짜 데이터)과 배포된 라이브 페이지(index.html)를
  데스크톱 1280×800 / 모바일 390×844 로 열어
    1) 화면 어디에도 제명된 설윤·sullyoon·Cue! 흔적이 없는지(사이드바·채팅방·천마각·사용량·연동 안내)
    2) 초대/1인 지정/사용량이 원영·서연·카리나·민경 4인인지
    3) 천마각 무대에 천마 + 네 제자(5명)가 평상시·회의·티타임 모두 겹치지 않고 서는지
       (회의·티타임 좌표는 app.js의 STAGE_MEMBERS를 읽어 같은 크기로 계산합니다)
    4) 옛 기록(source=sullyoon, 4인 participants)이 섞여 와도 화면이 깨지지 않고
       그 기록만 조용히 빠지는지
    5) 공모전 탭 문구가 '4인 단독 가능'이고 옛 문구가 없는지
    6) 연동 안내에 민경(피클2 · source=minkyung)이 실리는지
    7) 가로 넘침·콘솔 오류가 없는지
  를 확인하고, 라이브 페이지의 천마각 스크린샷을 남깁니다.

  export LD_LIBRARY_PATH=/workspace/work/_libs/usr/lib/x86_64-linux-gnu:/workspace/work/_libs/lib/x86_64-linux-gnu
  python3 work/ai-office-web/tools/shoot_v8.py
"""

from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

import probe_stage4

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent
PREVIEW = (ROOT / "preview.html").as_uri() + "?idle=1"  # 진행 중 회의를 빼고 평상시 무대 배치를 봅니다
LIVE = "https://skysum102883.github.io/ai-office-web/"
RELAY_GLOB = "**/ai-office-relay-dena.onrender.com/**"
HIDE_BADGE = ".preview-badge{display:none !important}"
FORBIDDEN = ("설윤", "sullyoon", "cue!", "스승님", "3인 단독 가능")

MEMBERS = ["원영", "서연", "카리나", "민경"]
ACTORS = ["master", "seoyeon", "wonyoung", "karina", "minkyung"]

VIEWPORTS = [
    ("desktop", {"width": 1280, "height": 800}, 2),
    ("mobile", {"width": 390, "height": 844}, 3),
]

problems: list[str] = []


def check(cond, msg):
    print(("  ok  " if cond else "  FAIL") + " " + msg)
    if not cond:
        problems.append(msg)


def now_iso(minutes_ago: float = 0) -> str:
    moment = datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def mock_feed() -> list[dict]:
    """4인 체제 피드 + 제명된 멤버의 옛 기록을 일부러 섞어 둡니다."""
    user = "내일 새벽 출근 브리핑, 짧게 준비해 줘"
    members = ["wonyoung", "seoyeon", "karina", "minkyung"]
    items: list[dict] = []

    def broadcast(group: str, seq: int, source: str, speaker: str, status: str,
                  reply: str | None, participants: list[str]) -> dict:
        return {
            "id": f"{group}-{seq}",
            "message": f"[단톡 · 동시 발송] 교주님의 말씀\n\n> {user}",
            "source": source,
            "speaker": speaker,
            "status": status,
            "reply": reply,
            "created_at": now_iso(12),
            "replied_at": now_iso(11) if reply else None,
            "acked": True if reply else False,
            "meeting_id": None,
            "topic": None,
            "turn_index": 1,
            "max_turns": 1,
            "turns_left": 0,
            "kind": "broadcast",
            "participants": participants,
            "user_message": user,
            "group_id": group,
            "seq": seq,
            "urgent": False,
        }

    items.append(broadcast("mock-bc1", 1, "agent-room", "원영", "done",
                           "기온 1도, 바람이 차갑습니다. 첫 줄은 '목도리'로 시작하겠습니다.", members))
    items.append(broadcast("mock-bc1", 2, "pickle", "서연", "done",
                           "세 줄이면 충분합니다. 정산 안내와 분리해 두겠습니다.", members))
    items.append(broadcast("mock-bc1", 3, "karina", "카리나", "pending", None, members))
    items.append(broadcast("mock-bc1", 4, "minkyung", "민경", "pending", None, members))

    # 2026-12-16 이전 4인 체제 때 저장된 단톡 — 설윤 몫은 화면에서 빠지고 셋만 남아야 합니다.
    old_members = ["wonyoung", "sullyoon", "karina", "seoyeon"]
    items.append(broadcast("legacy-bc1", 1, "agent-room", "원영", "done",
                           "옛 기록도 그대로 읽힙니다.", old_members))
    items.append(broadcast("legacy-bc1", 2, "sullyoon", "설윤", "done",
                           "제명된 멤버의 옛 답변", old_members))
    items.append(broadcast("legacy-bc1", 3, "karina", "카리나", "done",
                           "카리나의 옛 답변", old_members))
    items.append(broadcast("legacy-bc1", 4, "pickle", "서연", "done",
                           "서연의 옛 답변", old_members))

    # 단발 질문 옛 기록(source=sullyoon)도 화면에 나오면 안 됩니다.
    items.append({
        "id": "legacy-sullyoon-1",
        "message": "옛 질문",
        "source": "sullyoon",
        "speaker": "설윤",
        "status": "done",
        "reply": "옛 답변",
        "created_at": now_iso(40),
        "replied_at": now_iso(39),
        "acked": True,
        "meeting_id": None,
        "topic": None,
        "turn_index": 1,
        "max_turns": 1,
        "turns_left": 0,
        "kind": "question",
        "participants": [],
        "user_message": "옛 질문",
    })
    return items


def install_mock_relay(page):
    feed = mock_feed()

    def handle(route):
        url = route.request.url
        if "/api/agent-chat/feed" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=_json({"items": feed, "count": len(feed)}),
            )
            return
        if "/api/muse-chat/ack" in url:
            route.fulfill(status=200, content_type="application/json", body=_json({"items": []}))
            return
        route.fulfill(status=200, content_type="application/json", body=_json({"items": [], "ok": True}))

    page.route(RELAY_GLOB, handle)


def _json(value) -> str:
    import json

    return json.dumps(value, ensure_ascii=False)


def body_text(page) -> str:
    return (page.inner_text("body") or "").lower()


def assert_no_retired(page, where: str):
    text = body_text(page)
    hits = [word for word in FORBIDDEN if word in text]
    check(not hits, f"{where}: 화면 글에 설윤·옛 문구 없음 ({hits})")
    nodes = page.evaluate(
        """() => ({
            members: document.querySelectorAll('[data-member="sullyoon"], [data-target="sullyoon"]').length,
            imgs: Array.from(document.querySelectorAll('img')).filter(img => /sullyoon/i.test(img.src)).length,
            options: Array.from(document.querySelectorAll('#member-pick .member')).map(el => el.innerText.trim())
        })"""
    )
    check(nodes["members"] == 0, f"{where}: sullyoon 버튼/무대 요소 0개")
    check(nodes["imgs"] == 0, f"{where}: sullyoon 이미지 0개")


def gathering_overlaps(page, stage_size, sizes, where: str):
    """회의·티타임에 모일 때의 자리를 app.js 좌표로 계산해 겹침을 확인합니다."""
    members = probe_stage4.stage_members()
    for mode in ("meeting", "tea"):
        rects = {
            key: probe_stage4.rect(members[key][mode], sizes[key], stage_size)
            for key in sizes
            if key in members
        }
        rows = [row for row in probe_stage4.overlaps(rects) if row[2] > 0.12]
        check(not rows, f"{where}: {mode} 자리에서 배우끼리 겹치지 않음 {rows}")


def run(page, name: str, viewport: dict, base: str, live: bool, shot_path: str | None):
    print(f"== {name} {viewport} {'LIVE' if live else 'preview'}")
    errors: list[str] = []
    page.on(
        "console",
        lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None,
    )
    page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))

    if live:
        install_mock_relay(page)
        page.add_init_script(
            "localStorage.setItem('aio_web_token', 'preview-session');"
            "localStorage.setItem('aio_web_email', 'preview@example.com');"
        )

    page.emulate_media(reduced_motion="reduce")
    page.goto(base, wait_until="networkidle")
    page.wait_for_timeout(900)
    if not live:
        page.add_style_tag(content=HIDE_BADGE)

    # ---- 지시 탭 / 껍데기
    check(page.inner_text("#view-title").strip() == "지시", "첫 화면은 지시")
    side = page.inner_text(".sidebar__foot")
    print("   sidebar:", side.replace("\n", " / "))
    check("비서 4인" in side and "원영 · 서연 · 카리나 · 민경" in side, "사이드바 4인 문구")
    assert_no_retired(page, "지시")

    def open_tab(tab: str):
        if name.startswith("mobile"):
            page.click("#sidebar-toggle")
            page.wait_for_timeout(380)
        page.click(f'.tab[data-tab="{tab}"]')
        page.wait_for_timeout(1000)

    # ---- 채팅방
    open_tab("room")
    check(page.inner_text("#view-title").strip() == "채팅방", "채팅방 제목")
    mode_now = page.eval_on_selector("#mode-pick .seg.is-active", "el => el.innerText.trim()")
    check(mode_now == "단톡(동시)", f"기본 모드 {mode_now}")
    status_line = page.inner_text("#room-status")
    print("   room status:", status_line)
    check(
        bool(status_line.strip())
        and "설윤" not in status_line
        and "sullyoon" not in status_line.lower(),
        f"채팅방 상태줄에 설윤 없음: {status_line}",
    )
    members = page.eval_on_selector_all(
        "#member-pick .member", "els => els.map(e => e.innerText.trim())"
    )
    active = page.eval_on_selector_all(
        "#member-pick .member.is-active", "els => els.map(e => e.innerText.trim())"
    )
    print("   members:", members, "| active:", active)
    check(members == MEMBERS, f"초대 멤버 4인 {members}")
    check(active == MEMBERS, f"기본 초대가 4인 전부 {active}")
    targets = page.eval_on_selector_all(
        "#room-target-pick .seg", "els => els.map(e => e.innerText.trim())"
    )
    check(targets == MEMBERS, f"1인 지정 대상 4인 {targets}")
    # 단톡 묶음: 대기 칩까지 포함해 네 자리(옛 4인 기록은 설윤을 빼고 세 자리)
    threads = page.eval_on_selector_all(
        ".thread--broadcast",
        """els => els.map(el => ({
            me: el.querySelectorAll(':scope > .msg--me').length,
            replies: el.querySelectorAll('.thread__replies > .msg').length,
            waits: el.querySelectorAll('.thread__replies > .thread__wait').length,
            rejects: el.querySelectorAll(':scope > .msg--me').length
        }))""",
    )
    print("   threads:", threads)
    check(bool(threads), "단톡 묶음이 보임")
    check(all(t["me"] == 1 for t in threads), "묶음마다 원문 말풍선 1개")
    if live:
        seats = sorted(t["replies"] + t["waits"] for t in threads)
        check(seats == [3, 4], f"옛 4인 묶음은 3자리, 새 4인 묶음은 4자리 {seats}")
    assert_no_retired(page, "채팅방")

    # 1인 지정 모드에서도 4인
    page.click('#mode-pick .seg[data-mode="single"]')
    page.wait_for_timeout(250)
    check(
        page.eval_on_selector_all("#room-target-pick .seg", "els => els.length") == 4,
        "1인 지정 모드 대상 4개",
    )
    page.click('#mode-pick .seg[data-mode="broadcast"]')
    page.wait_for_timeout(200)

    # ---- 천마각
    open_tab("office")
    check(page.inner_text("#view-title").strip() == "천마각", "천마각 제목")
    page.wait_for_timeout(1000)
    if live:
        assert_no_retired(page, "천마각")
    measure = page.evaluate(
        """() => {
            const stage = document.getElementById('stage').getBoundingClientRect();
            return {
                stage: {w: stage.width, h: stage.height},
                actors: Array.from(document.querySelectorAll('#stage-actors .actor')).map(el => {
                    const r = el.getBoundingClientRect();
                    return {
                        key: el.dataset.member,
                        x: Math.round(((r.left + r.width / 2 - stage.left) / stage.width) * 1000) / 10,
                        y: Math.round(((r.bottom - stage.top) / stage.height) * 1000) / 10,
                        w: r.width, h: r.height,
                        left: r.left, right: r.right, top: r.top, bottom: r.bottom
                    };
                })
            };
        }"""
    )
    actors = measure["actors"]
    keys = [a["key"] for a in actors]
    print("   actors:", [(a["key"], a["x"], a["y"]) for a in actors])
    check(keys == ACTORS, f"무대 배우 5명 {keys}")
    check(all(a["w"] > 0 and a["h"] > 0 for a in actors), "배우 모두 화면에 보임")

    overlaps = []
    for i in range(len(actors)):
        for j in range(i + 1, len(actors)):
            a, b = actors[i], actors[j]
            ow = max(0, min(a["right"], b["right"]) - max(a["left"], b["left"]))
            oh = max(0, min(a["bottom"], b["bottom"]) - max(a["top"], b["top"]))
            ratio = (ow * oh) / max(1, min(a["w"] * a["h"], b["w"] * b["h"]))
            if ratio > 0.12:
                overlaps.append((a["key"], b["key"], round(ratio, 2)))
    check(not overlaps, f"평상시 배우끼리 겹치지 않음 {overlaps}")
    by_key = {a["key"]: a for a in actors}
    sizes = {a["key"]: (a["w"], a["h"]) for a in actors}
    gathering_overlaps(page, measure["stage"], sizes, name)
    check(by_key["wonyoung"]["x"] < 42 and by_key["seoyeon"]["x"] > 66, "좌(원영)·우(서연) 배치")
    check(by_key["master"]["x"] > 45 and by_key["master"]["y"] < 45, "천마는 천마전 위쪽 중앙")
    check(55 < by_key["karina"]["x"] < 80 and by_key["karina"]["y"] > 60, "카리나가 매화 다실 쪽에 균형 있게 자리")
    # 민경은 서연 곁(오른쪽)·정보각 자리에서 서연과 겹치지 않습니다.
    check(
        by_key["minkyung"]["x"] > by_key["seoyeon"]["x"] and by_key["minkyung"]["x"] < 95,
        f"민경은 서연 오른쪽 정보각 곁 {by_key['minkyung']['x']}",
    )
    check(
        by_key["minkyung"]["y"] < by_key["seoyeon"]["y"],
        f"민경은 서연보다 한 걸음 뒤(정보각 안쪽) {by_key['minkyung']['y']}",
    )
    note = page.inner_text("#office-note")
    print("   office note:", note)
    if live:
        check("설윤" not in note, "천마각 오늘 답변 줄에 설윤 없음")
    zone_cards = page.eval_on_selector_all(".zcard", "els => els.length")
    check(zone_cards == 4, "구역 카드 4개 유지")
    if shot_path:
        page.screenshot(path=shot_path)
        print("   saved", shot_path)

    # ---- 사용량
    open_tab("usage")
    check(page.inner_text("#view-title").strip() == "사용량", "사용량 제목")
    cards = page.eval_on_selector_all(".ucard__name", "els => els.map(e => e.innerText.trim())")
    bars = page.eval_on_selector_all(".ubar__name", "els => els.map(e => e.innerText.trim())")
    sum_text = page.inner_text(".usage-sum")
    print("   usage cards:", cards, "| bars:", bars)
    check(cards == MEMBERS, f"사용량 카드 4장 {cards}")
    check(bars == MEMBERS, f"응답 수 비교 4줄 {bars}")
    check("4인 평균 응답" in sum_text, "요약에 '4인 평균 응답'")
    check("비서 4인" in page.inner_text("#tab-usage .section-title"), "사용량 제목 비서 4인")
    # 카드 배치: 데스크톱은 네 장이 한 줄(4열), 모바일은 한 줄에 한 장
    layout = page.evaluate(
        """() => {
            const cards = Array.from(document.querySelectorAll('#usage-cards .ucard'));
            return {
                count: cards.length,
                rows: [...new Set(cards.map(c => Math.round(c.getBoundingClientRect().top)))].length,
                widths: cards.map(c => Math.round(c.getBoundingClientRect().width)),
                overflow: cards.map(c => Math.ceil(c.scrollWidth - c.clientWidth))
            };
        }"""
    )
    print("   usage layout:", layout)
    if name.startswith("desktop"):
        check(layout["rows"] == 1, f"데스크톱 사용량 카드 4열 한 줄 {layout['rows']}줄")
    else:
        check(layout["rows"] == 4, f"모바일 사용량 카드 한 줄에 하나 {layout['rows']}줄")
    check(all(v <= 0 for v in layout["overflow"]), f"카드 안쪽 가로 넘침 없음 {layout['overflow']}")
    assert_no_retired(page, "사용량")

    # ---- 공모전 탭: 4인 체제·교주님 호칭 문구
    open_tab("contests")
    page.wait_for_timeout(900)
    mode_buttons = page.eval_on_selector_all(
        "#contest-mode .seg", "els => els.map(e => e.innerText.trim())"
    )
    print("   contest modes:", mode_buttons)
    check(
        mode_buttons == ["참여 전체", "4인 단독 가능", "교주님 필요"],
        f"공모전 필터 문구 {mode_buttons}",
    )
    contest_text = page.inner_text("#tab-contests")
    check(
        "스승님" not in contest_text and "3인 단독 가능" not in contest_text,
        "공모전 탭에 옛 호칭·3인 문구 없음",
    )
    badges = page.eval_on_selector_all(
        ".ccard .badge--self, .ccard .badge--master",
        "els => els.slice(0, 12).map(e => e.innerText.trim())",
    )
    print("   contest badges:", badges[:4])
    check(
        bool(badges) and all(b in ("4인 단독 가능", "교주님 필요") for b in badges),
        f"공모전 카드 배지 새 문구 {badges[:3]}",
    )
    assert_no_retired(page, "공모전")
    open_tab("office")
    page.wait_for_timeout(400)

    # ---- 비서 초대(연동 안내)
    page.click("#guide-open")
    page.wait_for_timeout(400)
    check(page.is_visible("#guide-sheet .sheet__panel"), "연동 안내 시트 열림")
    guide_cards = page.eval_on_selector_all(".guide__card b", "els => els.map(e => e.innerText.trim())")
    print("   guide cards:", guide_cards)
    check(guide_cards == ["카리나 · Vooy", "민경 · 피클2"], f"연동 안내 카드 {guide_cards}")
    guide_text = page.inner_text("#guide-body")
    check(
        "source=karina" in guide_text and "source=minkyung" in guide_text,
        "연동 URL에 source=karina·source=minkyung",
    )
    check("source=sullyoon" not in guide_text, "연동 URL에 source=sullyoon 없음")
    assert_no_retired(page, "연동 안내")
    page.click("#guide-sheet .sheet__head [data-guide-close]")
    page.wait_for_timeout(250)

    # ---- 가로 넘침 · 콘솔 오류
    overflow = page.evaluate("() => document.body.scrollWidth - document.body.clientWidth")
    check(overflow <= 0, f"가로 넘침 없음 ({overflow}px)")
    check(not errors, f"콘솔 오류 없음 {errors[:3]}")
    page.close()


def main() -> int:
    # `preview` 또는 `live`를 주면 그쪽만 돌립니다(배포 전 빠른 점검용).
    only = sys.argv[1].strip().lower() if len(sys.argv) > 1 else ""
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        for name, viewport, scale in VIEWPORTS:
            # 1) 미리보기(가짜 데이터) — 기능·문구 점검
            if only in ("", "preview"):
                page = browser.new_page(viewport=viewport, device_scale_factor=scale)
                run(page, name, viewport, PREVIEW, False, str(OUT / f"cheonmagak_v8_{name}_preview.png"))
            # 2) 실제 배포 페이지 — 같은 점검 + 필수 스크린샷
            if only in ("", "live"):
                page = browser.new_page(viewport=viewport, device_scale_factor=scale)
                shot = str(OUT / f"cheonmagak_v8_{name}_4members.png")
                run(page, name, viewport, LIVE, True, shot)
        browser.close()
    print("\nRESULT:", "all good" if not problems else problems)
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
