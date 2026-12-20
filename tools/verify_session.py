"""천마각 로그인 세션이 창을 닫아도 남는지 확인합니다.

사용법:
    python3 tools/verify_session.py                # 배포된 GitHub Pages 주소
    python3 tools/verify_session.py --base http://localhost:8000

세 가지를 봅니다.
  1) 저장된 세션이 없으면 구글 로그인 화면이 뜨고 콘솔 에러가 없다.
  2) 저장된 토큰이 만료(401)면 로그인 화면으로 돌아가며 localStorage의 토큰을 지운다.
  3) 토큰이 살아 있으면(릴레이 응답을 가짜로 대신함) 브라우저를 새로 열어도
     로그인 화면 없이 바로 대시보드가 뜨고 /api/auth/google을 부르지 않는다.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

DEFAULT_BASE = "https://skysum102883.github.io/ai-office-web/"
TOKEN_KEY = "aio_web_token"
EMAIL_KEY = "aio_web_email"

MOCK_RELAY = {
    "/api/agent-chat/feed": {"items": []},
    "/api/muse-chat/replies": {"items": []},
    "/api/muse-chat/ack": {"acked": 0},
    "/api/muse-chat/send": {"id": "mock-1", "status": "pending"},
}


def _errors(collector: list[str]):
    def on_console(message):  # type: ignore[no-untyped-def]
        if message.type == "error":
            collector.append("console: " + message.text)

    return on_console


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default=DEFAULT_BASE)
    parser.add_argument("--relay", default=None, help="가짜로 응답할 릴레이 주소(3번 검사용)")
    parser.add_argument("--shots", default="", help="스크린샷을 저장할 폴더(선택)")
    args = parser.parse_args()

    base = args.base if args.base.endswith("/") else args.base + "/"
    relay = args.relay
    if relay is None:
        config = (Path(__file__).resolve().parents[1] / "config.js").read_text(encoding="utf-8")
        for line in config.splitlines():
            if "RELAY_URL" in line:
                relay = line.split(":", 1)[1].strip().strip(",").strip().strip('"').rstrip("/")
                break
    shots = Path(args.shots) if args.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)

    problems: list[str] = []
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch()

        # 1) 세션이 없을 때 — 로그인 화면
        context = browser.new_context(viewport={"width": 390, "height": 844})
        page = context.new_page()
        errors: list[str] = []
        page.on("console", _errors(errors))
        page.on("pageerror", lambda error: errors.append("pageerror: " + str(error)))
        page.goto(base, wait_until="domcontentloaded")
        page.wait_for_selector("#screen-login:not([hidden])", timeout=15000)
        login_visible = page.is_visible("#screen-login")
        if not login_visible:
            problems.append("1) 세션이 없는데 로그인 화면이 뜨지 않았습니다.")
        ours = [e for e in errors if "google" not in e.lower() and "gsi" not in e.lower()]
        if ours:
            problems.append("1) 콘솔 에러: " + " | ".join(ours[:5]))
        if shots:
            page.screenshot(path=str(shots / "1-login.png"), full_page=False)
        print(f"1) 로그인 화면: {'보임' if login_visible else '안 보임'} / 콘솔 에러 {len(errors)}건")
        context.close()

        # 2) 만료된 토큰 — 401이면 로그인 화면으로 돌아가고 토큰을 지운다
        context = browser.new_context(viewport={"width": 390, "height": 844})
        page = context.new_page()
        page.goto(base, wait_until="domcontentloaded")
        page.evaluate(
            f"localStorage.setItem('{TOKEN_KEY}', 'expired.token');"
            f"localStorage.setItem('{EMAIL_KEY}', 'stale@example.com');"
        )
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("#screen-login:not([hidden])", timeout=20000)
        left = page.evaluate(
            f"[localStorage.getItem('{TOKEN_KEY}'), sessionStorage.getItem('{TOKEN_KEY}')]"
        )
        if any(left):
            problems.append(f"2) 401 뒤에도 토큰이 남아 있습니다: {left}")
        print(f"2) 401 뒤 토큰 삭제: {'지워짐' if not any(left) else left}")
        context.close()

        # 3) 살아 있는 토큰 — 브라우저를 새로 열어도 바로 대시보드
        context = browser.new_context(viewport={"width": 390, "height": 844})
        page = context.new_page()
        if relay:
            page.route(
                relay.rstrip("/") + "/**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps(
                        MOCK_RELAY.get(route.request.url.split("?")[0].split(relay.rstrip("/"))[-1], {})
                    ),
                ),
            )
        page.goto(base, wait_until="domcontentloaded")
        page.evaluate(
            f"localStorage.setItem('{TOKEN_KEY}', 'mock.session');"
            f"localStorage.setItem('{EMAIL_KEY}', 'preview@example.com');"
        )
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("#screen-app:not([hidden])", timeout=20000)
        state = context.storage_state()

        # 브라우저를 닫았다 여는 것과 같은 조건: 저장 상태만 새 컨텍스트로 옮깁니다.
        reopened = browser.new_context(
            viewport={"width": 390, "height": 844}, storage_state=state
        )
        page2 = reopened.new_page()
        login_calls: list[str] = []
        page2.on(
            "request",
            lambda request: login_calls.append(request.url)
            if "/api/auth/google" in request.url
            else None,
        )
        if relay:
            page2.route(
                relay.rstrip("/") + "/**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps(
                        MOCK_RELAY.get(route.request.url.split("?")[0].split(relay.rstrip("/"))[-1], {})
                    ),
                ),
            )
        page2.goto(base, wait_until="domcontentloaded")
        page2.wait_for_selector("#screen-app:not([hidden])", timeout=20000)
        app_visible = page2.is_visible("#screen-app")
        login_hidden = not page2.is_visible("#screen-login")
        if not (app_visible and login_hidden):
            problems.append("3) 새로 열었을 때 대시보드가 바로 뜨지 않았습니다.")
        if login_calls:
            problems.append(f"3) 로그인 없이 열려야 하는데 /api/auth/google을 불렀습니다: {login_calls}")
        if shots:
            page2.screenshot(path=str(shots / "3-reopened.png"), full_page=False)
        print(
            f"3) 새 창에서 자동 로그인: 대시보드 {'보임' if app_visible else '안 보임'} / "
            f"로그인 요청 {len(login_calls)}건"
        )
        context.close()
        reopened.close()
        browser.close()

    if problems:
        for problem in problems:
            print("문제: " + problem)
        return 1
    print("모두 통과")
    return 0


if __name__ == "__main__":
    sys.exit(main())
