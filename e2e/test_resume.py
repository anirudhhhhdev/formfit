"""B1: a reload in the middle of a workout, or a dead server at the end of it, loses nothing."""
from conftest import BASE, register, stats, wait_for
from playwright.sync_api import Page, expect


def start_squats(page: Page, reps: int) -> int:
    page.goto(f"{BASE}/train?delegate=cpu")
    page.get_by_test_id("ex-squat").click()
    page.get_by_test_id("start-camera").click()
    wait_for(page, lambda s: s["poseFrames"] >= 5, 90, "landmarks from the fake camera")
    page.get_by_test_id("start-session").click()
    return wait_for(page, lambda s: s["reps"] >= reps, 150, f"{reps} squat rep(s)")["reps"]


def test_reload_mid_session_keeps_the_reps(page: Page):
    register(page)
    before = start_squats(page, 1)
    page.wait_for_timeout(500)
    page.reload()

    expect(page.get_by_test_id("resume-card")).to_be_visible(timeout=20_000)
    saved = int(page.get_by_test_id("resume-reps").inner_text())
    assert saved >= before

    # carry on: the counter continues from the saved reps instead of starting at zero
    page.get_by_test_id("resume").click()
    expect(page.get_by_test_id("finish")).to_be_visible(timeout=60_000)
    assert int(page.get_by_test_id("total-reps").inner_text()) >= saved
    wait_for(page, lambda s: s["reps"] > saved, 150, "one more rep after resuming")
    page.get_by_test_id("finish").click()
    page.wait_for_url("**/history/*", timeout=30_000)
    assert int(page.get_by_test_id("detail-reps").inner_text()) > saved


def test_workout_ends_offline_and_uploads_later(page: Page):
    register(page)
    page.goto(f"{BASE}/train?delegate=cpu")
    page.wait_for_load_state("networkidle")
    # the API is unreachable for the whole workout, as with a server that never wakes up
    page.route("**/api/sessions**", lambda r: r.abort())
    start_squats_without_reload(page)
    page.get_by_test_id("finish").click()
    expect(page.get_by_test_id("saved-later")).to_contain_text("saved on this device", timeout=20_000)
    done = stats(page)["reps"]

    page.unroute("**/api/sessions**")
    expect(page.get_by_test_id("saved-later")).to_contain_text("has been uploaded", timeout=70_000)
    page.get_by_role("link", name="See the results").click()
    assert int(page.get_by_test_id("detail-reps").inner_text()) >= max(1, done)


def start_squats_without_reload(page: Page):
    page.get_by_test_id("ex-squat").click()
    page.get_by_test_id("start-camera").click()
    wait_for(page, lambda s: s["poseFrames"] >= 5, 90, "landmarks from the fake camera")
    page.get_by_test_id("start-session").click()
    wait_for(page, lambda s: s["reps"] >= 1, 150, "a squat rep")
