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
    '<div class="preview-badge" style="position:fixed;bottom:8px;left:8px;z-index:120;'
    'background:rgba(17,17,17,.8);color:#fff;font-size:10px;font-weight:600;letter-spacing:.08em;'
    'text-align:center;padding:3px 9px;border-radius:999px;pointer-events:none">'
    'PREVIEW · 가짜 데이터</div>\n    '
)
CONFIG_TAG = re.compile(r'<script src="\./config\.js(?:\?[^"]*)?"></script>')
APP_TAG = re.compile(r'<script src="\./app\.js\?v=([^"]+)"></script>')
FIXTURES_TAG = "./preview-fixtures.js"
# 미리보기는 file:// 이라 공모전 JSON을 fetch로 받을 수 없습니다. 같은 내용을
# window.CONTESTS_DATA로 심어 두는 사본을 함께 넣습니다(없으면 「자료 없음」).
CONTESTS_SCRIPT = "./assets/contests-data.js"


def main() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    if FIXTURES_TAG not in html:
        match = APP_TAG.search(html)
        version = "?v=" + match.group(1) if match else ""
        html, replaced = CONFIG_TAG.subn(
            '<script src="./config.js"></script>\n    '
            f'<script src="{CONTESTS_SCRIPT}?v={version.strip("?v=") if version else "1"}"></script>\n    '
            f'<script src="./preview-fixtures.js{version}"></script>',
            html,
            count=1,
        )
        if not replaced:
            raise SystemExit("index.html에서 config.js 스크립트 태그를 찾지 못했습니다.")
    html = html.replace("<title>ARCA · 아르카 프라이빗 오피스</title>", "<title>ARCA · 아르카 프라이빗 오피스 · 미리보기</title>")
    html = html.replace("<body>", "<body>\n    " + BANNER, 1)
    (ROOT / "preview.html").write_text(html, encoding="utf-8")
    print("preview.html 생성 완료")


if __name__ == "__main__":
    main()
