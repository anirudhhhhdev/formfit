"""Pages without an account, the installable app and narrow screens (A4, A17, B10)."""
import pytest
from conftest import BASE, HERE, shot, stats
from playwright.sync_api import Page, expect


def no_sideways_scroll(page: Page, where: str):
    over = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    assert over <= 1, f"{where}: {over}px wider than the screen"


def test_landing_to_demo_in_one_click(page: Page):
    page.goto(BASE)
    expect(page.get_by_role("heading", name="How it works")).to_be_visible()
    expect(page.get_by_text("Video never leaves your device.")).to_be_visible()
    page.wait_for_function("() => document.querySelector('.hero-shot img').naturalWidth > 0")
    shot(page, "00-landing.png")
    page.get_by_test_id("sign-up").click()
    expect(page.get_by_role("heading", name="Create account")).to_be_visible()
    page.go_back()
    page.get_by_test_id("try-demo").click()
    page.wait_for_url("**/progress")
    expect(page.get_by_test_id("demo-strip")).to_be_visible()
    page.goto(BASE)   # signed in: straight to the workout page
    page.wait_for_url("**/train")


def test_guest_analyses_the_sample_and_nothing_is_saved(page: Page):
    calls = []
    page.on("request", lambda r: "/api/" in r.url and calls.append((r.method, r.url)))
    page.goto(f"{BASE}/try?delegate=cpu")
    page.get_by_test_id("use-sample").click()
    page.get_by_test_id("analyse").click()
    expect(page.get_by_test_id("upload-result")).to_be_visible(timeout=120_000)
    assert stats(page)["reps"] == 4
    expect(page.get_by_test_id("save-upload")).to_have_count(0)
    assert [c for c in calls if c[0] != "GET"] == [], calls


def test_works_offline_after_the_first_visit_and_never_caches_api(page: Page):
    page.goto(BASE)
    page.evaluate("async () => { await navigator.serviceWorker.ready }")
    page.reload()   # now controlled by the service worker
    page.goto(f"{BASE}/try?delegate=cpu")
    page.get_by_test_id("use-sample").click()
    page.get_by_test_id("analyse").click()
    expect(page.get_by_test_id("upload-result")).to_be_visible(timeout=120_000)
    page.wait_for_timeout(1500)
    cached = page.evaluate("""async () => {
        const out = [];
        for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(new URL(r.url).pathname);
        return out;
    }""")
    assert any(p.endswith(".task") for p in cached) and any(p.endswith(".wasm") for p in cached), cached
    assert not [p for p in cached if p.startswith("/api")], cached
    page.context.set_offline(True)
    page.goto(f"{BASE}/try")
    expect(page.get_by_role("heading", name="Try it on a clip")).to_be_visible()
    page.context.set_offline(False)


@pytest.mark.parametrize("size", [(375, 740), (1440, 900)], ids=["phone", "desktop"])
def test_every_page_fits_and_has_names(page: Page, size):
    page.set_viewport_size({"width": size[0], "height": size[1]})
    problems = []

    def check(path: str):
        page.goto(BASE + path)
        page.wait_for_load_state("networkidle")
        no_sideways_scroll(page, path)
        # every control needs a name for screen readers, every page exactly one main heading
        problems.extend(page.evaluate("""(path) => {
            const bad = [];
            for (const el of document.querySelectorAll('a, button, input, select, img, summary')) {
                if (!el.checkVisibility()) continue;
                const label = el.labels && el.labels.length ? el.labels[0].innerText : '';
                const inner = [...el.querySelectorAll('[aria-label], img[alt]')].map((x) => x.ariaLabel || x.alt).join('');
                if (!(el.ariaLabel || el.title || el.alt || el.innerText || label || inner).trim()) bad.push(path + ': ' + el.outerHTML.slice(0, 100));
            }
            const h1 = [...document.querySelectorAll('h1')].filter((h) => h.checkVisibility()).length;
            if (h1 !== 1) bad.push(path + ': ' + h1 + ' h1 headings');
            return bad;
        }""", path))
        if size[0] < 400:
            page.screenshot(path=str(HERE / ".cache" / f"phone{path.replace('/', '-') if path != '/' else '-home'}.png"))
    for path in ("/", "/try", "/login", "/privacy", "/forgot-password", "/reset-password"):
        check(path)
    page.goto(BASE)
    page.get_by_test_id("try-demo").click()
    page.wait_for_url("**/progress")
    for path in ("/train", "/upload", "/history", "/progress", "/about", "/account"):
        check(path)
    page.goto(f"{BASE}/history")
    page.locator("table.sessions tbody tr a").first.click()
    page.wait_for_url("**/history/*")
    page.wait_for_load_state("networkidle")
    no_sideways_scroll(page, "session page")
    assert not problems, "\n".join(problems)


def test_accessibility_rules_and_keyboard(page: Page):
    """axe-core: colour contrast, names, roles, headings (WCAG 2 A and AA). Then: can the keyboard reach the main button?"""
    axe = (HERE.parent / "frontend/node_modules/axe-core/axe.min.js").read_text()
    problems = []

    def check(path: str):
        page.goto(BASE + path)
        page.wait_for_load_state("networkidle")
        page.evaluate(axe)
        for v in page.evaluate("async () => (await axe.run({runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']})).violations"):
            problems.extend(f"{path} {v['id']}: {n['html'][:110]} {n['any'][0]['message'][:150] if n['any'] else ''}" for n in v["nodes"])

    for path in ("/", "/try", "/login", "/login?new", "/privacy", "/forgot-password", "/reset-password#made-up-token"):
        check(path)
    page.goto(BASE)
    for _ in range(12):
        page.keyboard.press("Tab")
        if page.evaluate("() => document.activeElement.dataset.testid") == "try-demo":
            break
    else:
        problems.append("the demo button can't be reached with the Tab key")
    outline = page.evaluate("() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle + s.boxShadow; }")
    if outline == "nonenone":
        problems.append("the focused button has no visible focus ring")
    page.keyboard.press("Enter")
    page.wait_for_url("**/progress")
    for path in ("/progress", "/history", "/train", "/upload", "/about", "/account"):
        check(path)
    page.goto(f"{BASE}/history")
    page.locator("table.sessions tbody tr a").first.click()
    page.wait_for_url("**/history/*")
    check(page.url.removeprefix(BASE))
    assert not problems, "\n" + "\n".join(problems)
