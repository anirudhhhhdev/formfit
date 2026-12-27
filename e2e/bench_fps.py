"""B5: analysed pictures per second on slower devices, EMULATED with Chromium's CPU throttling.

    E2E_TESTS=e2e/bench_fps.py bash e2e/run_e2e.sh

Runs the live page with the CPU delegate and the 640x360 fake camera, with the automatic picture-size
reduction (auto) and without it (?quality=full). Writes experiments/results/<time>-browser_fps/metrics.json.
Throttling slows the page's main thread, where pose detection runs. It is not a measurement of a real phone.
"""
import json
import os
import platform
import time

from conftest import BASE, ROOT, register, wait_for
from playwright.sync_api import Page

THROTTLE = [1, 4, 8]


def measure(page: Page, rate: int, quality: str) -> dict:
    page.goto(f"{BASE}/train?delegate=cpu&quality={quality}")
    page.get_by_test_id("start-camera").click()
    wait_for(page, lambda s: s["poseFrames"] >= 5, 90, "landmarks")
    cdp = page.context.new_cdp_session(page)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": rate})
    page.wait_for_timeout(9000)   # the governor may need two 3 s windows to settle
    a, t0 = page.evaluate("() => [window.__formfit.frames, performance.now()]")
    page.wait_for_timeout(6000)
    b, t1, level = page.evaluate("() => [window.__formfit.frames, performance.now(), window.__formfit.level]")
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    return {"cpu_slowdown": rate, "quality": quality, "fps": round((b - a) / ((t1 - t0) / 1000), 1), "level": level}


def test_fps(page: Page):
    register(page)
    rows = [measure(page, r, q) for r in THROTTLE for q in ("full", "auto")]
    out = ROOT / "experiments" / "results" / f"{time.strftime('%Y%m%d-%H%M%S')}-browser_fps"
    out.mkdir(parents=True)
    report = {"what": "analysed frames per second on the live page; CPU slowdown emulated in headless Chromium",
              "synthetic": "emulated slowdown, not a real slow device", "camera": "640x360 file, 30 fps",
              "delegate": "CPU (WASM)", "machine": f"{os.cpu_count()} cores, {platform.machine()}", "rows": rows}
    (out / "metrics.json").write_text(json.dumps(report, indent=1))
    for r in rows:
        print(r)
