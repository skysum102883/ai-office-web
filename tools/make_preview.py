"""index.html을 복사해 preview.html(가짜 데이터 미리보기)을 만듭니다.

사용법:
    python3 tools/make_preview.py

index.html를 고친 뒤 다시 실행하면 미리보기도 같은 마크업을 씁니다. 캐시 버스팅
(`config.js?v=3` 같은 쿼리)이 붙어 있어도 그대로 찾아내고, preview-fixtures.js에도
app.js와 같은 버전을 붙여 브라우저 캐시에 옛 화면이 남지 않게 합니다.
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BANNER = (
    '<div style="background:#111;color:#fff;font-size:11px;font-weight:600;'
    'letter-spacing:.08em;text-align:center;padding:4px 8px">PREVIEW · 가짜 데이터</div>\n    '
)
CONFIG_TAG = re.compile(r'<script src="\./config\.js(?:\?[^"]*)?"></script>')
APP_TAG = re.compile(r'<script src="\./app\.js\?v=([^"]+)"></script>')
FIXTURES_TAG = "./preview-fixtures.js"


def main() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    if FIXTURES_TAG not in html:
        match = APP_TAG.search(html)
        version = "?v=" + match.group(1) if match else ""
        html, replaced = CONFIG_TAG.subn(
            '<script src="./config.js"></script>\n    '
            f'<script src="./preview-fixtures.js{version}"></script>',
            html,
            count=1,
        )
        if not replaced:
            raise SystemExit("index.html에서 config.js 스크립트 태그를 찾지 못했습니다.")
    html = html.replace("<title>AI 비서실</title>", "<title>AI 비서실 · 미리보기</title>")
    html = html.replace("<body>", "<body>\n    " + BANNER, 1)
    (ROOT / "preview.html").write_text(html, encoding="utf-8")
    print("preview.html 생성 완료")


if __name__ == "__main__":
    main()
