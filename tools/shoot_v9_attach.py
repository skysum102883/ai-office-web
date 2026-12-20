"""첨부 파일(아티팩트) UI 검수 — 칩 표시 · 미리보기 · 내려받기.

- preview.html(file://, 가짜 데이터)과 배포된 라이브 페이지(index.html)를
  데스크톱 1280×800 / 모바일 390×844 로 열어
    1) 답변 말풍선 아래에 첨부 칩(📎 파일명 · 종류/크기 · 저장)이 보이는지
    2) 칩을 누르면 미리보기 시트가 열리고 파일 본문(CSV)이 보이는지
    3) '저장'을 누르면 내려받기가 시작되고 토스트가 뜨는지
    4) 시트를 닫으면 사라지는지
    5) 가로 넘침·콘솔 오류가 없는지
  를 확인하고, 채팅방과 미리보기 시트 스크린샷을 남깁니다.

  export LD_LIBRARY_PATH=/workspace/work/_libs/usr/lib/x86_64-linux-gnu:/workspace/work/_libs/lib/x86_64-linux-gnu
  python3 work/ai-office-web/tools/shoot_v9_attach.py
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent
PREVIEW = (ROOT / "preview.html").as_uri() + "?idle=1"
LIVE = "https://skysum102883.github.io/ai-office-web/"
RELAY_GLOB = "**/ai-office-relay-dena.onrender.com/**"
HIDE_BADGE = ".preview-badge{display:none !important}"

VIEWPORTS = [
    ("desktop", {"width": 1280, "height": 800}, 2),
    ("mobile", {"width": 390, "height": 844}, 3),
]

ARTIFACT_ID = "5f1c9a2b7d3e4c8a9b1d2e3f4a5b6c7d"
FILENAME = "연말-이벤트-후보.csv"
CSV_TEXT = "번호,후보,마감,상태\n1,마지막 주의 핀볼,2026-12-20,검증\n2,겨울 리스트,2026-12-24,검증\n"

problems: list[str] = []


def check(cond, msg):
    print(("  ok  " if cond else "  FAIL") + " " + msg)
    if not cond:
        problems.append(msg)


def now_iso(minutes_ago: float = 0) -> str:
    moment = datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def attachment() -> dict:
    return {
        "id": ARTIFACT_ID,
        "filename": FILENAME,
        "content_type": "text/csv",
        "size_bytes": len(CSV_TEXT.encode("utf-8")),
        "created_at": now_iso(9),
        "url": f"/api/artifacts/{ARTIFACT_ID}",
        "download_url": f"/api/artifacts/{ARTIFACT_ID}/download",
    }


def mock_feed() -> list[dict]:
    user = "연말 이벤트 이름 후보 정리해 줘"
    members = ["wonyoung", "seoyeon", "karina", "minkyung"]
    base = dict(
        created_at=now_iso(10),
        acked=True,
        meeting_id=None,
        topic=None,
        turn_index=1,
        max_turns=1,
        turns_left=0,
        kind="broadcast",
        participants=members,
        user_message=user,
        group_id="mock-bc-attach",
        urgent=False,
    )
    head = {
        "id": "mock-bc-attach-1",
        "message": f"[단톡 · 동시 발송] 교주님의 말씀\n\n> {user}",
        "source": "agent-room",
        "speaker": "원영",
        "status": "done",
        "reply": "후보 셋으로 좁혔습니다. 3번이 가장 차분합니다.",
        "replied_at": now_iso(9),
        "seq": 1,
        **base,
    }
    second = {
        "id": "mock-bc-attach-2",
        "message": f"[단톡 · 동시 발송] 교주님의 말씀\n\n> {user}",
        "source": "pickle",
        "speaker": "서연",
        "status": "done",
        "reply": "3번으로 가겠습니다. 후보 표는 파일로 붙였습니다.",
        "replied_at": now_iso(8),
        "seq": 2,
        "attachments": [attachment()],
        **base,
    }
    third = {
        "id": "mock-bc-attach-3",
        "message": f"[단톡 · 동시 발송] 교주님의 말씀\n\n> {user}",
        "source": "karina",
        "speaker": "카리나",
        "status": "pending",
        "reply": None,
        "replied_at": None,
        "seq": 3,
        **base,
    }
    third["acked"] = False
    fourth = {
        "id": "mock-bc-attach-4",
        "message": f"[단톡 · 동시 발송] 교주님의 말씀\n\n> {user}",
        "source": "minkyung",
        "speaker": "민경",
        "status": "pending",
        "reply": None,
        "replied_at": None,
        "seq": 4,
        **base,
    }
    fourth["acked"] = False
    return [head, second, third, fourth]


def _json(value) -> str:
    return json.dumps(value, ensure_ascii=False)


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
        if "/api/artifacts/" in url:
            if url.split("?")[0].endswith("/download"):
                route.fulfill(status=200, content_type="text/csv", body=CSV_TEXT)
                return
            route.fulfill(
                status=200,
                content_type="application/json",
                body=_json({"artifact": attachment(), "content": CSV_TEXT}),
            )
            return
        if "/api/muse-chat/ack" in url:
            route.fulfill(status=200, content_type="application/json", body=_json({"items": []}))
            return
        route.fulfill(status=200, content_type="application/json", body=_json({"items": [], "ok": True}))

    page.route(RELAY_GLOB, handle)


def run(page, name: str, viewport: dict, base: str, live: bool, prefix: str):
    print(f"== {name} {viewport} {'LIVE' if live else 'preview'}")
    errors: list[str] = []
    downloads: list[str] = []
    page.on(
        "console",
        lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None,
    )
    page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))
    page.on("download", lambda d: downloads.append(d.suggested_filename))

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

    if name.startswith("mobile"):
        page.click("#sidebar-toggle")
        page.wait_for_timeout(380)
    page.click('.tab[data-tab="room"]')
    page.wait_for_timeout(1000)

    # 칩이 화면 밖(위쪽)에 있으면 먼저 스크롤해서 사진과 탭 위치를 맞춥니다.
    if page.eval_on_selector_all(".attach__chip", "els => els.length"):
        page.eval_on_selector(
            ".attach__chip", "el => el.scrollIntoView({block: 'center'})"
        )
        page.wait_for_timeout(350)

    chips = page.eval_on_selector_all(
        ".attach__chip",
        """els => els.map(el => ({
            name: (el.querySelector('.attach__name') || {}).innerText || '',
            meta: (el.querySelector('.attach__meta') || {}).innerText || '',
            save: (el.querySelector('.attach__save') || {}).innerText || '',
            w: el.getBoundingClientRect().width,
            h: el.getBoundingClientRect().height,
            right: el.getBoundingClientRect().right,
            viewport: window.innerWidth
        }))""",
    )
    print("   chips:", chips)
    check(len(chips) >= 1, f"{name}: 첨부 칩이 보임")
    if chips:
        chip = chips[0]
        check(chip["name"] == FILENAME, f"{name}: 파일명 {chip['name']}")
        check("CSV" in chip["meta"] and "B" in chip["meta"], f"{name}: 종류·크기 {chip['meta']}")
        check(chip["save"] == "저장", f"{name}: 저장 버튼 문구")
        check(chip["h"] > 20 and chip["w"] > 80, f"{name}: 칩이 실제로 그려짐 {chip['w']}x{chip['h']}")
        check(chip["right"] <= chip["viewport"] + 1, f"{name}: 칩이 화면 밖으로 넘치지 않음")

    page.screenshot(path=str(OUT / f"{prefix}_chat.png"))
    print("   saved", f"{prefix}_chat.png")

    # ---- 칩 → 미리보기 시트
    page.eval_on_selector(".attach__chip", "el => el.scrollIntoView({block: 'center'})")
    page.wait_for_timeout(250)
    page.click(".attach__chip")
    page.wait_for_timeout(700)
    sheet_open = page.is_visible("#file-sheet .sheet__panel")
    check(sheet_open, f"{name}: 미리보기 시트가 열림")
    body_text = page.inner_text("#file-sheet") if sheet_open else ""
    check(FILENAME in body_text, f"{name}: 시트 제목에 파일명")
    check("마지막 주의 핀볼" in body_text, f"{name}: 시트에 파일 본문(CSV)")
    preview = page.eval_on_selector(
        "#file-sheet .file__preview",
        """el => ({
            overflowX: el.scrollWidth - el.clientWidth,
            maxH: el.getBoundingClientRect().height
        })""",
    )
    print("   preview:", preview)
    check(preview["overflowX"] <= 1, f"{name}: 미리보기 안쪽 가로 넘침 없음 ({preview['overflowX']}px)")
    page.screenshot(path=str(OUT / f"{prefix}_preview.png"))
    print("   saved", f"{prefix}_preview.png")

    # ---- 시트 안 '파일 내려받기'
    page.click("#file-sheet [data-file-download]")
    page.wait_for_timeout(1200)
    toast_text = ""
    if page.is_visible("#toast"):
        toast_text = page.inner_text("#toast")
    print("   downloads:", downloads, "| toast:", toast_text)
    check(bool(downloads) or "저장했습니다" in toast_text, f"{name}: 내려받기 시작/토스트")

    # ---- 닫기
    page.click("#file-sheet [data-file-close]")
    page.wait_for_timeout(300)
    check(not page.is_visible("#file-sheet .sheet__panel"), f"{name}: 시트가 닫힘")

    # ---- 가로 넘침 · 콘솔 오류
    overflow = page.evaluate("() => document.body.scrollWidth - document.body.clientWidth")
    check(overflow <= 0, f"{name}: 페이지 가로 넘침 없음 ({overflow}px)")
    check(not errors, f"{name}: 콘솔 오류 없음 {errors[:3]}")
    page.close()


def main() -> int:
    # `preview` 또는 `live`를 주면 그쪽만 돌립니다(배포 전 빠른 점검용).
    only = sys.argv[1].strip().lower() if len(sys.argv) > 1 else ""
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        for name, viewport, scale in VIEWPORTS:
            if only in ("", "preview"):
                page = browser.new_page(viewport=viewport, device_scale_factor=scale, accept_downloads=True)
                run(page, name, viewport, PREVIEW, False, f"cheonmagak_v9_{name}_preview")
            if only in ("", "live"):
                page = browser.new_page(viewport=viewport, device_scale_factor=scale, accept_downloads=True)
                run(page, name, viewport, LIVE, True, f"cheonmagak_v9_{name}_live")
        browser.close()
    print("\nRESULT:", "all good" if not problems else problems)
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
