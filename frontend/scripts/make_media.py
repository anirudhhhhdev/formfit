"""Draws the app icons and the social preview image, and records the demo GIF from the running app.

    python frontend/scripts/make_media.py icons      # icons + og.png, needs only Chromium
    E2E_TESTS=frontend/scripts/make_media.py bash e2e/run_e2e.sh   # demo.gif, records the live Train page

The GIF shows the real app on the sample clip (samples/ATTRIBUTION.md), not a mock-up.
"""
import base64
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "frontend" / "public"
sys.path.insert(0, str(ROOT / "e2e"))
from conftest import BASE, FAKE_CAM, browser, register, wait_for  # noqa: E402,F401  (browser is a pytest fixture)

LOGO = '<rect width="24" height="24" fill="#ff5a1f"/><path d="M{x0} {y1}V{y0}h{w}M{x0} 12h{w2}" stroke="#0f1012" stroke-width="{s}" fill="none"/>'
NORMAL = LOGO.format(x0=7, y0=6, y1=18, w=10, w2=7, s=2.6)
SAFE = LOGO.format(x0=8.5, y0=8, y1=16.5, w=7, w2=5, s=1.9)   # maskable: phones may cut off the outer 20 %


def icons():
    from playwright.sync_api import sync_playwright
    (PUBLIC / "icons").mkdir(exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)
        for name, size, art in [("icon-192", 192, NORMAL), ("icon-512", 512, NORMAL), ("maskable-512", 512, SAFE), ("apple-touch-icon", 180, NORMAL)]:
            pg = b.new_page(viewport={"width": size, "height": size})
            pg.set_content(f'<body style="margin:0"><svg width="{size}" height="{size}" viewBox="0 0 24 24" style="display:block">{art}</svg>')
            pg.screenshot(path=str(PUBLIC / "icons" / f"{name}.png"))
        b.close()


def og():
    """1200x630 preview for links shared on LinkedIn, WhatsApp and so on; uses a frame of the demo GIF."""
    from playwright.sync_api import sync_playwright
    fonts = ROOT / "frontend" / "node_modules" / "@fontsource"

    def uri(path, mime):
        return f"data:{mime};base64," + base64.b64encode(Path(path).read_bytes()).decode()
    shot = ROOT / "e2e" / ".cache" / "og_frame.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "3", "-i", str(PUBLIC / "media" / "demo.gif"), "-frames:v", "1", str(shot)], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(shot), str(PUBLIC / "media" / "demo-still.jpg")], check=True)   # for reduced motion
    html = f"""<style>
      @font-face {{ font-family: D; src: url({uri(fonts / 'barlow-condensed/files/barlow-condensed-latin-600-normal.woff2', 'font/woff2')}); }}
      @font-face {{ font-family: B; src: url({uri(fonts / 'ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2', 'font/woff2')}); }}
      body {{ margin: 0; width: 1200px; height: 630px; background: #0f1012; color: #e9eaec; display: grid; grid-template-columns: 500px 600px; gap: 40px;
              align-items: center; padding: 0 30px; box-sizing: border-box; font: 25px/1.4 B; }}
      h1 {{ font: 66px/1 D; text-transform: uppercase; margin: 22px 0; }} p {{ margin: 0; color: #b9bdc4; }}
      .l {{ display: flex; gap: 14px; align-items: center; font: 40px D; }} img {{ width: 600px; border: 1px solid #33383f; border-radius: 6px; }}
    </style><div><div class="l"><svg width="44" height="44" viewBox="0 0 24 24">{NORMAL}</svg>FORMFIT</div>
    <h1>Count every rep. Fix the ones that don't count.</h1><p>Rep counter and form coach in your browser. Video never leaves your device.</p></div>
    <img src="{uri(shot, 'image/png')}">"""
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)
        pg = b.new_page(viewport={"width": 1200, "height": 630})
        pg.set_content(html)
        pg.evaluate("() => document.fonts.ready")
        pg.screenshot(path=str(PUBLIC / "og.png"))
        b.close()


def test_record_gif(browser):   # noqa: F811
    tmp = ROOT / "e2e" / ".cache" / "gif"
    tmp.mkdir(parents=True, exist_ok=True)
    ctx = browser.new_context(viewport={"width": 1240, "height": 760}, permissions=["camera"])
    page = ctx.new_page()
    register(page)
    page.goto(f"{BASE}/train?delegate=cpu")
    page.get_by_test_id("ex-squat").click()
    page.get_by_test_id("start-camera").click()
    wait_for(page, lambda s: s["poseFrames"] >= 5, 90, "landmarks")
    page.get_by_test_id("start-session").click()
    page.locator(".stage-wrap").scroll_into_view_if_needed()

    # Chromium sends every painted frame with its time; ffmpeg turns them into an even 8 pictures a second
    frames: list[tuple[float, Path]] = []
    cdp = ctx.new_cdp_session(page)

    def on_frame(e):
        f = tmp / f"{len(frames):04d}.jpg"
        f.write_bytes(base64.b64decode(e["data"]))
        frames.append((e["metadata"]["timestamp"], f))
        cdp.send("Page.screencastFrameAck", {"sessionId": e["sessionId"]})
    cdp.on("Page.screencastFrame", on_frame)
    cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 90})
    wait_for(page, lambda s: s["reps"] >= 3, 90, "3 reps")
    page.wait_for_timeout(1500)
    cdp.send("Page.stopScreencast")
    box = page.locator(".stage-wrap").bounding_box()
    box["height"] = page.locator(".stage").bounding_box()["height"]   # video and counters, without the notes below
    ctx.close()

    concat = "".join(f"file {f}\nduration {t2 - t1:.4f}\n" for (t1, f), (t2, _) in zip(frames, frames[1:], strict=False))
    (tmp / "frames.txt").write_text(concat)
    x, y, w, h = (int(box[k]) // 2 * 2 for k in ("x", "y", "width", "height"))
    out = PUBLIC / "media" / "demo.gif"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(tmp / "frames.txt"), "-t", "14", "-vf",
                    f"crop={w}:{h}:{x}:{y},fps=8,scale=640:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];"
                    "[b][p]paletteuse=dither=bayer:bayer_scale=4", str(out)], check=True)
    print("gif", out.stat().st_size, (x, y, w, h), len(frames), "frames", round(frames[-1][0] - frames[0][0], 1), "s")


if __name__ == "__main__":
    {"icons": icons, "og": og}[sys.argv[1]]()
