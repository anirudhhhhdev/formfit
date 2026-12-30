"""FormFit end-to-end journey (Playwright, headless Chromium).

Needs backend on :8003 and frontend on :5175 (run_e2e.sh starts both) and a fake-webcam file
(FAKE_CAM, a .y4m made from samples/squat_demo.webm by run_e2e.sh).

Journey: register -> Train (squat) -> fake camera -> landmarks + skeleton -> reps counted ->
end session -> session detail with rep chart -> Upload mode on the same clip -> save ->
History -> Progress. Screenshots go to docs/screenshots/ with
UPDATE_SCREENSHOTS=1, otherwise to e2e/.cache/shots/.
"""
import json

from conftest import BASE, HERE, SAMPLE, register, shot, stats, wait_for
from playwright.sync_api import Page, expect


def test_full_journey(page: Page):
    register(page)
    # CPU delegate: faster than GPU-on-SwiftShader in headless CI (GPU->CPU fallback is automatic in real use)
    page.goto(f"{BASE}/train?delegate=cpu")

    # ---- live session with the fake webcam ----
    page.get_by_test_id("ex-squat").click()
    page.get_by_test_id("start-camera").click()
    s = wait_for(page, lambda s: s["poseFrames"] >= 10, 90, "landmarks from the fake camera")
    print("camera stats", s)
    expect(page.get_by_test_id("tracking")).to_have_text("Tracking", timeout=30_000)
    # the overlay canvas has skeleton pixels on it
    painted = page.evaluate("""() => {
        const c = document.querySelector('[data-testid=overlay]');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return n;
    }""")
    assert painted > 500, f"skeleton not drawn ({painted} px)"

    page.get_by_test_id("start-session").click()
    s = wait_for(page, lambda s: s["reps"] >= 2, 150, "at least 2 squat reps")
    print("live stats", s)
    assert int(page.get_by_test_id("total-reps").inner_text()) >= 2
    # HUD shows a numeric tracking confidence while the lifter is tracked
    expect(page.get_by_test_id("confidence")).to_contain_text("%")
    # screenshot while the lifter is mid-rep and the skeleton is on screen
    page.wait_for_timeout(1200)
    shot(page, "01-live-session.png")

    page.get_by_test_id("finish").click()
    page.wait_for_url("**/history/*", timeout=20_000)
    expect(page.get_by_test_id("detail-reps")).to_be_visible()
    live_reps = int(page.get_by_test_id("detail-reps").inner_text())
    assert live_reps >= 2
    expect(page.locator(".recharts-surface").first).to_be_visible()
    expect(page.get_by_test_id("fatigue-note")).to_be_visible()
    expect(page.get_by_test_id("tracking-quality")).to_be_visible()

    # ---- the user judges their own reps (B3) ----
    page.get_by_test_id("label-reps").locator("summary").click()
    page.get_by_label("Rep 1", exact=True).select_option("clean")
    page.get_by_label("Rep 2", exact=True).select_option("shallow_depth")
    expect(page.get_by_test_id("save-labels")).to_be_disabled()   # not without consent
    page.get_by_label("These reps' numbers").check()
    page.get_by_test_id("save-labels").click()
    expect(page.get_by_text("Thank you, your answers are saved")).to_be_visible()
    page.reload()
    page.get_by_test_id("label-reps").locator("summary").click()
    expect(page.get_by_label("Rep 2", exact=True)).to_have_value("shallow_depth")

    # ---- upload mode on the same clip ----
    page.evaluate("() => { window.__formfitTrace = true }")  # keep raw landmarks for the parity check
    page.get_by_label("Main").get_by_role("link", name="Upload").click()
    page.get_by_test_id("ex-squat").click()
    page.get_by_test_id("video-input").set_input_files(str(SAMPLE))
    page.get_by_test_id("analyse").click()
    expect(page.get_by_test_id("upload-result")).to_be_visible(timeout=240_000)
    s = stats(page)
    trace = page.evaluate("() => window.__formfit.trace")
    (HERE / ".cache").mkdir(exist_ok=True)
    (HERE / ".cache" / "upload_trace.json").write_text(json.dumps({"frames": trace, "width": 640, "height": 360}))
    print("upload stats", {k: v for k, v in s.items() if k != "trace"})
    assert s["poseFrames"] / max(1, s["frames"]) > 0.8, "pose should be found in most frames"
    # the clip contains 4 squats (hand-counted, data/real_clips/manifest.json). Upload analysis uses a
    # fresh landmarker with video-time timestamps, so the count does not depend on the live session above.
    assert s["reps"] == 4, {k: v for k, v in s.items() if k != "trace"}
    page.get_by_test_id("save-upload").click()
    page.wait_for_url("**/history/*", timeout=20_000)
    assert int(page.get_by_test_id("detail-reps").inner_text()) == s["reps"]
    # the uploaded clip is analysed at 15 fps, so its reps are scored (headless live mode is too slow for that)
    page.wait_for_timeout(600)
    shot(page, "02-session-detail.png")

    # ---- history + progress ----
    page.get_by_label("Main").get_by_role("link", name="History").click()
    expect(page.locator("table.sessions tbody tr")).to_have_count(2)
    page.get_by_label("Main").get_by_role("link", name="Progress").click()
    expect(page.get_by_test_id("kpi-sessions")).to_have_text("2")
    expect(page.get_by_role("heading", name="Recurring faults")).to_be_visible()


def test_demo_account_dashboard(page: Page):
    """Seeded demo data: login via the 'Use demo account' link and capture Progress."""
    page.goto(f"{BASE}/login")
    page.get_by_role("button", name="Use demo account").click()
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_role("heading", name="Train")).to_be_visible()
    page.get_by_label("Main").get_by_role("link", name="Progress").click()
    expect(page.locator(".recharts-surface").first).to_be_visible(timeout=15_000)
    page.wait_for_timeout(800)
    expect(page.get_by_test_id("suggestions")).to_be_visible()
    expect(page.get_by_test_id("monthly").locator(".recharts-bar-rectangle").first).to_be_visible()
    shot(page, "03-progress.png")
    page.get_by_label("Main").get_by_role("link", name="History").click()
    expect(page.locator("table.sessions tbody tr").first).to_be_visible()
    shot(page, "04-history.png")
    # mobile layout sanity check (no horizontal scroll)
    page.set_viewport_size({"width": 375, "height": 800})
    page.get_by_label("Main").get_by_role("link", name="Progress").click()
    expect(page.get_by_test_id("kpi-sessions")).to_be_visible()
    overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 1, f"horizontal overflow {overflow}px at 375px"
    page.wait_for_timeout(600)
    shot(page, "06-mobile-progress.png")
    # About / model card panel: synthetic label and disclaimer are visible
    page.set_viewport_size({"width": 1440, "height": 900})
    page.get_by_label("Main").get_by_role("link", name="About").click()
    expect(page.get_by_test_id("model-panel")).to_contain_text("synthetic", timeout=15_000)
    expect(page.get_by_test_id("disclaimer")).to_contain_text("not medical advice")
    expect(page.get_by_test_id("real-eval")).to_contain_text("Reps counted / true")
    page.get_by_test_id("model-panel").scroll_into_view_if_needed()
    page.evaluate("() => document.querySelector('[data-testid=model-panel]').scrollIntoView({block: 'start'})")
    page.wait_for_timeout(400)
    shot(page, "05-about-model.png")


def test_hands_free_controls_and_setup_check(page: Page):
    """B2, B5, B6, B8, B11 on the live page."""
    register(page)
    page.goto(f"{BASE}/train?delegate=cpu")
    expect(page.get_by_test_id("safety")).to_contain_text("Stop at once if you feel pain")
    page.get_by_test_id("ex-squat").click()
    page.get_by_test_id("start-camera").click()
    wait_for(page, lambda s: s["poseFrames"] >= 5, 90, "landmarks from the fake camera")
    expect(page.get_by_test_id("setup-check")).to_be_visible(timeout=15_000)
    # the fake camera plays an ordinary video, so it must not be mirrored
    assert page.locator(".stage.mirrored").count() == 0
    page.get_by_test_id("start-session").click()
    wait_for(page, lambda s: s["reps"] >= 1, 150, "a squat rep")

    page.keyboard.press("p")
    expect(page.get_by_test_id("rest-badge")).to_have_text("Paused")
    before = stats(page)["reps"]
    page.wait_for_timeout(5000)
    assert stats(page)["reps"] == before, "no reps are counted while paused"
    page.keyboard.press("p")
    expect(page.get_by_test_id("rest-badge")).to_have_count(0)

    page.keyboard.press("Space")
    expect(page.get_by_text("Reps · set 2")).to_be_visible()
    s = stats(page)
    print("fps", s.get("fps"), "level", s.get("level"))
    page.keyboard.press("Escape")
    page.wait_for_url("**/history/*", timeout=30_000)
