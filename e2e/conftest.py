"""Shared fixtures and helpers for the end-to-end tests (see run_e2e.sh)."""
import os
import time
import uuid
from pathlib import Path

import pytest
from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:5175")
FAKE_CAM = os.environ.get("FAKE_CAM", str(ROOT / "e2e" / ".cache" / "squat.y4m"))
SAMPLE = ROOT / "samples" / "squat_demo.webm"
HERE = Path(__file__).resolve().parent
# screenshots replace the ones in docs/ only with UPDATE_SCREENSHOTS=1, so a test run leaves no diff
SHOTS = ROOT / "docs" / "screenshots" if os.environ.get("UPDATE_SCREENSHOTS") else HERE / ".cache" / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)


@pytest.fixture(scope="module")
def browser():
    assert Path(FAKE_CAM).exists(), f"fake camera file missing: {FAKE_CAM}"
    with sync_playwright() as p:
        # CHROMIUM_PATH: use an already installed Chromium when Playwright's own download is not available
        b = p.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM_PATH") or None, args=[
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            f"--use-file-for-fake-video-capture={FAKE_CAM}",
            "--enable-unsafe-swiftshader",
            "--use-angle=swiftshader",
            "--autoplay-policy=no-user-gesture-required",
        ])
        yield b
        b.close()


@pytest.fixture()
def page(browser):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, permissions=["camera"])
    pg = ctx.new_page()
    pg.on("console", lambda m: m.type in ("error",) and print("[console]", m.text))
    yield pg
    ctx.close()


def stats(page: Page) -> dict:
    return page.evaluate("() => window.__formfit || {frames: 0, poseFrames: 0, reps: 0}")


def shot(page: Page, name: str):
    """Screenshot with a normal-looking address instead of the random test account's."""
    page.evaluate("() => { const m = document.querySelector('.who-mail'); if (m && m.textContent.startsWith('e2e_')) m.textContent = 'maya@example.com' }")
    page.screenshot(path=str(SHOTS / name))


def wait_for(page: Page, cond, timeout_s: float, what: str):
    end = time.time() + timeout_s
    while time.time() < end:
        s = stats(page)
        if cond(s):
            return s
        page.wait_for_timeout(500)
    raise AssertionError(f"timed out waiting for {what}; last stats={stats(page)}")


def register(page: Page) -> str:
    email = f"e2e_{uuid.uuid4().hex[:8]}@example.com"
    page.goto(f"{BASE}/login")
    expect(page.get_by_role("heading", name="Sign in")).to_be_visible()
    page.get_by_role("button", name="New here? Create an account").click()
    page.get_by_label("Name").fill("Maya Iyer")
    page.get_by_label("Email").fill(email)
    page.get_by_label("Password").fill("secret123")
    page.get_by_role("button", name="Create account").click()
    expect(page.get_by_role("heading", name="Train")).to_be_visible()
    return email
