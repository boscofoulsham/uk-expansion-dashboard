"""Function tests for the dashboard. Run: python3 tests/test_dashboard.py [url]
Needs: pip install playwright (and a Chromium; set CHROME=/path/to/chrome if not bundled)."""
import asyncio, json, os, re, sys, urllib.request
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/'
CHROME = os.environ.get('CHROME')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))

async def new_page(browser, vp, mobile=False, block_feed=False):
    ctx = await browser.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile)
    if block_feed:
        await ctx.route('**/api.frankfurter.dev/**', lambda r: r.abort())
    pg = await ctx.new_page()
    errors = []
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    await pg.goto(URL, wait_until='load')
    await pg.wait_for_function("document.getElementById('feed-chip').className.indexOf('chip-wait') === -1", timeout=15000)
    return ctx, pg, errors

async def main():
    data = json.loads(urllib.request.urlopen(URL.rstrip('/') + '/data.json').read())
    by_iso = {c['iso']: c for c in data['countries']}
    async with async_playwright() as p:
        kw = dict(executable_path=CHROME) if CHROME else {}
        b = await p.chromium.launch(args=['--no-sandbox'], **kw)

        # 1. desktop load, live feed, layout
        ctx, pg, errors = await new_page(b, {'width': 1440, 'height': 900})
        check('desktop: no console errors', not errors, '; '.join(errors))
        chip = await pg.inner_text('#feed-chip')
        cls = await pg.get_attribute('#feed-chip', 'class')
        check('live feed: chip shows live ECB rates', 'chip-live' in cls and chip.startswith('ECB rates'), f'{cls} | {chip}')
        upd = await pg.inner_text('#updated')
        check('live feed: updated time is HH:MM', re.fullmatch(r'\d\d:\d\d', upd), upd)
        live_note = await pg.evaluate("__dash.data.countries.find(c => c.iso === 'US').metrics.fx_vol.source_name")
        check('live feed: FX metrics come from live source', 'live' in live_note, live_note)
        dims = await pg.evaluate('({sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight})')
        check('desktop: no scroll at 1440x900', dims['sw'] <= 1440 and dims['sh'] <= 900, str(dims))
        rows = await pg.locator('.row').count()
        check('ranking: 20 rows', rows == 20, str(rows))
        # nothing clipped: every row and tile fully inside the viewport
        clipped = await pg.evaluate("""[...document.querySelectorAll('.row, .tile, .hero, .foot p')].filter(e => {const r = e.getBoundingClientRect(); return r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5}).length""")
        check('desktop: no element past the viewport', clipped == 0, str(clipped))
        overflow = await pg.evaluate("""[...document.querySelectorAll('.tile')].filter(t => t.scrollHeight > t.clientHeight + 1).length""")
        check('desktop: no tile content overflowing', overflow == 0, str(overflow))
        heroes = await pg.inner_text('#hero-head')
        behind = await pg.inner_text('#behind')
        check('hero: states what the data shows, no recommendation', 'Launch' not in heroes + behind and 'leads' in heroes, heroes)
        leads = await pg.locator('.lead').count()
        check('hero: one leader per factor', leads == 4, str(leads))

        # 2. hover shows the right numbers for every country
        bad = []
        for iso, c in by_iso.items():
            await pg.hover(f'.row[data-iso="{iso}"]')
            name = await pg.inner_text('#d-name')
            text = await pg.inner_text('#tiles')
            m = c['metrics']
            expect = [m['household_spend']['display'], m['vat_rate']['display'], m['uk_exports']['display'], m['duty_fashion']['display'], m['reg_threshold']['display']]
            fxv = await pg.evaluate(f"__dash.data.countries.find(c => c.iso === '{iso}').metrics.fx_vol.display")
            expect.append(fxv)
            missing = [e for e in expect if e not in text]
            if name != c['name'] or missing:
                bad.append(f'{iso}: name={name} missing={missing}')
        check('hover: breakdown shows the right country and numbers (20/20)', not bad, '; '.join(bad))
        links = await pg.evaluate("[...document.querySelectorAll('#tiles a')].map(a => a.href)")
        check('hover: every source link is http(s)', links and all(l.startswith('http') for l in links), f'{len(links)} links')

        # 3. pinning: click pins, hovering elsewhere only previews, leaving returns to the pin
        await pg.click('.row[data-iso="IE"]')
        await pg.hover('.row[data-iso="JP"]')
        prev = await pg.inner_text('#d-name')
        await pg.mouse.move(5, 5)
        after = await pg.inner_text('#d-name')
        check('pin: hover previews another country', prev == 'Japan', prev)
        check('pin: leaving the list returns to the pinned country', after == 'Ireland', after)

        # 4. toggle changes the ranking and keeps the pin
        s_order = await pg.evaluate("[...document.querySelectorAll('.row')].map(r => r.dataset.iso)")
        await pg.click('button[data-mode="scale"]')
        await pg.mouse.move(5, 5)
        e_order = await pg.evaluate("[...document.querySelectorAll('.row')].map(r => r.dataset.iso)")
        check('toggle: ranking changes between starting out and at scale', s_order != e_order, f'{s_order[:5]} vs {e_order[:5]}')
        check('toggle: pinned country survives the toggle', (await pg.inner_text('#d-name')) == 'Ireland', '')
        checked = await pg.get_attribute('button[data-mode="scale"]', 'aria-checked')
        check('toggle: pill state updates', checked == 'true', checked)
        await pg.click('#unpin')
        check('pin: clear returns to the top-scored market', (await pg.inner_text('#d-name')) == 'United States', await pg.inner_text('#d-name'))
        await ctx.close()

        # 4. offline fallback
        ctx, pg, errors = await new_page(b, {'width': 1440, 'height': 900}, block_feed=True)
        chip = await pg.inner_text('#feed-chip')
        asof = await pg.inner_text('#updated-wrap')
        check('offline: falls back to the ECB snapshot and says so', 'offline' in chip and asof.startswith('rates as of'), f'{chip} | {asof}')
        rows = await pg.locator('.row').count()
        check('offline: ranking still renders', rows == 20, str(rows))
        real_errors = [e for e in errors if 'frankfurter' not in e and 'ERR_FAILED' not in e]
        check('offline: no errors besides the blocked feed', not real_errors, '; '.join(real_errors))
        await ctx.close()

        # 5. phone
        ctx, pg, errors = await new_page(b, {'width': 390, 'height': 844}, mobile=True)
        dims = await pg.evaluate('({sw: document.documentElement.scrollWidth})')
        check('phone: no horizontal scroll at 390px', dims['sw'] <= 390, str(dims))
        check('phone: no console errors', not errors, '; '.join(errors))
        await pg.tap('.row[data-iso="DE"]')
        await pg.mouse.wheel(0, -2000); await pg.wait_for_timeout(600)
        check('phone: tapped country stays shown after scrolling', (await pg.inner_text('#d-name')) == 'Germany', await pg.inner_text('#d-name'))
        await ctx.close()
        await b.close()

    w = max(len(r[0]) for r in results)
    for name, ok, detail in results:
        print(f"{'PASS' if ok else 'FAIL'}  {name.ljust(w)}  {detail if not ok else ''}")
    n_ok = sum(r[1] for r in results)
    print(f'\n{n_ok}/{len(results)} passed')
    sys.exit(0 if n_ok == len(results) else 1)

asyncio.run(main())
