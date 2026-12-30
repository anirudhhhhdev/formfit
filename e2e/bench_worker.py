"""Does pose detection in a web worker keep the page responsive? Compares ?worker=off with the default.

    E2E_TESTS=e2e/bench_worker.py bash e2e/run_e2e.sh

Runs the live page in headless Chromium with the CPU delegate and the 640x360 fake camera, two rounds each.
Writes experiments/results/<time>-browser_worker/metrics.json. This machine has no graphics chip and is not a phone.
"""
import json
import os
import platform
import time

from conftest import BASE, ROOT, register, wait_for
from playwright.sync_api import Page

MEASURE = """async (ms) => {
  const f = window.__formfit, frames0 = f.frames, latency = [], gaps = [];
  let blocked = 0;
  const seen = new PerformanceObserver((l) => l.getEntries().forEach((e) => { blocked += Math.max(0, e.duration - 50); }));
  seen.observe({ entryTypes: ['longtask'] });
  const t0 = performance.now();
  let last = t0, n = f.frames;
  await new Promise((done) => {
    const step = (t) => {
      const now = performance.now();
      gaps.push(now - last); last = now;
      if (f.frames !== n) { n = f.frames; latency.push(f.latencyMs); }
      if (now - t0 < ms) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });
  seen.disconnect();
  const s = (performance.now() - t0) / 1000, q = (a, p) => a.sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
  return { where: f.where, analysed_fps: +((f.frames - frames0) / s).toFixed(1),
    blocked_ms_per_s: Math.round(blocked / s), page_redraws_per_s: Math.round(gaps.length / s),
    slowest_5pct_wait_ms: Math.round(q(gaps, 0.95)), picture_to_result_ms: Math.round(q(latency, 0.5)) };
}"""


def test_worker(page: Page):
    register(page)
    rows = []
    for _ in range(2):
        for mode in ("off", "on"):
            page.goto(f"{BASE}/train?delegate=cpu&quality=full&worker={mode}")
            page.get_by_test_id("start-camera").click()
            wait_for(page, lambda s: s["poseFrames"] >= 10, 90, "landmarks")
            page.get_by_test_id("start-session").click()
            page.wait_for_timeout(2000)
            rows.append(page.evaluate(MEASURE, 7000))
            print(rows[-1])
    assert [r["where"] for r in rows] == ["page", "worker"] * 2
    out = ROOT / "experiments" / "results" / f"{time.strftime('%Y%m%d-%H%M%S')}-browser_worker"
    out.mkdir(parents=True)
    (out / "metrics.json").write_text(json.dumps({
        "what": "live page with pose detection on the page's thread (before) and in a web worker (after)",
        "camera": "640x360 file, 30 fps", "delegate": "CPU (WASM)", "machine": f"{os.cpu_count()} cores, {platform.machine()}, headless Chromium",
        "blocked_ms_per_s": "time per second in which the page could not react: long tasks beyond 50 ms", "rows": rows}, indent=1))
