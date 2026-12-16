"""단톡(동시 발송) 실제 연동 검수 — 진짜 릴레이 + 진짜 대시보드.

가짜 응답이 아니라 `app/main.py`를 그대로 띄우고, 대시보드는 그 서버를 보게 해서
  1) 연속 세 줄이 각각 네 사람 인박스로 팬아웃되는지
  2) 한 사람이 늦게 답해도 묶음이 흐트러지지 않고 그 자리에 붙는지
  3) 1인 지정이 지정한 사람 인박스에만 들어가는지
  4) 답장 대기 중에도 입력창·전송 버튼이 잠기지 않는지
를 확인합니다.

  export LD_LIBRARY_PATH=/workspace/work/_libs/usr/lib/x86_64-linux-gnu:/workspace/work/_libs/lib/x86_64-linux-gnu
  python3 work/ai-office-web/tools/e2e_broadcast.py [--keep]

`--keep`이면 캡처만 남기고 서버를 띄우지 않은 채 건너뜁니다(디버깅용).
"""

from __future__ import annotations

import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[1]
RELAY = WEB.parent / "ai-office-relay"
OUT = WEB.parent
API_KEY = "e2e-shared-key-0123456789abcdef"
SESSION_SECRET = "e2e-session-secret"
EMAIL = "e2e@example.com"

sys.path.insert(0, str(RELAY))
from app import auth as auth_module  # noqa: E402

problems: list[str] = []


def check(cond, msg):
    print(("  ok  " if cond else "  FAIL") + " " + msg)
    if not cond:
        problems.append(msg)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_healthz(port: int, timeout: float = 45.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=2) as res:
                return res.status == 200
        except Exception:
            time.sleep(0.4)
    return False


def api(path: str, port: int) -> dict:
    import json

    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}", headers={"X-API-Key": API_KEY}
    )
    with urllib.request.urlopen(request, timeout=10) as res:
        return json.loads(res.read().decode("utf-8"))


def reply(port: int, item_id: str, text: str, source: str | None = None) -> dict:
    import json

    body = {"id": item_id, "reply": text}
    if source:
        body["source"] = source
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/api/muse-chat/reply",
        data=json.dumps(body).encode("utf-8"),
        headers={"X-API-Key": API_KEY, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=10) as res:
        return json.loads(res.read().decode("utf-8"))


def main():
    workdir = Path(tempfile.mkdtemp(prefix="aio-e2e-"))
    relay_port = free_port()
    web_port = free_port()
    env = dict(os.environ)
    env.update(
        {
            "RELAY_SHARED_KEY": API_KEY,
            "SESSION_SECRET": SESSION_SECRET,
            "ALLOWED_EMAILS": EMAIL,
            "GOOGLE_CLIENT_ID": "e2e.apps.googleusercontent.com",
            "ALLOWED_ORIGINS": f"http://127.0.0.1:{web_port}",
            "STATE_PATH": str(workdir / "state.json"),
            "MAX_ITEMS": "400",
            "RATE_LIMIT_PER_MINUTE": "600",
            "PYTHONPATH": str(RELAY),
        }
    )
    relay = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(relay_port),
            "--log-level",
            "warning",
        ],
        cwd=str(RELAY),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    web = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(web_port), "--bind", "127.0.0.1"],
        cwd=str(WEB),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        if not wait_healthz(relay_port):
            print("릴레이가 뜨지 않았습니다:", relay.stdout.read().decode()[-2000:])
            return 2
        token = auth_module.issue_session(EMAIL, SESSION_SECRET, 2)["token"]
        base = f"http://127.0.0.1:{web_port}/index.html"
        print("relay", relay_port, "web", web_port)

        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
            page = browser.new_page(viewport={"width": 1280, "height": 900}, device_scale_factor=2)
            errors: list[str] = []
            page.on(
                "console",
                lambda m: errors.append("console:" + m.type + ":" + m.text) if m.type == "error" else None,
            )
            page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))
            page.route(
                "**/config.js*",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/javascript",
                    body=(
                        "window.AI_OFFICE_CONFIG={RELAY_URL:'http://127.0.0.1:%d',"
                        "GOOGLE_CLIENT_ID:'e2e.apps.googleusercontent.com'};" % relay_port
                    ),
                ),
            )
            page.add_init_script(
                "localStorage.setItem('aio_web_token', %r);"
                "localStorage.setItem('aio_web_email', %r);" % (token, EMAIL)
            )
            page.goto(base, wait_until="networkidle")
            page.wait_for_timeout(800)
            page.click('.tab[data-tab="room"]')
            page.wait_for_timeout(900)

            check(page.inner_text("#view-title").strip() == "채팅방", "채팅방 진입")
            check(
                page.eval_on_selector("#mode-pick .seg.is-active", "el => el.innerText.trim()")
                == "단톡(동시)",
                "기본 모드 단톡(동시)",
            )

            # ---- 연속 세 줄: 응답을 늦춰도 입력이 잠기지 않아야 합니다.
            page.evaluate(
                """() => {
                    const orig = window.fetch;
                    window.fetch = (url, opts) => String(url).includes('/api/muse-chat/send')
                        ? new Promise((r) => setTimeout(() => r(orig(url, opts)), 400))
                        : orig(url, opts);
                }"""
            )
            lines = ["E2E 첫 줄", "E2E 둘째 줄", "E2E 셋째 줄"]
            locked = []
            for line in lines:
                page.fill("#room-input", line)
                page.press("#room-input", "Enter")
                page.wait_for_timeout(60)
                locked.append(
                    page.eval_on_selector(
                        "#room-form button[type=submit]", "el => el.disabled"
                    )
                )
            check(all(value is False for value in locked), "세 줄을 보내는 동안 버튼이 잠기지 않음")
            page.wait_for_timeout(3500)

            pending_pickle = api("/api/muse-chat/pending?source=pickle", relay_port)["items"]
            user_msgs = [item["user_message"] for item in pending_pickle]
            print("   pickle pending:", user_msgs)
            check(user_msgs == lines, f"세 줄이 모두 서연 인박스에 도착 {user_msgs}")
            check(
                all(item["kind"] == "broadcast" and item["turns_left"] == 0 for item in pending_pickle),
                "모두 단톡 항목이고 턴을 기다리지 않음",
            )
            group_ids = {item["group_id"] for item in pending_pickle}
            check(len(group_ids) == 3, f"줄마다 다른 묶음 {len(group_ids)}개")
            # 원영은 agent-room으로 받습니다(대시보드 자신이 쓰는 web은 비어 있는 게 정상).
            for source in ("sullyoon", "karina", "agent-room"):
                count = api(f"/api/muse-chat/pending?source={source}", relay_port)["count"]
                check(count >= 3, f"{source} 인박스에도 같은 세 줄({count}건)")

            # ---- 늦게 답한 사람: 묶음 안 제자리에 붙는지
            threads = page.eval_on_selector_all(
                ".thread--broadcast",
                """els => els.map(el => ({
                    me: el.querySelector(':scope > .msg--me .bubble').innerText.trim().split('\\n')[0],
                    waits: Array.from(el.querySelectorAll('.thread__wait .thread__name')).map(n => n.innerText.trim()),
                    replies: Array.from(el.querySelectorAll('.thread__replies > .msg .msg__name')).map(n => n.innerText.trim())
                }))""",
            )
            print("   threads:", threads)
            check(len(threads) == 3, f"화면에 세 묶음 {len(threads)}")
            check(all(len(t["waits"]) == 4 for t in threads), "아무도 답하기 전에는 네 명 모두 대기 칩")
            geo = page.evaluate(
                """() => {
                    const chat = document.getElementById('chat');
                    return {
                        chat: Math.round(chat.getBoundingClientRect().height),
                        scroll: chat.scrollTop,
                        threads: Array.from(document.querySelectorAll('.thread--broadcast')).map(el => ({
                            h: Math.round(el.getBoundingClientRect().height),
                            kids: Array.from(el.children).map(k => Math.round(k.getBoundingClientRect().height))
                        }))
                    };
                }"""
            )
            print("   geometry:", geo)

            newest = pending_pickle[-1]
            reply(relay_port, newest["id"], "E2E 서연 답변입니다", source="pickle")
            page.click('.tab[data-tab="room"]')
            page.wait_for_timeout(1500)
            latest = page.eval_on_selector_all(
                ".thread--broadcast",
                """els => {
                    const el = els[els.length - 1];
                    return {
                        me: el.querySelector(':scope > .msg--me .bubble').innerText.trim().split('\\n')[0],
                        names: Array.from(el.querySelectorAll('.thread__replies > .msg .msg__name')).map(n => n.innerText.trim()),
                        waits: Array.from(el.querySelectorAll('.thread__wait .thread__name')).map(n => n.innerText.trim()),
                        text: el.querySelector('.thread__replies > .msg .bubble').innerText
                    };
                }""",
            )
            print("   latest thread:", latest)
            check(latest["text"].startswith("E2E 서연 답변입니다"), "서연 답변이 묶음 안에 붙음")
            check(latest["waits"] == ["원영", "설윤", "카리나"], f"나머지는 대기 {latest['waits']}")
            page.screenshot(path=f"{OUT}/cheonmagak_e2e_broadcast.png")

            # ---- 1인 지정: 설윤에게만
            page.click('#mode-pick .seg[data-mode="single"]')
            page.click('#room-target-pick .seg[data-target="sullyoon"]')
            page.fill("#room-input", "E2E 설윤에게만")
            page.press("#room-input", "Enter")
            page.wait_for_timeout(1200)
            sullyoon = api("/api/muse-chat/pending?source=sullyoon", relay_port)["items"]
            mine = [item for item in sullyoon if item.get("user_message") == "E2E 설윤에게만"]
            check(len(mine) == 1, f"설윤 인박스에 1건 {len(mine)}")
            check(
                not [
                    item
                    for item in api("/api/muse-chat/pending?source=pickle", relay_port)["items"]
                    if item.get("user_message") == "E2E 설윤에게만"
                ],
                "서연 인박스에는 가지 않음",
            )
            check(mine and mine[0]["source"] == "sullyoon", "항목 source=sullyoon")

            # ---- 멱등: 같은 client_msg_id로 다시 보내도 늘지 않음
            before = api("/api/agent-chat/feed?limit=500", relay_port)["count"]
            page.evaluate(
                """async () => {
                    await fetch(window.AI_OFFICE_CONFIG.RELAY_URL + '/api/muse-chat/send', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: 'Bearer ' + localStorage.getItem('aio_web_token')
                        },
                        body: JSON.stringify({
                            message: '멱등 확인', mode: 'broadcast', client_msg_id: 'e2e-idem-1',
                            participants: ['wonyoung', 'seoyeon', 'sullyoon', 'karina']
                        })
                    });
                }"""
            )
            page.wait_for_timeout(400)
            mid = api("/api/agent-chat/feed?limit=500", relay_port)["count"]
            page.evaluate(
                """async () => {
                    await fetch(window.AI_OFFICE_CONFIG.RELAY_URL + '/api/muse-chat/send', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: 'Bearer ' + localStorage.getItem('aio_web_token')
                        },
                        body: JSON.stringify({
                            message: '멱등 확인', mode: 'broadcast', client_msg_id: 'e2e-idem-1',
                            participants: ['wonyoung', 'seoyeon', 'sullyoon', 'karina']
                        })
                    });
                }"""
            )
            page.wait_for_timeout(400)
            after = api("/api/agent-chat/feed?limit=500", relay_port)["count"]
            print("   feed count:", before, mid, after)
            check(mid - before == 4 and after == mid, "재시도해도 4건만 (멱등)")

            overflow = page.evaluate("() => document.body.scrollWidth - document.body.clientWidth")
            check(overflow <= 0, f"가로 넘침 없음 ({overflow}px)")
            check(not errors, f"콘솔 오류 없음 ({errors[:3]})")
            browser.close()
    finally:
        for proc in (relay, web):
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        shutil.rmtree(workdir, ignore_errors=True)

    print("\nRESULT:", "all good" if not problems else problems)
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
