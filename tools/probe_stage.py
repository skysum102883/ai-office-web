"""스크린샷과 좌표를 같은 순간에 읽어, 발 위치에 표식을 그려 검증합니다."""

from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

BASE = "http://127.0.0.1:8765"
SHOT = "/workspace/work/tmp_chm/stage_marked.png"

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
    page = browser.new_page(viewport={"width": 1280, "height": 960}, device_scale_factor=2)
    page.goto(BASE + "/preview.html?idle=1", wait_until="networkidle")
    page.click('[data-tab="office"]')
    page.wait_for_timeout(1500)
    stage = page.query_selector(".office-stage")
    info = page.evaluate(
        """() => {
        const st = document.querySelector('.stage').getBoundingClientRect();
        const box = document.querySelector('.office-stage').getBoundingClientRect();
        return {
          stageW: st.width, stageH: st.height,
          offX: st.x - box.x, offY: st.y - box.y,
          actors: [...document.querySelectorAll('.actor')].map(el => {
            const b = el.getBoundingClientRect();
            return {key: el.dataset.member,
                    fx: (b.x + b.width/2 - st.x) / st.width,
                    fy: (b.y + b.height - st.y) / st.height,
                    l: el.style.left, t: el.style.top};
          }),
        };
      }"""
    )
    stage.screenshot(path=SHOT)
    browser.close()

img = Image.open(SHOT).convert("RGB")
W, H = img.size
# .office-stage 스크린샷에서 테두리(1px)와 stage 오프셋을 반영
scale_x = W / (info["stageW"] + info["offX"] * 2)
scale_y = H / (info["stageH"] + info["offY"] * 2)
d = ImageDraw.Draw(img)
for a in info["actors"]:
    x = (info["offX"] + a["fx"] * info["stageW"]) * scale_x
    y = (info["offY"] + a["fy"] * info["stageH"]) * scale_y
    d.ellipse([x - 6, y - 6, x + 6, y + 6], outline=(255, 0, 255), width=3)
    print(f"{a['key']:9s} style=({a['l']},{a['t']}) foot=({a['fx']*100:.1f},{a['fy']*100:.1f})")
img.save(SHOT)
print("saved", SHOT, img.size, info["stageW"], info["stageH"])
