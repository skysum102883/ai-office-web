"""5인 캐릭터 시트에서 인물별 투명 PNG를 뽑고, 천마각 배경을 웹용으로 줄입니다.

사용법:
    python3 tools/extract_characters.py 원본배경.jpg 원본캐릭터시트.jpg

- 배경: assets/cheonmagak-bg.jpg (1672px 원본 폭 유지, 품질 82)
- 캐릭터: assets/char-master.png, char-seoyeon.png, char-wonyoung.png,
  char-sullyoon.png, char-karina.png
- 검증용 합성 이미지: work/cheonmagak_char_check.png (배경 위 배치 미리보기)

투명화 규칙: 이미지 테두리에서 시작해 순백~연회색 배경에 닿은 영역만 알파 0으로
지웁니다(연결 성분 flood fill). 옷 안쪽의 흰 천은 배경과 이어지지 않아 그대로 남고,
경계 픽셀은 안쪽 색으로 채워 흰 테두리(white fringe)를 없앱니다.
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"

# 시트에서 인물이 서로 겹치지 않는 가장 좁은 열(column) 지점들.
CUTS = [(0, 398), (398, 690), (690, 993), (993, 1300), (1300, 1672)]
NAMES = ["master", "seoyeon", "wonyoung", "sullyoon", "karina"]


def cutout(img: Image.Image, pad: int = 6) -> Image.Image:
    """흰 배경을 투명하게 만든 뒤 인물 영역만 잘라 반환합니다."""
    a = np.asarray(img.convert("RGB")).astype(np.int16)
    mx = a.max(2)
    mn = a.min(2)
    bgish = (mn > 230) & ((mx - mn) < 18)

    labels, _ = ndimage.label(bgish)
    border = np.unique(
        np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])
    )
    border = border[border != 0]
    outside = np.isin(labels, border)
    solid = ~outside

    # 잘라낸 칸 가장자리에 들어온 이웃 인물의 머리카락 조각을 버립니다.
    parts, count = ndimage.label(solid)
    if count > 1:
        sizes = ndimage.sum(solid, parts, range(1, count + 1))
        solid = parts == (int(np.argmax(sizes)) + 1)

    # 경계 안티앨리어싱: 알파를 살짝 부드럽게
    alpha = ndimage.gaussian_filter(solid.astype(np.float32), 0.6)
    alpha = np.clip((alpha - 0.22) / 0.62, 0.0, 1.0)
    alpha[solid & (alpha < 0.5)] = 1.0  # 인물 내부는 확실히 불투명

    # 흰 테두리 제거: 반투명 경계 픽셀은 가장 가까운 불투명 픽셀 색으로 채움
    _, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
    rgb = a.astype(np.uint8)[iy, ix]
    edge = alpha < 0.995
    rgb[edge] = a.astype(np.uint8)[iy[edge], ix[edge]]

    out = np.dstack([rgb, (alpha * 255).astype(np.uint8)])
    img = Image.fromarray(out, "RGBA")

    ys, xs = np.nonzero(alpha > 0.04)
    box = (max(xs.min() - pad, 0), max(ys.min() - pad, 0),
           min(xs.max() + pad + 1, img.width), min(ys.max() + pad + 1, img.height))
    return img.crop(box)


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    bg_src, sheet_src = Path(sys.argv[1]), Path(sys.argv[2])
    ASSETS.mkdir(exist_ok=True)

    # 1) 배경: 원본 폭 유지, JPEG 품질 82
    bg = Image.open(bg_src).convert("RGB")
    bg.save(ASSETS / "cheonmagak-bg.jpg", quality=82, optimize=True, progressive=True)
    print("배경:", bg.size, (ASSETS / "cheonmagak-bg.jpg").stat().st_size // 1024, "KB")

    # 2) 캐릭터 5명
    sheet = Image.open(sheet_src).convert("RGB")
    sprites = []
    for name, (x0, x1) in zip(NAMES, CUTS):
        sprite = cutout(sheet.crop((x0, 0, x1, sheet.height)))
        # 무대에서 쓰는 최대 표시 높이의 3배까지만 남겨 화면 낭비를 줄입니다.
        if sprite.height > 460:
            w = round(sprite.width * 460 / sprite.height)
            sprite = sprite.resize((w, 460), Image.LANCZOS)
        sprite.save(ASSETS / f"char-{name}.png", optimize=True)
        sprites.append(sprite)
        print(f"char-{name}.png", sprite.size,
              (ASSETS / f"char-{name}.png").stat().st_size // 1024, "KB")

    # 3) 검증용 합성: 회색/체커 위 + 배경 위 실제 배치
    def checkered(w, h, size=16):
        c = Image.new("RGB", (w, h), (255, 255, 255))
        px = c.load()
        for y in range(h):
            for x in range(w):
                if ((x // size) + (y // size)) % 2 == 0:
                    px[x, y] = (226, 226, 230)
        return c

    h = max(s.height for s in sprites)
    strip = checkered(sum(s.width + 24 for s in sprites), h + 24)
    x = 12
    for s in sprites:
        strip.paste(s, (x, h - s.height + 6), s)
        x += s.width + 24
    strip.save(ROOT.parent / "cheonmagak_char_check.png")

    stage = bg.copy()
    spots = [(0.47, 0.38), (0.36, 0.40), (0.62, 0.40), (0.62, 0.62), (0.70, 0.60)]
    for spot, s in zip(spots, sprites):
        th = int(bg.height * 0.20)
        tw = max(1, round(s.width * th / s.height))
        r = s.resize((tw, th), Image.LANCZOS)
        stage.paste(r, (int(bg.width * spot[0] - tw / 2), int(bg.height * spot[1] - th)), r)
    stage.save(ROOT.parent / "cheonmagak_place_check.png")
    print("검증 이미지: work/cheonmagak_char_check.png, work/cheonmagak_place_check.png")


if __name__ == "__main__":
    main()
