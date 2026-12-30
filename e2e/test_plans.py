"""Routines, the assistant, and what happens with the camera and the video."""
from conftest import BASE, register, shot, stats, wait_for
from playwright.sync_api import Page, expect

# remembers the camera stream, so the tests can see whether it was really switched off
SPY = """() => {
  const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => { const s = await original(c); (window.__streams ??= []).push(s); return s; };
}"""
CAMERA_ON = "() => (window.__streams ?? []).some((s) => s.getTracks().some((t) => t.readyState === 'live'))"


def test_routine_from_plan_to_history(page: Page):
    register(page)
    page.get_by_label("Main").get_by_role("link", name="Routines").click()
    page.get_by_test_id("new-routine").click()
    page.get_by_label("Name").fill("Leg day")
    for day in ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"):
        page.get_by_role("button", name=day).click()
    page.get_by_label("Sets").fill("1")
    page.get_by_label("Reps").fill("2")
    page.get_by_role("button", name="Add exercise").click()
    page.get_by_role("combobox").nth(1).select_option("plank")
    page.get_by_role("button", name="Save routine").click()
    card = page.get_by_test_id("routine")
    expect(card.get_by_test_id("today")).to_be_visible()
    expect(card).to_contain_text("1 × 2")
    shot(page, "07-routines.png")
    card.get_by_test_id("start-routine").click()
    expect(page.get_by_test_id("plan-strip")).to_be_visible()

    page.goto(f"{BASE}/train?delegate=cpu")   # a reload keeps the plan
    expect(page.get_by_test_id("plan-strip").locator("[aria-current=step]")).to_contain_text("Squat")
    page.get_by_test_id("start-camera").click()
    page.get_by_test_id("start-session").click(timeout=90_000)
    expect(page.get_by_test_id("goal")).to_have_text("goal 2")
    wait_for(page, lambda s: s["reps"] >= 2, 150, "two squat reps")
    finish = page.get_by_test_id("finish")
    expect(finish).to_have_text("Next exercise")
    finish.click()
    # straight on to the plank, with the camera still running
    expect(page.get_by_test_id("start-session")).to_be_visible()
    expect(page.get_by_test_id("plan-strip").locator("[aria-current=step]")).to_contain_text("Plank")
    expect(page.get_by_test_id("ex-plank")).to_have_attribute("aria-checked", "true")
    page.get_by_test_id("skip-exercise").click()
    expect(page.get_by_test_id("plan-strip")).to_have_count(0)

    page.get_by_label("Main").get_by_role("link", name="Routines").click()
    expect(page.get_by_test_id("last-run")).to_contain_text("1 of 2 exercises", timeout=15_000)
    page.get_by_label("Main").get_by_role("link", name="History").click()
    page.locator("table.sessions .row-link").first.click()
    expect(page.get_by_test_id("plan-result")).to_contain_text("Routine target: 1 × 2 reps")


def test_assistant_and_small_screens(page: Page):
    register(page)
    page.get_by_label("Main").get_by_role("link", name="Ask").click()
    page.get_by_label("Your question").fill("my heels come up when I squat")
    page.keyboard.press("Enter")
    expect(page.get_by_test_id("answer").last).to_have_attribute("data-answer", "squat.mistakes")
    page.get_by_role("button", name="How do I make it easier?").click()
    expect(page.get_by_test_id("answer").last).to_have_attribute("data-answer", "squat.easier")
    shot(page, "08-assistant.png")
    page.get_by_label("Your question").fill("I have pain in my knee")
    page.keyboard.press("Enter")
    expect(page.get_by_test_id("answer").last).to_contain_text("doctor or physiotherapist")
    page.set_viewport_size({"width": 375, "height": 800})
    for path in ("train", "routines", "ask", "history", "progress", "account"):
        page.goto(f"{BASE}/{path}")
        expect(page.locator("h1")).to_be_visible()
        overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        assert overflow <= 1, f"/{path} is {overflow}px too wide on a phone"


def test_camera_refused_and_missing(page: Page):
    register(page)
    for error, message in (("NotAllowedError", "Camera permission was blocked"), ("NotFoundError", "No camera found")):
        page.goto(f"{BASE}/train?delegate=cpu")
        page.evaluate("(e) => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', e); }; }", error)
        page.get_by_test_id("start-camera").click()
        expect(page.get_by_role("alert")).to_contain_text(message, timeout=60_000)
        expect(page.get_by_test_id("start-camera")).to_be_enabled()   # it can be tried again


def test_camera_stops_at_once_and_video_stays_here(page: Page):
    sent = []
    page.on("request", lambda r: sent.append((r.method, r.url, r.headers.get("content-type", ""), len(r.post_data_buffer or b""))))
    register(page)
    page.goto(f"{BASE}/train?delegate=cpu")
    page.evaluate(SPY)
    page.get_by_test_id("start-camera").click()
    wait_for(page, lambda s: s["poseFrames"] >= 5, 90, "landmarks")
    assert page.evaluate(CAMERA_ON)
    page.get_by_test_id("stop-camera").click()
    assert not page.evaluate(CAMERA_ON), "Stop camera must switch the camera off"

    page.get_by_test_id("start-camera").click()
    page.get_by_test_id("start-session").click(timeout=60_000)
    wait_for(page, lambda s: s["reps"] >= 1, 150, "a rep")
    page.get_by_label("Main").get_by_role("link", name="History").click()   # leaving the page is enough
    page.wait_for_timeout(300)
    assert not page.evaluate(CAMERA_ON), "leaving Train must switch the camera off"
    print("stats", stats(page).get("poseFrames"))

    uploads = [r for r in sent if r[0] != "GET"]
    assert uploads, "the rep numbers are saved"
    for method, url, kind, size in uploads:
        assert url.startswith(f"{BASE}/api/"), url
        assert "json" in kind or size == 0, (url, kind)
        assert size < 20_000, f"{method} {url} sent {size} bytes: a picture would be that big, rep numbers are not"
    assert all(url.startswith((BASE, "data:", "blob:")) for _, url, _, _ in sent), "no request to another site"
