"""index.html을 복사해 preview.html(가짜 데이터 미리보기)을 만듭니다.

사용법:
    python3 tools/make_preview.py

index.html를 고친 뒤 다시 실행하면 미리보기도 같은 마크업을 씁니다.
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BANNER = (
    '<div style="background:#111;color:#fff;font-size:11px;font-weight:600;'
    'letter-spacing:.08em;text-align:center;padding:4px 8px">PREVIEW · 가짜 데이터</div>\n    '
)


def main() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    if '<script src="./preview-fixtures.js"></script>' not in html:
        html = html.replace(
            '<script src="./config.js"></script>',
            '<script src="./config.js"></script>\n    '
            '<script src="./preview-fixtures.js"></script>',
        )
    html = html.replace("<title>AI 비서실</title>", "<title>AI 비서실 · 미리보기</title>")
    html = html.replace("<body>", "<body>\n    " + BANNER, 1)
    (ROOT / "preview.html").write_text(html, encoding="utf-8")
    print("preview.html 생성 완료")


if __name__ == "__main__":
    main()
