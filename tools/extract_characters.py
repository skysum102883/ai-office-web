"""5인 캐릭터 시트에서 인물별 투명 PNG를 뽑고, 천마각 배경을 웹용으로 줄입니다.

사용법:
    python3 tools/extract_characters.py 원본배경.jpg 원본캐릭터시트.jpg
    python3 tools/extract_characters.py ... --debug   # 마스크 검증 이미지도 저장

- 배경: assets/cheonmagak-bg.jpg (1672px 원본 폭 유지, 품질 82)
- 캐릭터: assets/char-master.png, char-seoyeon.png, char-wonyoung.png,
  char-sullyoon.png, char-karina.png (높이 460px, 고해상도 원본에서 누끼 후 축소)
- 검증용 합성 이미지:
    work/cheonmagak_char_check.png   체커 위 5인
    work/cheonmagak_place_check.png  천마각 배경 위 실제 배치
    work/cheonmagak_dark_check.png   천마전 나무색(#2b1a12) 위 크게 나란히

누끼 규칙(고해상도 원본에서 처리):
1. 외곽 배경 — 테두리에서 이어진 무채색·고휘도(mn>=240, 채도<=12) 영역을 알파 0으로.
2. 갇힌 틈새 — 머리카락 사이·리본 틈·팔과 몸통 사이·다리 사이에 갇힌 아주 밝고 무채색인
   조각(mn>=238, 채도<=14) 중 면적이 캐릭터의 0.6% 이하이고 주위가 대부분 어두운
   픽셀(휘도<110)로 둘러싸인 것만 알파 0으로. 흰 치마·소매처럼 큰 흰 천이나 밝은 천에
   둘러싸인 하이라이트는 건드리지 않습니다.
3. 흰 테두리(white halo) — 배경에서 1px 안쪽까지 알파를 0으로 수축하고, 경계 띠
   (원본 기준 약 4px)의 RGB를 전부 가장 가까운 불투명(내부) 픽셀 색으로 덮어씁니다
   (color decontamination). 밝고 무채색인 경계 픽셀은 알파도 더 낮춥니다.
   그래서 어두운 배경 위에서도 흰 테두리가 뜨지 않습니다.
4. 축소 — 알파를 미리 곱한(premultiplied) 상태로 LANCZOS 축소해 경계에 흰 기운이
   섞이지 않게 합니다.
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

ST = np.ones((3, 3), bool)   # 8-이웃 연결 요소

OUT_HEIGHT = 460          # 무대에서 쓰는 최대 표시 높이
# 외곽 배경: 흰 치마·소매는 순백 배경과 색이 같아 색만으로는 구분되지 않습니다.
# 그래서 "배경 영역"을 침식해 얇은 다리(흰 천 하이라이트로 이어진 실 같은 길)를
# 끊은 뒤 다시 복원합니다. 큰 배경은 그대로, 천으로 스며든 좁은 길만 끊어집니다.
BG_LOOSE = (240, 12)      # 배경 후보: min(RGB)>=240 & 채도<=12
BG_SNIP = 2               # 끊을 다리 두께(px) = 침식/복원 반복 횟수
HOLE = (238, 14)          # 갇힌 틈새 후보: min(RGB)>=238 & max-min<=14
HOLE_MAX_FRAC = 0.006     # 캐릭터 면적의 0.6% 이하만 틈새로 인정
HOLE_CHROMA = 6.5         # 틈새 내부의 평균 채도(=배경처럼 무채색) 상한
HOLE_DARK_FRAC = 0.45     # 둘레 인물 픽셀 중 어두운(휘도<115) 비율 → 얇은 먹선/머리카락
HOLE_DEPTH = 18.0         # 외곽 배경에서 떨어진 깊이(px) → 이보다 얕으면 틈새
EDGE_W = 1.4              # (참고) 예전 경계 띠 폭 — 지금은 ALPHA_LO/SPAN으로 제어
ALPHA_LO = 0.95           # 알파가 0이 되는 배경 거리(px): 사실상 1px 수축
ALPHA_SPAN = 0.55         # 이 폭 안에서 알파가 0→1로 올라섭니다
CORE_DIST = 4.0           # 이 깊이부터를 "진짜 내부" 색으로 보고 경계를 덮어씁니다
CORE_REACH = 8.0          # 내부 색이 이보다 멀면(얇은 가닥) 원래 색을 유지


def _flood(bgish: np.ndarray) -> np.ndarray:
    """테두리와 이어진 bgish 영역(연결 성분)만 True."""
    lab, _ = ndimage.label(bgish, structure=ST)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    border = border[border != 0]
    return np.isin(lab, border)


def _dark_fraction(lab: np.ndarray, n: int, luma: np.ndarray, solid: np.ndarray) -> np.ndarray:
    """성분마다 둘레(2px 팽창 - 자신) 중 **인물 픽셀(고체)** 의 어두운 비율.

    둘레에 섞여 있는 외곽 배경(밝은 흰색)은 빼고 판단해야 머리카락에 둘러싸인
    틈새가 제대로 걸립니다.
    """
    if n == 0:
        return np.zeros(0)
    st = np.ones((3, 3), bool)
    dark = luma < 115
    out = np.zeros(n, np.float64)
    pad = 3
    h, w = lab.shape
    for i, sl in enumerate(ndimage.find_objects(lab), start=1):
        if sl is None:
            continue
        y0, y1 = max(sl[0].start - pad, 0), min(sl[0].stop + pad, h)
        x0, x1 = max(sl[1].start - pad, 0), min(sl[1].stop + pad, w)
        m = lab[y0:y1, x0:x1] == i
        ring = ndimage.binary_dilation(m, st, iterations=2) & ~m
        ring &= solid[y0:y1, x0:x1]
        if ring.any():
            out[i - 1] = dark[y0:y1, x0:x1][ring].mean()
    return out


def _hole_features(lab: np.ndarray, n: int, chroma: np.ndarray, luma: np.ndarray,
                   solid: np.ndarray) -> list[dict]:
    """갇힌 틈새 후보 성분마다 면적·채도·둘레 어두움·깊이를 잽니다."""
    if n == 0:
        return []
    sizes = ndimage.sum(lab > 0, lab, index=np.arange(1, n + 1))
    darkf = _dark_fraction(lab, n, luma, solid)
    depth_map = ndimage.distance_transform_edt(solid)
    objs = ndimage.find_objects(lab)
    feats = []
    for i in range(n):
        m = lab == i + 1
        feats.append(
            {
                "id": i + 1,
                "area": int(sizes[i]),
                "chroma": float(chroma[m].mean()),
                "dark": float(darkf[i]),
                "depth": float(depth_map[m].mean()),
                "bbox": objs[i],
            }
        )
    return feats


def build_mask(a: np.ndarray) -> tuple[np.ndarray, dict]:
    """배경(외곽+갇힌 틈새) 마스크를 만듭니다."""
    a16 = a.astype(np.int16)
    mn = a16.min(2)
    mx = a16.max(2)
    chroma = mx - mn
    luma = a16.mean(2)

    # 1) 외곽 배경 — 배경 영역의 얇은 다리를 끊어 흰 천 안으로 새는 길을 막고,
    #    큰 배경은 그대로 되돌립니다.
    bg_loose = (mn >= BG_LOOSE[0]) & (chroma <= BG_LOOSE[1])
    snip = ndimage.binary_erosion(bg_loose, ST, iterations=BG_SNIP, border_value=1)
    core = _flood(snip)
    outside = ndimage.binary_dilation(core, ST, iterations=BG_SNIP) & bg_loose

    # 인물 본체만 남깁니다(칸 가장자리에 걸친 이웃 인물 조각 제거).
    solid = ~outside
    parts, count = ndimage.label(solid)
    if count > 1:
        sizes = ndimage.sum(solid, parts, range(1, count + 1))
        keep = int(np.argmax(sizes)) + 1
        solid = parts == keep
        outside = ~solid  # 버린 조각도 배경으로 취급

    solid_area = int(solid.sum())

    # 2) 갇힌 틈새 — 흰 천(치마·소매 안쪽)은 건드리지 않습니다.
    #    조건: (가) 매우 밝고 무채색, (나) 캐릭터 면적의 0.6% 이하로 작음,
    #    (다) 둘레가 얇은 먹선·머리카락처럼 어둡거나, 외곽 배경에서 얕은 거리.
    #    흰 천은 보통 (다)가 아니고 배경보다 멀리 깊숙이 있습니다.
    holeish = (mn >= HOLE[0]) & (chroma <= HOLE[1]) & solid
    hl, hn = ndimage.label(holeish)
    holes = np.zeros_like(holeish)
    feats = []
    if hn:
        feats = _hole_features(hl, hn, chroma, luma, solid)
        ids = []
        for f in feats:
            if f["chroma"] > HOLE_CHROMA:
                continue
            if f["area"] > HOLE_MAX_FRAC * solid_area:
                continue
            if f["dark"] >= HOLE_DARK_FRAC or f["depth"] <= HOLE_DEPTH:
                ids.append(f["id"])
                f["take"] = True
            else:
                f["take"] = False
        holes = np.isin(hl, ids)
    bgmask = outside | holes
    return bgmask, {"solid_area": solid_area, "holes": holes, "feats": feats}


def cutout(img: Image.Image, pad: int = 5, debug: dict | None = None) -> Image.Image:
    """흰 배경을 투명하게 만든 뒤 인물 영역만 잘라 반환합니다(고해상도 그대로)."""
    a = np.asarray(img.convert("RGB"))
    bgmask, info = build_mask(a)
    solid = ~bgmask

    # 경계 띠: 배경에서 이어지는 거리로 알파를 만듭니다.
    # 첫 1px 띠는 거의 투명하게 두어 불투명 마스크를 1px 수축한 것과 같게 합니다.
    dist = ndimage.distance_transform_edt(solid)
    alpha = np.clip((dist - ALPHA_LO) / ALPHA_SPAN, 0.0, 1.0)

    # color decontamination: 배경과 섞인 경계 띠 전체(2.3px 안쪽까지)의 RGB를
    # 가장 가까운 진짜 내부 픽셀 색으로 100% 덮어씁니다. 흰 배경이 묻은 밝은
    # 경계 픽셀이 어두운 배경 위에서 흰 선으로 뜨지 않게 하는 핵심 단계.
    core = dist >= CORE_DIST
    if not core.any():
        core = dist >= dist.max() - 1e-6
    reach, (iy, ix) = ndimage.distance_transform_edt(~core, return_indices=True)
    paint = ~core & (reach <= CORE_REACH)
    rgb = a.copy()
    rgb[paint] = a[iy[paint], ix[paint]]

    # 경계 띠의 밝고 무채색인 픽셀(원본의 흰 배경이 묻은 자리)은 알파를 거의 날립니다.
    # 어두운 배경 위에서 흰 테두리·머리카락 사이 흰 점으로 뜨지 않게 하는 마지막 단계.
    mn_e = rgb.min(2).astype(np.float32)
    ch_e = (rgb.max(2) - rgb.min(2)).astype(np.float32)
    rim = alpha < 0.999
    pale = rim & (mn_e >= 140) & (ch_e <= 45)
    alpha = np.where(pale, alpha * 0.12, alpha)

    out = np.dstack([rgb, (alpha * 255.0 + 0.5).astype(np.uint8)])
    im = Image.fromarray(out, "RGBA")

    if debug is not None:
        debug["bgmask"] = bgmask
        debug["alpha"] = alpha
        debug["info"] = info
        debug["full"] = im.copy()

    ys, xs = np.nonzero(alpha > 0.02)
    box = (
        max(xs.min() - pad, 0),
        max(ys.min() - pad, 0),
        min(xs.max() + pad + 1, img.width),
        min(ys.max() + pad + 1, img.height),
    )
    return im.crop(box)


def clean_haze(im: Image.Image) -> Image.Image:
    """최종본에서 흰 기운이 밴 반투명 픽셀을 거의 날립니다.

    어두운 무대 배경 위에서 머리카락·치맛자락 둘레에 희멋하게 뜨는 마지막
    띰을 없애는 단계입니다. 불토명한 흰 천은 건드리지 않습니다.
    """
    a = np.asarray(im).astype(np.float32)
    al = a[..., 3]
    luma = a[..., :3].mean(2)
    haze = (al > 0) & (al < 215) & (luma > 195)
    a[..., 3] = np.where(haze, al * 0.12, al)
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def resize_premul(im: Image.Image, height: int) -> Image.Image:
    """알파를 곱한 상태로 LANCZOS 축소 → 경계에 흰 기운이 끼지 않습니다."""
    if im.height <= height:
        return im
    w = max(1, round(im.width * height / im.height))
    arr = np.asarray(im).astype(np.float32) / 255.0
    rgb, al = arr[..., :3], arr[..., 3:4]
    prem = Image.fromarray((np.dstack([rgb * al, al]) * 255.0 + 0.5).astype(np.uint8), "RGBA")
    prem = prem.resize((w, height), Image.LANCZOS)
    out = np.asarray(prem).astype(np.float32) / 255.0
    o_rgb, o_al = out[..., :3], out[..., 3:4]
    with np.errstate(invalid="ignore", divide="ignore"):
        straight = np.where(o_al > 1e-4, o_rgb / np.maximum(o_al, 1e-4), 0.0)
    straight = np.clip(straight, 0.0, 1.0)
    return Image.fromarray(
        (np.dstack([straight, o_al]) * 255.0 + 0.5).astype(np.uint8), "RGBA"
    )


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dump_debug = "--debug" in sys.argv[1:]
    if len(args) < 2:
        raise SystemExit(__doc__)
    bg_src, sheet_src = Path(args[0]), Path(args[1])
    ASSETS.mkdir(exist_ok=True)

    # 1) 배경: 원본 폭 유지, JPEG 품질 82
    bg = Image.open(bg_src).convert("RGB")
    bg.save(ASSETS / "cheonmagak-bg.jpg", quality=82, optimize=True, progressive=True)
    print("배경:", bg.size, (ASSETS / "cheonmagak-bg.jpg").stat().st_size // 1024, "KB")

    # 2) 캐릭터 5명 — 고해상도 원본에서 누끼/경계 정리 후 축소
    sheet = Image.open(sheet_src).convert("RGB")
    sprites = []
    for name, (x0, x1) in zip(NAMES, CUTS):
        crop = sheet.crop((x0, 0, x1, sheet.height))
        dbg: dict = {}
        sprite = cutout(crop, debug=dbg)
        feats = dbg.get("info", {}).get("feats", [])
        taken = [f for f in feats if f.get("take")]
        print(
            f"  {name}: 원본 {crop.size} → 누끼 {sprite.size}, "
            f"틈새 {len(taken)}/{len(feats)}개 제거 "
            f"({sum(f['area'] for f in taken)}px)"
        )
        sprite = resize_premul(sprite, OUT_HEIGHT)
        sprite = clean_haze(sprite)
        sprite.save(ASSETS / f"char-{name}.png", optimize=True)
        sprites.append(sprite)
        print(
            f"char-{name}.png",
            sprite.size,
            (ASSETS / f"char-{name}.png").stat().st_size // 1024,
            "KB",
        )

        if dump_debug:
            m = dbg["bgmask"]
            vis = np.asarray(crop).copy()
            holes = dbg["info"]["holes"]
            vis[holes] = (255, 0, 0)
            vis[m & ~holes] = (0, 120, 255)
            Image.fromarray(vis).save(ROOT.parent / f"_mask_{name}.png")
            dbg["full"].save(ROOT.parent / f"_full_{name}.png")

    # 3) 검증용 합성 이미지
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

    # 4) 어두운 천마전 나무색(#2b1a12) 위 대형 검증 — 흰 테두리·틈새 흰 점 확인용
    scale = 1.55
    bigs = [s.resize((round(s.width * scale), round(s.height * scale)), Image.LANCZOS) for s in sprites]
    bh = max(b.width for b in bigs)
    dark = Image.new("RGB", (sum(b.width + 30 for b in bigs) + 40, int(h * scale) + 60), (0x2B, 0x1A, 0x12))
    x = 20
    for b in bigs:
        dark.paste(b, (x, dark.height - b.height - 20), b)
        x += b.width + 30
    dark.save(ROOT.parent / "cheonmagak_dark_check.png")
    print("검증 이미지: work/cheonmagak_char_check.png, work/cheonmagak_place_check.png,")
    print("            work/cheonmagak_dark_check.png")


if __name__ == "__main__":
    main()
