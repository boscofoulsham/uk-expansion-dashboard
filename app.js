/* UK expansion dashboard: scoring, live ECB FX feed, rendering. No framework. */
(() => {
  'use strict';

  const FEED_TIMEOUT_MS = 7000;
  const FEED_BASE = 'https://api.frankfurter.dev/v1';
  const FEED_PAGE = 'https://frankfurter.dev';
  const ECB_PAGE = 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html';

  const PRODUCT = 'fashion'; // duties shown for a cotton T-shirt, HS 6109.10
  const state = { data: null, mode: 'start', pinned: null, preview: null, feed: 'loading', feedInfo: null, fxChg: {} };
  const shown = () => state.preview || state.pinned || (state.rows && state.rows[0].iso);
  const $ = (id) => document.getElementById(id);

  // ---------- formatting ----------
  const nf = (v, d = 0) => Number(v).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmt = {
    pct: (v, d = 0) => `${nf(v, d)}%`,
    gbp: (v) => `£${nf(v)}`,
    gbpbn: (v) => `£${nf(v, 1)}bn`,
    usdbn: (v) => v >= 1000 ? `$${nf(v / 1000, 1)}tn` : `$${nf(v)}bn`,
  };

  // ---------- scoring ----------
  // Each part: metric key ("{p}" replaced by product), direction (+1 higher is better), log scale flag, weight within factor.
  function metricValue(c, key) {
    const m = c.metrics[key];
    return m && typeof m.value === 'number' ? m.value : null;
  }

  function scoreAll(mode) {
    const d = state.data;
    const countries = d.countries;
    const factorScores = {};
    countries.forEach((c) => (factorScores[c.iso] = {}));

    d.factors.forEach((f) => {
      const raw = {};
      countries.forEach((c) => (raw[c.iso] = 0));
      f.parts.forEach((p) => {
        const w = typeof p.weight === 'object' ? p.weight[mode] : p.weight;
        if (!w) return;
        const key = p.metric;
        const vals = countries.map((c) => {
          let v = metricValue(c, key);
          if (v === null) return null;
          if (p.log) v = Math.log10(v + (p.log_offset || 0));
          return v;
        });
        const present = vals.filter((v) => v !== null);
        const min = Math.min(...present), max = Math.max(...present);
        countries.forEach((c, i) => {
          let v = vals[i];
          let s = max === min ? 50 : ((v - min) / (max - min)) * 100;
          if (p.dir < 0) s = 100 - s;
          raw[c.iso] += s * w;
        });
      });
      countries.forEach((c) => (factorScores[c.iso][f.key] = raw[c.iso]));
    });

    const rows = countries.map((c) => {
      const fs = factorScores[c.iso];
      const total = d.factors.reduce((a, f) => a + fs[f.key] * f.weight, 0);
      return { iso: c.iso, name: c.name, fs, total };
    });
    rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    rows.forEach((r, i) => (r.rank = i + 1));
    // factor ranks
    d.factors.forEach((f) => {
      const s = [...rows].sort((a, b) => b.fs[f.key] - a.fs[f.key]);
      s.forEach((r, i) => (r[`rank_${f.key}`] = i + 1));
    });
    return rows;
  }

  // ---------- facts shown per factor tile ----------
  function factList(c, fkey) {
    const m = c.metrics;
    const out = [];
    const add = (label, key, extra) => { if (m[key]) out.push({ label, m: m[key], text: m[key].imputed ? 'No data, median used' : m[key].display, ...extra }); };
    if (fkey === 'size') {
      add(`Adults buying online${m.online_share.imputed ? '' : ', ' + m.online_share.as_of}`, 'online_share');
      add('Household spend, 2024', 'household_spend');
      add(`Bought from abroad${m.cross_border.imputed ? '' : ', ' + m.cross_border.as_of}`, 'cross_border');
    } else if (fkey === 'tax') {
      add(['US', 'CA'].includes(c.iso) ? 'Sales tax' : 'VAT or GST', 'vat_rate');
      add('Register above', 'reg_threshold', state.mode === 'scale' ? { note: 'not scored' } : {});
    } else if (fkey === 'cost') {
      add('Duty, UK-made T-shirts', 'duty_fashion');
      add('Base rate (MFN)', 'duty_mfn_fashion');
      add(`GBP/${c.currency} volatility, 12 months`, 'fx_vol');
      add(`Online spend by card${m.card_share.imputed ? '' : ', 2025'}`, 'card_share');
      add('Local payment method', 'payments');
    } else if (fkey === 'demand') {
      add('UK exports, 2025', 'uk_exports');
      add('Change on 2024', 'uk_exports_chg');
      add('UK exports per resident, 2025', 'uk_exports_pc');
    }
    return out;
  }

  // ---------- rendering ----------
  function render() {
    const d = state.data;
    const mode = state.mode;
    const other = mode === 'start' ? 'scale' : 'start';
    const rows = scoreAll(mode);
    const otherRank = Object.fromEntries(scoreAll(other).map((r) => [r.iso, r.rank]));
    state.rows = rows;

    $('toggle-note').textContent = d.modes[mode].note;
    $('legend').innerHTML = d.factors.map((f) => `<li><i style="background:var(--${f.key})"></i>${f.legend || f.label}</li>`).join('') +
      `<li class="legend-chip">▲▼ places vs ${d.modes[mode].other}</li>`;

    $('ranking').innerHTML = rows.map((r) => {
      const dlt = otherRank[r.iso] - r.rank;
      const cls = dlt > 0 ? 'up' : dlt < 0 ? 'down' : 'flat';
      const dtxt = dlt > 0 ? `▲ ${dlt}` : dlt < 0 ? `▼ ${-dlt}` : 'same';
      const dtitle = dlt === 0 ? `Same place ${d.modes[mode].other}` : `${Math.abs(dlt)} place${Math.abs(dlt) > 1 ? 's' : ''} ${dlt > 0 ? 'higher' : 'lower'} than ${d.modes[mode].other}`;
      const segs = d.factors.map((f) => {
        const contrib = r.fs[f.key] * f.weight;
        return contrib < 1.5 ? '' : `<span style="flex-grow:${contrib.toFixed(2)};background:var(--${f.key})" title="${f.label}: ${Math.round(r.fs[f.key])}/100"></span>`;
      }).join('') + `<span style="flex-grow:${(100 - r.total).toFixed(2)};background:transparent"></span>`;
      return `<li class="row${r.iso === state.pinned ? ' pinned' : ''}" data-iso="${r.iso}" tabindex="0" aria-current="${r.iso === shown()}"
        aria-label="${r.rank}. ${r.name}, score ${Math.round(r.total)} out of 100">
        <span class="pos">${r.rank}</span>
        <span class="name">${r.name}</span>
        <span class="bar" aria-hidden="true">${segs}</span>
        <span class="total">${Math.round(r.total)}</span>
        <span class="delta ${cls}" title="${dtitle}">${dtxt}</span>
      </li>`;
    }).join('');

    renderHero(rows, mode);
    renderDetail();
  }

  function theName(c) { return c.article ? `the ${c.name_short || c.name}` : (c.name_short || c.name); }
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const taxWord = (c) => ['US', 'CA'].includes(c.iso) ? 'sales tax' : c.iso === 'JP' ? 'consumption tax' : ['CA', 'AU', 'NZ', 'SG'].includes(c.iso) ? 'GST' : 'VAT';
  const rateOf = (c) => c.metrics.vat_rate.display.replace(' avg', '').replace(' GST', '');

  // What the data shows: the leader on each factor, with its numbers. No recommendation.
  function renderHero(rows, mode) {
    const d = state.data;
    const byIso = Object.fromEntries(d.countries.map((c) => [c.iso, c]));
    const leader = {};
    d.factors.forEach((f) => { leader[f.key] = [...rows].sort((a, b) => b.fs[f.key] - a.fs[f.key])[0]; });
    const role = { size: 'is the biggest market', tax: 'scores best on tax', cost: 'scores best on cost to sell', demand: 'is the biggest buyer of UK goods' };
    const groups = [];
    d.factors.forEach((f) => {
      const iso = leader[f.key].iso;
      const g = groups.find((x) => x.iso === iso);
      g ? g.keys.push(f.key) : groups.push({ iso, keys: [f.key] });
    });
    const list = (xs) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
    const runnerUp = (k) => [...rows].sort((a, b) => b.fs[k] - a.fs[k])[1];
    const near = (k) => { const ru = runnerUp(k); return Math.round(ru.fs[k]) === Math.round(leader[k].fs[k]) ? `, just ahead of ${theName(byIso[ru.iso])}` : ''; };
    const clause = (g) => {
      const parts = g.keys.map((k) => role[k] + near(k));
      const tidy = parts.map((p, i) => (i > 0 && p.startsWith('is ') && parts[i - 1].startsWith('is ') ? p.slice(3) : p));
      return `${theName(byIso[g.iso])} ${list(tidy)}`;
    };
    $('hero-kicker').textContent = `What the data shows for a UK fashion brand ${d.modes[mode].kicker}`;
    $('hero-head').textContent = groups.length === 1 ? `${cap(theName(byIso[groups[0].iso]))} leads on all four factors.` : 'No market leads on all four factors.';
    $('behind').innerHTML = cap(groups.map(clause).join('; ')) + '.';
    const fact = (k, C) => {
      const m = C.metrics;
      if (k === 'size') return `households spent ${m.household_spend.display} in 2024`;
      if (k === 'tax') return mode === 'scale' || !(m.reg_threshold.value > 0)
        ? `${rateOf(C)} ${taxWord(C)}${['US', 'CA'].includes(C.iso) ? ' on average' : ''}, the lowest of the 20`
        : `${rateOf(C)} ${taxWord(C)}, no registration until ${m.reg_threshold.display.replace(' per state', '')} a year`;
      if (k === 'cost') return `${m.duty_fashion.display} duty on UK-made T‑shirts, GBP/${C.currency} 12-month volatility ${m.fx_vol.display}`;
      return `bought ${m.uk_exports.display} of UK goods in 2025, ${m.uk_exports_chg.value >= 0 ? 'up' : 'down'} ${nf(Math.abs(m.uk_exports_chg.value), 0)}% on 2024`;
    };
    $('picks').innerHTML = d.factors.map((f) => {
      const C = byIso[leader[f.key].iso];
      return `<div class="lead"><p class="lead-f"><i style="background:var(--${f.key})"></i>${f.label}</p>
        <p class="lead-c">${C.name_short || C.name} <span>${Math.round(leader[f.key].fs[f.key])}<small>/100</small></span></p>
        <p class="lead-x">${cap(fact(f.key, C))}</p></div>`;
    }).join('');
    const chg = state.fxChg;
    if (chg.USD !== undefined) {
      const mv = (cur, sym) => `${sym}${nf(chg[cur + '_rate'], 2)} (${chg[cur] >= 0 ? 'up' : 'down'} ${nf(Math.abs(chg[cur]), 1)}% in 12 months)`;
      $('fxline').innerHTML = `<b>${state.feed === 'live' ? 'Live' : 'Snapshot'}, ECB ${niceDate(chg.date)}:</b> £1 buys ${mv('USD', 'US$')} and ${mv('EUR', '€')}.`;
    }
  }

  function tip(m) {
    return (m.source_name || '') + (m.as_of && m.as_of !== 'n/a' ? ', ' + niceAsOf(m.as_of) : '') + (m.public_note ? '. ' + m.public_note : '');
  }
  function srcLink(m) {
    if (!m.source_url) return '';
    const label = m.source_short || 'source';
    return `<a href="${m.source_url}" target="_blank" rel="noopener" title="${escapeAttr(m.source_name + (m.as_of ? ', ' + niceAsOf(m.as_of) : '') + (m.public_note ? '. ' + m.public_note : ''))}">${label}</a>`;
  }
  function niceAsOf(a) { return String(a).replace(/(\d{4})-(\d{2})-(\d{2})/g, (_, y, mo, d) => niceDate(`${y}-${mo}-${d}`) + ' ' + y).replace(/^(\d{4})-(\d{2})$/, (_, y, mo) => new Date(Date.UTC(+y, +mo - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })); }
  function escapeAttr(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }

  function renderDetail() {
    const d = state.data;
    const iso = shown();
    const r = state.rows.find((x) => x.iso === iso);
    const c = d.countries.find((x) => x.iso === iso);
    $('d-name').textContent = c.name;
    const pinNote = state.pinned === iso ? `<span class="pin-note">Pinned · <button type="button" class="linkbtn" id="unpin">clear</button></span>` : `<span class="pin-hint">${canHover() ? 'Click' : 'Tap'} a country to pin it</span>`;
    $('d-rank').innerHTML = `${pinNote}<span>Rank ${r.rank} of 20 · ${Math.round(r.total)}/100 overall</span>`;
    document.querySelectorAll('.row').forEach((el) => { el.setAttribute('aria-current', el.dataset.iso === iso); el.classList.toggle('pinned', el.dataset.iso === state.pinned); });
    const un = $('unpin'); if (un) un.addEventListener('click', () => { state.pinned = null; renderDetail(); });
    $('tiles').innerHTML = d.factors.map((f) => {
      const facts = factList(c, f.key).map((x) => {
        const est = x.m.status === 'estimate' && !x.m.imputed ? `<span class="est" title="From an industry source or derived by us, not an official statistic.">est.</span>` : '';
        const val = x.m.source_url ? `<a href="${x.m.source_url}" target="_blank" rel="noopener" title="${escapeAttr(tip(x.m))}">${x.text}</a>` : `<span title="${escapeAttr(tip(x.m))}">${x.text}</span>`;
        return `<li${x.note ? ' class="off"' : ''}><span>${x.label}</span><span class="v">${x.note ? `<span class="ns">${x.note}</span>` : ''}${val}${est}</span></li>`;
      }).join('');
      return `<div class="tile" data-f="${f.key}">
        <div class="tile-top"><span class="tile-name" title="${escapeAttr('Weights: ' + (typeof f.why === 'object' ? f.why[state.mode] : f.why))}"><i style="background:var(--${f.key})"></i>${f.label}</span><span class="tile-rank">#${r['rank_' + f.key]} of 20</span></div>
        <div class="tile-score">${Math.round(r.fs[f.key])}<small>/100</small></div>
        <ul class="facts">${facts}</ul>
        <p class="tile-why">Sources: ${[...new Set(factList(c, f.key).map((x) => x.m.source_short).filter((t) => t && t !== 'source'))].join(', ')}</p>
      </div>`;
    }).join('');
  }

  // ---------- live feed ----------
  function withTimeout(url) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), FEED_TIMEOUT_MS);
    return fetch(url, { signal: ctl.signal, cache: 'no-store' }).finally(() => clearTimeout(t));
  }

  function applyFx(rates, series, asOf, live) {
    const d = state.data;
    const symbols = d.fx.currencies;
    // volatility from series: { date: {CUR: rate} }
    const dates = Object.keys(series).sort();
    const vol = {}, chg = {};
    symbols.forEach((cur) => {
      const s = dates.map((dt) => series[dt][cur]).filter((v) => typeof v === 'number');
      const rets = [];
      for (let i = 1; i < s.length; i++) rets.push(Math.log(s[i] / s[i - 1]));
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
      vol[cur] = sd * Math.sqrt(252) * 100;
      chg[cur] = (s[s.length - 1] / s[0] - 1) * 100;
    });
    state.fxChg = { USD: chg.USD, EUR: chg.EUR, USD_rate: rates.USD, EUR_rate: rates.EUR, date: asOf };
    d.countries.forEach((c) => {
      const cur = c.currency;
      const m = c.metrics.fx_vol;
      m.value = Math.round(vol[cur] * 100) / 100;
      m.display = fmt.pct(vol[cur], 1);
      const rate = rates[cur];
      const r = rate >= 100 ? nf(rate, 0) : nf(rate, rate >= 10 ? 2 : 4);
      m.public_note = `£1 = ${r} ${cur} on ${niceDate(asOf)} ${asOf.slice(0, 4)}; GBP ${chg[cur] >= 0 ? 'up' : 'down'} ${nf(Math.abs(chg[cur]), 1)}% on a year earlier. Annualised standard deviation of daily changes over ${dates.length} ECB fixing days.`;
      m.as_of = `12 months to ${niceDate(asOf)} ${asOf.slice(0, 4)}`;
      if (live) { m.source_name = 'ECB euro reference rates, live via the Frankfurter API'; m.source_url = `${FEED_BASE}/latest?base=GBP`; }
    });
  }

  async function loadFeed() {
    const d = state.data;
    state.feed = 'loading';
    setFeedChip();
    const syms = d.fx.currencies.filter((c) => c !== 'GBP').join(',');
    const start = new Date(Date.now() - 366 * 864e5).toISOString().slice(0, 10);
    try {
      const [latest, hist] = await Promise.all([
        withTimeout(`${FEED_BASE}/latest?base=GBP&symbols=${syms}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
        withTimeout(`${FEED_BASE}/${start}..?base=GBP&symbols=${syms}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      ]);
      if (!latest.rates || !hist.rates || Object.keys(hist.rates).length < 150) throw new Error('incomplete feed');
      const series = { ...hist.rates, [latest.date]: latest.rates };
      applyFx(latest.rates, series, latest.date, true);
      state.feed = 'live';
      state.feedInfo = { date: latest.date, fetched: new Date() };
    } catch (e) {
      applyFx(d.fx.snapshot.latest, d.fx.snapshot.series, d.fx.snapshot.date, false);
      state.feed = 'snapshot';
      state.feedInfo = { date: d.fx.snapshot.date, fetched: null, error: String(e && e.message || e) };
    }
    setFeedChip();
    render();
  }

  function londonTime(dt) {
    return dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  }
  function niceDate(iso) {
    const [y, m, dd] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  function setFeedChip() {
    const chip = $('feed-chip');
    const line = $('feed-line');
    if (state.feed === 'loading') {
      chip.className = 'chip chip-wait'; chip.textContent = 'Loading rates';
      return;
    }
    if (state.feed === 'live') {
      $('fx-note').textContent = 'Exchange rates are the ECB\'s latest daily rates, fetched live';
      chip.className = 'chip chip-live'; chip.textContent = `ECB rates, ${niceDate(state.feedInfo.date)} ${state.feedInfo.date.slice(0, 4)}`;
      line.innerHTML = `live from the <a href="${ECB_PAGE}" target="_blank" rel="noopener">ECB</a>, ONS, OECD, Eurostat, World Bank and tax authorities`;
      $('updated-wrap').innerHTML = `updated <time id="updated" datetime="${state.feedInfo.fetched.toISOString()}">${londonTime(state.feedInfo.fetched)}</time> UK time`;
    } else {
      chip.className = 'chip chip-snap'; chip.textContent = 'Live feed offline';
      $('fx-note').textContent = `Exchange rates are the ${niceDate(state.feedInfo.date)} ${state.feedInfo.date.slice(0, 4)} ECB snapshot`;
      line.innerHTML = `from the <a href="${ECB_PAGE}" target="_blank" rel="noopener">ECB</a> (last snapshot), ONS, OECD, Eurostat, World Bank and tax authorities`;
      $('updated-wrap').textContent = `rates as of ${state.data.fx.snapshot.time_label}`;
    }
  }

  // ---------- events ----------
  // Hover (mouse only) previews a country; click or tap pins it until another click or "clear".
  const canHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  function setPreview(iso) { if (state.preview === iso) return; state.preview = iso; renderDetail(); }

  function bind() {
    document.querySelectorAll('.toggle button').forEach((b) => b.addEventListener('click', () => {
      state.mode = b.dataset.mode;
      document.querySelectorAll('.toggle button').forEach((x) => x.setAttribute('aria-checked', x === b));
      render();
    }));
    const ol = $('ranking');
    ol.addEventListener('mouseover', (e) => { if (!canHover()) return; const li = e.target.closest('.row'); if (li) setPreview(li.dataset.iso); });
    ol.addEventListener('mouseleave', () => setPreview(null));
    ol.addEventListener('click', (e) => {
      const li = e.target.closest('.row'); if (!li) return;
      state.pinned = li.dataset.iso; state.preview = null; renderDetail();
      if (window.matchMedia('(max-width: 1100px)').matches) $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    ol.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const li = e.target.closest('.row'); if (!li) return;
      e.preventDefault(); state.pinned = li.dataset.iso; renderDetail();
    });
    ol.addEventListener('focusin', (e) => { const li = e.target.closest('.row'); if (li && canHover()) setPreview(li.dataset.iso); });
    ol.addEventListener('focusout', () => setPreview(null));
    $('refresh').addEventListener('click', loadFeed);
  }

  // Keep the one-screen layout on shorter laptop windows by scaling the page, rather than clipping or scrolling.
  function fitToScreen() {
    const page = document.querySelector('.page');
    const desktop = window.matchMedia('(min-width: 1101px) and (min-height: 720px)').matches;
    const z = desktop ? Math.min(1, window.innerHeight / 900) : 1;
    page.style.zoom = z === 1 ? '' : String(z);
    page.style.height = desktop && z < 1 ? `${window.innerHeight / z}px` : '';
  }

  async function init() {
    fitToScreen();
    window.addEventListener('resize', fitToScreen);
    const res = await fetch('data.json', { cache: 'no-store' });
    state.data = await res.json();
    bind();
    // render immediately from the snapshot so the page is readable even before the feed answers
    applyFx(state.data.fx.snapshot.latest, state.data.fx.snapshot.series, state.data.fx.snapshot.date, false);
    render();
    loadFeed();
  }

  window.__dash = state; // exposed for tests
  init().catch((e) => { console.error(e); $('hero-head').textContent = 'Data failed to load. Reload the page.'; });
})();
