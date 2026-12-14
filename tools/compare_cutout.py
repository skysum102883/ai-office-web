"""검증용: 같은 영역의 [원본 | 새 누끼(어두운 배경) | 이전 누끼(어두운 배경)] 비교 이미지.

extract_characters.py --debug 로 만든 work/_full_{name}.png(크롭 전 RGBA)를 씁니다.
"""

import sys
from pathlib import Path

from PIL import Image

WORK = Path("/workspace/work")
SHEET = Path("/workspace/attachments/2026-12-14/38985-86cd946178da49d488abdcf465c9792e.jpg")
OLD = Path("/workspace/work/_old_assets")
DARK = (0x2B, 0x1A, 0x12)
CUTS = [(0, 398), (398, 690), (690, 993), (993, 1300), (1300, 1672)]
NAMES = ["master", "seoyeon", "wonyoung", "sullyoon", "karina"]


def over_dark(im: Image.Image) -> Image.Image:
    bg = Image.new("RGB", im.size, DARK)
    bg.paste(im, (0, 0), im)
    return bg


def main() -> None:
    name = sys.argv[1]
    y0, y1 = int(sys.argv[2]), int(sys.argv[3])
    scale = float(sys.argv[4]) if len(sys.argv) > 4 else 3.0
    idx = NAMES.index(name)
    x0, x1 = CUTS[idx]

    sheet = Image.open(SHEET).convert("RGB")
    orig = sheet.crop((x0, y0, x1, y1))

    full = Image.open(WORK / f"_full_{name}.png").convert("RGBA")
    new = over_dark(full).crop((0, y0, full.width, y1))

    old = Image.open(OLD / f"char-{name}.png").convert("RGBA")
    # 이전 자산은 크롭된 결과물이라 원본 칸에 맞춰 근사 배치합니다(높이 기준, 바닥 정렬).
    old_crop = Image.open(OLD / f"char-{name}.png").convert("RGBA")
    ph = full.height
    ow = max(1, round(old_crop.width * ph / old_crop.height))
    old_full = over_dark(old_crop.resize((ow, ph), Image.LANCZOS))
    if old_full.width < full.width:
        pad = Image.new("RGB", (full.width, ph), DARK)
        pad.paste(old_full, ((full.width - ow) // 2, 0))
        old_full = pad
    oldv = old_full.crop((0, y0, full.width, y1))

    tiles = [orig, new, oldv]
    w = sum(t.width for t in tiles) + 20 * (len(tiles) - 1)
    h = max(t.height for t in tiles)
    canvas = Image.new("RGB", (w, h), (255, 255, 255))
    x = 0
    for t in tiles:
        canvas.paste(t, (x, 0))
        x += t.width + 20
    canvas = canvas.resize(
        (round(canvas.width * scale), round(canvas.height * scale)), Image.LANCZOS
    )
    out = WORK / f"_cmp_{name}_{y0}_{y1}.png"
    canvas.save(out)
    print(out, canvas.size, "(원본 | 새 | 이전)")


if __name__ == "__main__":
    main()
