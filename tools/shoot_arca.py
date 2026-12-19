"""아르카(ARCA) 전면 개편 검수 — 무협 잔재 0 · 호칭 · 직책 · 4인 · 무대 배치 · 스크린샷.

preview.html(가짜 데이터)과 배포된 라이브 페이지(index.html)를
데스크톱 1280×800 / 모바일 390×844 로 열어
  1) 화면 글 어디에도 옛 무협 문구(천마·교주·사저·사제·부교주·무협·고택·비서 서고·정보각·
     매화·다실·스승·직전제자·설윤)가 없는지
  2) 회사명 ARCA · 호칭(대표님/도련님) · 직책(유모·집사·전담비서·수석 큐레이터) · 구역 이름
     (보드룸·전략 아카이브·인텔리전스 데스크·라운지)이 화면에 실리는지
  3) 초대·1인 지정·사용량이 원영·서연·카리나·민경 4인이고 사용량 카드에 새 직책이 붙는지
  4) 무대에 대표님 + 스태프 4인(5명)이 서고 평상시·회의·티타임 배치가 겹치지 않는지
  5) 공모전 필터·배지가 '4인 단독 가능 / 대표님 필요'인지
  6) 스태프 초대(연동 안내)·인텔리전스 데스크 시트가 열리고 문구가 맞는지
  7) 가로 넘침·콘솔 오류가 없는지
를 확인하고 데스크톱·모바일 스크린샷을 남깁니다.

  export LD_LIBRARY_PATH=/workspace/work/_libs/usr/lib/x86_64-linux-gnu:/workspace/work/_libs/lib/x86_64-linux-gnu
  python3 work/ai-office-web/tools/shoot_arca.py            # preview + live
  python3 work/ai-office-web/tools/shoot_arca.py preview     # 미리보기만
  python3 work/ai-office-web/tools/shoot_arca.py live        # 라이브만
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

import probe_stage4

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent
PREVIEW = (ROOT / "preview.html").as_uri() + "?idle=1"
LIVE = "https://skysum102883.github.io/ai-office-web/"
RELAY_GLOB = "**/ai-office-relay-dena.onrender.com/**"
HIDE_BADGE = ".preview-badge{display:none !important}"

# 옛 무협 세계관 문구 — 화면 글에 하나도 남으면 안 됩니다.
FORBIDDEN = (
    "천마",
    "교주",
    "사저",
    "사제",
    "부교주",
    "무협",
    "고택",
    "비서 서고",
    "정보각",
    "매화",
    "다실",
    "스승",
    "직전제자",
    "설윤",
    "sullyoon",
    "cheonmagak",
)

MEMBERS = ["원영", "서연", "카리나", "민경"]
ACTORS = ["master", "seoyeon", "wonyoung", "karina", "minkyung"]
ROLES = {
    "wonyoung": "전담비서",
    "seoyeon": "유모",
    "karina": "수석 큐레이터",
    "minkyung": "집사",
}
ZONES = ["보드룸", "전략 아카이브", "인텔리전스 데스크", "라운지"]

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
    """아르카 4인 피드 — 단톡·티타임·회의가 새 호칭으로 오갑니다."""
    user = "내일 새벽 출근 브리핑, 짧게 준비해 줘"
    members = ["wonyoung", "seoyeon", "karina", "minkyung"]
    items: list[dict] = []

    def broadcast(group: str, seq: int, source: str, speaker: str, status: str,
                  reply: str | None) -> dict:
        return {
            "id": f"{group}-{seq}",
            "message": f"[단톡 · 동시 발송] 대표님의 말씀\n\n> {user}",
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
            "participants": members,
            "user_message": user,
            "group_id": group,
            "seq": seq,
            "urgent": False,
        }

    items.append(broadcast("mock-bc1", 1, "agent-room", "원영", "done",
                           "기온 1도, 바람이 차갑습니다. 첫 줄은 '목도리'로 시작하겠습니다."))
    items.append(broadcast("mock-bc1", 2, "pickle", "서연", "done",
                           "세 줄이면 충분합니다, 도련님. 정산 안내와 분리해 두겠습니다."))
    items.append(broadcast("mock-bc1", 3, "karina", "카리나", "pending", None))
    items.append(broadcast("mock-bc1", 4, "minkyung", "민경", "pending", None))
    return items


def install_mock_relay(page):
    feed = mock_feed()

    def handle(route):
        url = route.request.url
        if "/api/agent-chat/feed" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({"items": feed, "count": len(feed)}, ensure_ascii=False),
            )
            return
        if "/api/muse-chat/ack" in url:
            route.fulfill(status=200, content_type="application/json", body='{"items": []}')
            return
        route.fulfill(status=200, content_type="application/json", body='{"items": [], "ok": true}')

    page.route(RELAY_GLOB, handle)


def body_text(page) -> str:
    return (page.inner_text("body") or "").lower()


def assert_clean(page, where: str):
    text = body_text(page)
    hits = [word for word in FORBIDDEN if word.lower() in text]
    check(not hits, f"{where}: 옛 무협 문구 없음 ({hits})")
    if where in ("지시", "채팅방", "아르카 오피스", "사용량", "공모전"):
        check("대표님" in text or "도련님" in text or "아르카" in text, f"{where}: ARCA 문구 표시")


def gathering_overlaps(page, stage_size, sizes, where: str):
    members = probe_stage4.stage_members()
    for mode in ("meeting", "tea"):
        rects = {
            key: probe_stage4.rect(members[key][mode], sizes[key], stage_size)
            for key in sizes
            if key in members
        }
        rows = [row for row in probe_stage4.overlaps(rects) if row[2] > 0.12]
        check(not rows, f"{where}: {mode} 자리에서 배우끼리 겹치지 않음 {rows}")


def run(page, name: str, viewport: dict, base: str, live: bool, shots: dict):
    tag = "live" if live else "preview"
    print(f"== {name} {viewport} {tag}")
    errors: list[str] = []
    page.on("console", lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None)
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

    def shot(key: str):
        if shots.get(key):
            page.screenshot(path=shots[key])
            print("   saved", shots[key])

    # ---- 첫 화면: 지시
    check(page.title().startswith("ARCA"), f"문서 제목 ARCA ({page.title()})")
    check(page.inner_text("#view-title").strip() == "지시", "첫 화면은 지시")
    check("한 줄의 지시도 아르카에서" in page.inner_text("#tab-order"), "지시 탭 아르카 문구")
    shot("order")
    side = page.inner_text(".sidebar__foot")
    print("   sidebar foot:", side.replace("\n", " / "))
    check("ARCA" in side and "PRIVATE OFFICE" in side, "사이드바 ARCA · PRIVATE OFFICE")
    check("유모 서연" in side and "집사 민경" in side and "전담비서 원영" in side and "수석 큐레이터 카리나" in side, "사이드바 4인 직책")
    labels = page.eval_on_selector_all(".sidebar__item.tab .sidebar__label", "els => els.map(e => e.innerText.trim())")
    print("   sidebar tabs:", labels)
    check(labels == ["아르카 오피스", "채팅방", "지시", "사용량", "공모전"], f"사이드바 탭 {labels}")
    assert_clean(page, "지시")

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
    members = page.eval_on_selector_all("#member-pick .member", "els => els.map(e => e.innerText.trim())")
    active = page.eval_on_selector_all("#member-pick .member.is-active", "els => els.map(e => e.innerText.trim())")
    check(members == MEMBERS, f"초대 멤버 4인 {members}")
    check(active == MEMBERS, f"기본 초대가 4인 전부 {active}")
    targets = page.eval_on_selector_all("#room-target-pick .seg", "els => els.map(e => e.innerText.trim())")
    check(targets == MEMBERS, f"1인 지정 대상 4인 {targets}")
    hint = page.inner_text("#room-hint")
    print("   room hint:", hint)
    check("이 방의 이야기는 아르카 안에만 머뭅니다" in hint, "채팅방 안내에 아르카 문구")
    # 단톡 모드에서 아르카가 서연의 답을 '도련님'으로 보여 줍니다.
    chat_text = page.inner_text("#chat")
    if live:
        check("도련님" in chat_text, "라이브 단톡에 서연의 도련님 호칭")
    assert_clean(page, "채팅방")
    shot("room")

    # 모드별 안내 문구에도 아르카 문구가 붙습니다.
    for mode, label in (("meeting", "자동 회의"), ("lounge", "티타임"), ("single", "1인 지정")):
        page.click(f'#mode-pick .seg[data-mode="{mode}"]')
        page.wait_for_timeout(200)
        h = page.inner_text("#room-hint")
        check("아르카" in h, f"{label} 안내에 아르카 문구")
    page.click('#mode-pick .seg[data-mode="broadcast"]')
    page.wait_for_timeout(200)

    # ---- 아르카 오피스
    open_tab("office")
    check(page.inner_text("#view-title").strip() == "아르카 오피스", "아르카 오피스 제목")
    check(page.inner_text(".office-title").strip() == "아르카 오피스", "오피스 헤드 제목")
    sub = page.inner_text(".office-sub")
    print("   office sub:", sub)
    check("비밀 설계실" in sub, "오피스 서브타이틀 비밀 설계실")
    page.wait_for_timeout(1000)
    zones = page.eval_on_selector_all(".zcard__name", "els => els.map(e => e.innerText.trim())")
    print("   zones:", zones)
    for idx, zname in enumerate(ZONES):
        check(zname in zones[idx], f"구역 카드 {idx + 1}: {zones[idx]}")
    hotspot_names = page.eval_on_selector_all(".hotspot__name", "els => els.map(e => e.innerText.trim())")
    print("   hotspots:", hotspot_names)
    for idx, zname in enumerate(ZONES):
        check(zname in hotspot_names[idx], f"무대 표찰 {idx + 1}: {hotspot_names[idx]}")
    shot("office")

    measure = page.evaluate(
        """() => {
            const stage = document.getElementById('stage').getBoundingClientRect();
            return {
                stage: {w: stage.width, h: stage.height},
                bg: (() => { const img = document.querySelector('.stage__bg'); return {src: img.getAttribute('src'), ok: img.complete && img.naturalWidth > 0, w: img.naturalWidth, h: img.naturalHeight}; })(),
                actors: Array.from(document.querySelectorAll('#stage-actors .actor')).map(el => {
                    const r = el.getBoundingClientRect();
                    const img = el.querySelector('img');
                    return {
                        key: el.dataset.member,
                        x: Math.round(((r.left + r.width / 2 - stage.left) / stage.width) * 1000) / 10,
                        y: Math.round(((r.bottom - stage.top) / stage.height) * 1000) / 10,
                        w: r.width, h: r.height,
                        left: r.left, right: r.right, top: r.top, bottom: r.bottom,
                        img: img.getAttribute('src'),
                        ok: img.complete && img.naturalWidth > 0
                    };
                })
            };
        }"""
    )
    check(measure["bg"]["ok"] and "arca-bg" in measure["bg"]["src"], f"배경 arca-bg 로드 {measure['bg']}")
    actors = measure["actors"]
    keys = [a["key"] for a in actors]
    print("   actors:", [(a["key"], a["x"], a["y"]) for a in actors])
    check(keys == ACTORS, f"무대 배우 5명 {keys}")
    check(all(a["w"] > 0 and a["h"] > 0 and a["ok"] for a in actors), "배우 모두 보이고 이미지 로드됨")
    tags = page.eval_on_selector_all(".actor__tag b", "els => els.map(e => e.innerText.trim())")
    check(tags == ["대표님", "서연", "원영", "카리나", "민경"], f"무대 이름표 {tags}")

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
    check(by_key["wonyoung"]["x"] < 40, f"원영은 전략 아카이브(왼쪽) {by_key['wonyoung']['x']}")
    check(by_key["seoyeon"]["x"] > 62, f"서연은 인텔리전스 데스크(오른쪽) {by_key['seoyeon']['x']}")
    check(by_key["master"]["x"] > 44 and by_key["master"]["y"] < 42, f"대표님은 보드룸 위쪽 중앙 {by_key['master']['x']},{by_key['master']['y']}")
    check(55 < by_key["karina"]["x"] < 75 and by_key["karina"]["y"] > 65, f"카리나는 라운지 {by_key['karina']['x']},{by_key['karina']['y']}")
    check(by_key["minkyung"]["x"] > by_key["seoyeon"]["x"] and by_key["minkyung"]["y"] < by_key["seoyeon"]["y"],
          f"민경은 서연 오른쪽·한 걸음 뒤 {by_key['minkyung']['x']},{by_key['minkyung']['y']}")
    assert_clean(page, "아르카 오피스")

    # 인텔리전스 데스크 시트
    page.click('.zcard--intel')
    page.wait_for_timeout(500)
    check(page.is_visible("#intel-sheet .sheet__panel"), "인텔리전스 데스크 시트 열림")
    check("인텔리전스 데스크" in page.inner_text("#intel-title"), f"시트 제목: {page.inner_text('#intel-title')}")
    check("아르카 밖으로 나가지 않습니다" in page.inner_text("#intel-body"), "시트 안내 문구")
    assert_clean(page, "인텔리전스 데스크")
    shot("intel")
    page.click("#intel-sheet .sheet__head [data-sheet-close]")
    page.wait_for_timeout(250)

    # ---- 사용량
    open_tab("usage")
    check(page.inner_text("#view-title").strip() == "사용량", "사용량 제목")
    cards = page.eval_on_selector_all(".ucard__name", "els => els.map(e => e.innerText.trim())")
    bars = page.eval_on_selector_all(".ubar__name", "els => els.map(e => e.innerText.trim())")
    roles = page.eval_on_selector_all(".ucard__role", "els => els.map(e => e.innerText.trim())")
    print("   usage roles:", roles)
    check(cards == MEMBERS, f"사용량 카드 4장 {cards}")
    check(bars == MEMBERS, f"응답 수 비교 4줄 {bars}")
    for idx, key in enumerate(["wonyoung", "seoyeon", "karina", "minkyung"]):
        check(ROLES[key] in roles[idx], f"{cards[idx]} 직책 표시: {roles[idx]}")
    sum_text = page.inner_text(".usage-sum")
    check("4인 평균 응답" in sum_text, "요약에 '4인 평균 응답'")
    check("스태프 4인" in page.inner_text("#tab-usage .section-title"), "사용량 제목 스태프 4인")
    layout = page.evaluate(
        """() => {
            const cards = Array.from(document.querySelectorAll('#usage-cards .ucard'));
            return {
                count: cards.length,
                rows: [...new Set(cards.map(c => Math.round(c.getBoundingClientRect().top)))].length,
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
    assert_clean(page, "사용량")
    shot("usage")

    # ---- 공모전
    open_tab("contests")
    page.wait_for_timeout(900)
    mode_buttons = page.eval_on_selector_all("#contest-mode .seg", "els => els.map(e => e.innerText.trim())")
    print("   contest modes:", mode_buttons)
    check(mode_buttons == ["참여 전체", "4인 단독 가능", "대표님 필요"], f"공모전 필터 문구 {mode_buttons}")
    contest_text = page.inner_text("#tab-contests")
    check("교주님" not in contest_text, "공모전 탭에 옛 호칭 없음")
    check("아르카 기록" in page.inner_text("#contest-sub"), f"공모전 부제: {page.inner_text('#contest-sub')}")
    badges = page.eval_on_selector_all(".ccard .badge--self, .ccard .badge--master", "els => els.slice(0, 12).map(e => e.innerText.trim())")
    print("   contest badges:", badges[:4])
    check(bool(badges) and all(b in ("4인 단독 가능", "대표님 필요") for b in badges), f"공모전 카드 배지 새 문구 {badges[:3]}")
    assert_clean(page, "공모전")
    shot("contests")

    # ---- 스태프 초대(연동 안내)
    open_tab("office")
    page.wait_for_timeout(300)
    page.click("#guide-open")
    page.wait_for_timeout(400)
    check(page.is_visible("#guide-sheet .sheet__panel"), "연동 안내 시트 열림")
    check("스태프 초대" in page.inner_text("#guide-title"), f"연동 안내 제목: {page.inner_text('#guide-title')}")
    guide_cards = page.eval_on_selector_all(".guide__card b", "els => els.map(e => e.innerText.trim())")
    print("   guide cards:", guide_cards)
    check(guide_cards == ["카리나 · Vooy", "민경 · 피클2"], f"연동 안내 카드 {guide_cards}")
    guide_text = page.inner_text("#guide-body")
    check("source=karina" in guide_text and "source=minkyung" in guide_text, "연동 URL에 source=karina·source=minkyung")
    check("아르카" in guide_text and "대표님" in guide_text, "연동 안내에 아르카·대표님 문구")
    check("3대 업무 축" in guide_text and "결재 서류" in guide_text, "연동 안내에 아르카 확정 규율(3대 업무 축·결재 서류)")
    check("유모(서연)는 그 선의 예외" in guide_text and "전화 발신 업무를 제외한" in guide_text, "연동 안내에 유모 예외 경계 문구")
    check("cheonmagak" not in guide_text.lower(), "연동 안내 MCP 예시에 옛 이름 없음")
    assert_clean(page, "연동 안내")
    shot("guide")
    page.click("#guide-sheet .sheet__head [data-guide-close]")
    page.wait_for_timeout(250)

    # ---- 가로 넘침 · 콘솔 오류
    overflow = page.evaluate("() => document.body.scrollWidth - document.body.clientWidth")
    check(overflow <= 0, f"가로 넘침 없음 ({overflow}px)")
    check(not errors, f"콘솔 오류 없음 {errors[:3]}")
    page.close()


def main() -> int:
    only = sys.argv[1].strip().lower() if len(sys.argv) > 1 else ""
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        for name, viewport, scale in VIEWPORTS:
            if only in ("", "preview"):
                page = browser.new_page(viewport=viewport, device_scale_factor=scale)
                shots = {
                    "order": str(OUT / f"arca_{name}_preview_order.png"),
                    "room": str(OUT / f"arca_{name}_preview_room.png"),
                    "office": str(OUT / f"arca_{name}_preview_office.png"),
                    "intel": str(OUT / f"arca_{name}_preview_intel.png"),
                    "usage": str(OUT / f"arca_{name}_preview_usage.png"),
                    "contests": str(OUT / f"arca_{name}_preview_contests.png"),
                    "guide": str(OUT / f"arca_{name}_preview_guide.png"),
                }
                run(page, name, viewport, PREVIEW, False, shots)
            if only in ("", "live"):
                page = browser.new_page(viewport=viewport, device_scale_factor=scale)
                shots = {
                    "order": str(OUT / f"arca_{name}_live_order.png"),
                    "room": str(OUT / f"arca_{name}_live_room.png"),
                    "office": str(OUT / f"arca_{name}_live_office.png"),
                    "intel": str(OUT / f"arca_{name}_live_intel.png"),
                    "usage": str(OUT / f"arca_{name}_live_usage.png"),
                    "contests": str(OUT / f"arca_{name}_live_contests.png"),
                    "guide": str(OUT / f"arca_{name}_live_guide.png"),
                }
                run(page, name, viewport, LIVE, True, shots)
        # 로그인 화면 (배포 페이지, 세션 없음)
        if only in ("", "live"):
            for name, viewport, scale in VIEWPORTS:
                page = browser.new_page(viewport=viewport, device_scale_factor=scale)
                page.goto(LIVE, wait_until="networkidle")
                page.wait_for_timeout(1200)
                login_text = page.inner_text("#screen-login")
                check("ARCA" in login_text and "PRIVATE OFFICE" in login_text, f"{name} 로그인 화면 ARCA")
                check("겉은 우아한 오피스" in login_text, f"{name} 로그인 motto")
                hits = [w for w in FORBIDDEN if w.lower() in login_text.lower()]
                check(not hits, f"{name} 로그인 화면 옛 문구 없음 {hits}")
                page.screenshot(path=str(OUT / f"arca_{name}_live_login.png"))
                print("   saved", OUT / f"arca_{name}_live_login.png")
                page.close()
        browser.close()
    print("\nRESULT:", "all good" if not problems else problems)
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
