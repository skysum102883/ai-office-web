"""아르카 오피스 무대 배치 계측 — 4인 체제(원영·서연·카리나·민경) 겹침 확인용 도구.

- preview.html(idle)을 데스크톱 1280×800 / 모바일 390×844 로 열어 배우의 실제 크기를 잰 뒤,
  app.js의 STAGE_MEMBERS(home·meeting·tea 좌표)를 읽어 세 모드의 사각형을 계산합니다.
- 배우끼리 겹치는 비율이 12%를 넘으면 실패로 셉니다(작은 겹침은 원근 때문에 허용).

    export LD_LIBRARY_PATH=/workspace/work/_libs/usr/lib/x86_64-linux-gnu:/workspace/work/_libs/lib/x86_64-linux-gnu
    python3 work/ai-office-web/tools/probe_stage4.py
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PREVIEW = (ROOT / "preview.html").as_uri() + "?idle=1"

VIEWPORTS = [
    ("desktop", {"width": 1280, "height": 800}),
    ("mobile", {"width": 390, "height": 844}),
]

MEASURE = """
() => {
  const stage = document.getElementById('stage').getBoundingClientRect();
  return {
    stage: {w: stage.width, h: stage.height},
    actors: Array.from(document.querySelectorAll('#stage-actors .actor')).map(el => {
      const r = el.getBoundingClientRect();
      return {key: el.dataset.member, w: r.width, h: r.height};
    })
  };
}
"""

BLOCK = re.compile(
    r'key: "(?P<key>[a-z]+)",.*?home: \[(?P<hx>[\d.]+), (?P<hy>[\d.]+)\],'
    r'.*?meeting: \[(?P<mx>[\d.]+), (?P<my>[\d.]+)\],'
    r'.*?tea: \[(?P<tx>[\d.]+), (?P<ty>[\d.]+)\]',
    re.S,
)


def stage_members() -> dict[str, dict[str, tuple[float, float]]]:
    text = (ROOT / "app.js").read_text(encoding="utf-8")
    start = text.index("const STAGE_MEMBERS = [")
    block = text[start : text.index("const STAGE_TAGS", start)]
    out: dict[str, dict[str, tuple[float, float]]] = {}
    for m in BLOCK.finditer(block):
        out[m.group("key")] = {
            "home": (float(m.group("hx")), float(m.group("hy"))),
            "meeting": (float(m.group("mx")), float(m.group("my"))),
            "tea": (float(m.group("tx")), float(m.group("ty"))),
        }
    return out


def rect(point, size, stage):
    """left/top 좌표(%) + 배우 크기(px) → px 사각형. 배우는 (x, y)에 발을 붙입니다."""
    x, y = point
    w, h = size
    cx = stage["w"] * x / 100.0
    bottom = stage["h"] * y / 100.0
    return {"left": cx - w / 2, "right": cx + w / 2, "top": bottom - h, "bottom": bottom, "w": w, "h": h}


def overlaps(rects):
    rows = []
    items = list(rects.items())
    for i in range(len(items)):
        for j in range(i + 1, len(items)):
            (ka, a), (kb, b) = items[i], items[j]
            ow = max(0, min(a["right"], b["right"]) - max(a["left"], b["left"]))
            oh = max(0, min(a["bottom"], b["bottom"]) - max(a["top"], b["top"]))
            ratio = (ow * oh) / max(1, min(a["w"] * a["h"], b["w"] * b["h"]))
            if ratio > 0.02:
                rows.append((ka, kb, round(ratio, 2)))
    return rows


def main() -> int:
    members = stage_members()
    bad = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        for name, viewport in VIEWPORTS:
            page = browser.new_page(viewport=viewport)
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))
            page.on(
                "console",
                lambda m: errors.append("console:" + m.text) if m.type == "error" else None,
            )
            page.emulate_media(reduced_motion="reduce")
            page.goto(PREVIEW, wait_until="networkidle")
            page.wait_for_timeout(700)
            page.add_style_tag(content=".preview-badge{display:none !important}")
            if name.startswith("mobile"):
                page.click("#sidebar-toggle")
                page.wait_for_timeout(400)
            page.click('.tab[data-tab="office"]')
            page.wait_for_timeout(900)
            data = page.evaluate(MEASURE)
            stage = data["stage"]
            sizes = {a["key"]: (a["w"], a["h"]) for a in data["actors"]}
            print(f"== {name} stage {stage['w']:.0f}x{stage['h']:.0f}")
            for mode in ("home", "meeting", "tea"):
                rects = {
                    key: rect(members[key][mode], sizes[key], stage)
                    for key in sizes
                    if key in members
                }
                rows = overlaps(rects)
                print(f"   {mode:<8} overlaps: {rows}")
                bad += len([r for r in rows if r[2] > 0.12])
            x_positions = {k: members[k]["home"][0] for k in sizes if k in members}
            print("   home x:", x_positions)
            print("   errors:", errors[:3])
            page.close()
        browser.close()
    print("\nRESULT:", "ok" if not bad else f"{bad} overlapping pairs")
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
