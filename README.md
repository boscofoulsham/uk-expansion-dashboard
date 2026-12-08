# Where should a UK brand sell next?

A one-screen dashboard that ranks 20 e-commerce markets for a UK direct-to-consumer brand and ends in one recommendation. Exchange rates load live from the European Central Bank each time the page opens. Every other number is a dated snapshot with its source one hover away.

**Live:** https://boscofoulsham.github.io/uk-expansion-dashboard/

![The dashboard at 1440 by 900 pixels](screenshot.png)

## What it shows

- **The answer:** the black card names the two markets to launch in next and why, with the numbers behind each, and the main risk to watch.
- **The ranking:** each bar is split into the four factors, so you can see why a market sits where it does. The arrows show how far a market moves when you switch product type.
- **The breakdown:** hover or tap any country to see every input, its year and a link to its source. "est." marks an industry or derived figure, and "median" marks a missing figure scored at the median.
- **One toggle:** fashion (a cotton T-shirt, HS 6109.10) or electronics (wireless headphones, HS 8518.30). It changes the duty each market charges and so the ranking.

## Method

Four factors, each scored 0 to 100 across the 20 markets (min-max), weighted equally.

| Factor | Inputs (weight within factor) | Source |
|---|---|---|
| Market size | Online buying power: household spending × share of adults who bought online in the last 12 months, log scale (75%). Share of recent online buyers who bought from sellers abroad (25%) | World Bank (2024); Eurostat isoc_ec_ib20 (2025), OECD ICT usage (US 2023, Canada 2022, Japan and Korea 2025), IMDA (Singapore 2024); Eurostat isoc_ec_ibos (2023) |
| Low tax burden | Standard VAT or GST rate, lower is better (50%). Sales a UK seller can make before it must register, log scale (50%) | European Commission, national tax authorities, Tax Foundation (US average sales tax) |
| Low cost to sell | Duty payable on a £75 parcel of UK-origin goods, including the EU's flat €3 per item duty on low-value parcels and extra US tariffs (40%). 12-month GBP volatility from daily ECB rates, live (30%). Share of online spend paid by card (30%) | National tariff schedules and customs authorities; ECB; Worldpay Global Payments Report 2026 |
| UK demand | UK goods exports to the market in 2025, excluding precious metals, log scale | ONS, trade in goods country-by-commodity exports |

Assumptions you should know:

- Duties assume the goods meet UK rules of origin. Each breakdown also shows the rate a brand pays if it doesn't (for example, if it manufactures in Asia).
- Australia and New Zealand publish no comparable official figure for the share of adults who buy online, and Austria is not covered by the payments report. These are scored at the median of the other markets and labelled.
- UK exports to the Netherlands and Belgium include goods passing through Rotterdam and Antwerp, so they overstate local demand.
- Sales tax in the US varies by state; the dashboard uses the average combined state and local rate.

## How it was built

Built in one evening by AI agents working from my [shared memory system](https://github.com/boscofoulsham/mcp-commonplace), which held the brief and every decision I'd made, with separate eval loops for data, design, function and copy:

1. **Collect.** Four agents ran in parallel, one per factor, each required to give a source URL for every number. Official sources came first: ECB, Eurostat, OECD, World Bank, ONS, customs authorities and tax authorities.
2. **Verify data.** Separate agents that never saw the collection re-checked all 300 shown numbers against their sources and recomputed every score and rank from the published method. 289 verified first time. 10 were corrected: nine rounding slips and one wrong duty rate, Korea's rate on headphones, which is 0% under the WTO IT Agreement, not 8%. The corrected values were then re-checked. One figure couldn't be confirmed at a primary source and is labelled "est.". Recomputed ranks match the page exactly for both product types.
3. **Design.** Screenshots at 1440 by 900 and 390 by 844 pixels were scored by a fresh agent each round against a rubric: the 10-second test, hierarchy, clipping and contrast. Seven rounds took it from 8/8/9/6/7 to 8/8/9/7/7. Every text colour pair measures at least 5.6:1 contrast, above the WCAG AA minimum of 4.5:1. A script checks all 20 markets in both modes at six screen sizes for clipped or cut-off text.
4. **Function.** 20 Playwright tests in [`tests/test_dashboard.py`](tests/test_dashboard.py) cover console errors, the live feed and its offline fallback, the hover numbers for all 20 markets, the toggle, and no scrolling at 1440 by 900 or on a phone. All pass.
5. **Copy.** A fresh agent checked each round for British English, no dashes, plain wording and a number behind every claim. It caught one real error, "lightest tax" for Switzerland when Canada's 5% GST is lower, which is now fixed.

## Quick start

```bash
git clone https://github.com/boscofoulsham/uk-expansion-dashboard
cd uk-expansion-dashboard
python3 -m http.server 8765      # then open http://localhost:8765
pip install playwright && python3 -m playwright install chromium
python3 tests/test_dashboard.py http://localhost:8765/
```

It's a static site with no build step: `index.html`, `style.css`, `app.js` and `data.json`. The live rates come from the ECB's euro reference rates through the [Frankfurter API](https://frankfurter.dev), which allows browser requests. If the feed is unreachable, the page falls back to the ECB snapshot stored in `data.json` and says so.

## Data dates

The snapshot was taken on 8 December 2026. ONS trade data is the release of 12 November 2026, and its next release, due on 11 December 2026, may revise it. The rules on tax and duty are those in force on 8 December 2026. They change often, so check them before acting on them.
