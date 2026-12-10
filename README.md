# Lucky Wheel Predictor

Smart picks for Chamet's **Lucky 28** (Lucky Wheel) game — Senior, Advanced
and Basic modes — from your own saved spin history.

**Live:** https://taha080.github.io/lucky-wheel-predictor/

> **Private app — owner access only.** The live link opens a locked screen;
> prediction, stats, history and log-spin are visible only after the owner
> signs in (same Supabase account as Lucky Race Predictor). There is no
> public/demo mode. Note: the repo is public so GitHub Pages can host it,
> which means the source code itself is viewable — the lock protects use
> of the app and the owner's cloud data (row level security), not the code.
> True code secrecy would need a private repo with different hosting.

## The game

Each round produces one number, **0–27** (the sum of three digits 0–9), and the
same result applies to all three modes:

- **Basic** — Small (0–13) or Big (14–27). Exactly 50/50.
- **Advanced** — bet on a colour group:
  Red {0,1,26,27} ×125.0 · Orange {2,3,24,25} ×31.3 · Pink {4,5,22,23} ×13.9 ·
  Dark Blue {6,7,20,21} ×7.8 · Sky Blue {8,9,18,19} ×5.0 ·
  Green {10,11,16,17} ×3.8 · Grey {12,13,14,15} ×3.4
- **Senior** — pick individual numbers 0–27.

Because the number is a sum of three digits, probabilities follow a bell
curve: **13 and 14 are most likely (7.5% each), 0 and 27 rarest (0.1% each)**.
The Advanced multipliers are essentially exactly fair under this curve
(group probability × multiplier ≈ 100%).

## Features

- **Senior picks, two sets (v9 last-3 history search, v10 sliding flow)** — tap the last 3 numbers, RUN; after that each bet needs only 1 new tap + RUN (sequence grows in-session, refresh resets Step 1, saved history untouched):
  **Set A — After <last result>** (full history searched for the exact
  last-3 sequence, its pairs, and the last number alone; ranked by lift —
  how often each number followed vs how often it comes overall — so picks
  genuinely change with the last 3; backup pick, coverage, and a plain-words
  reasoning line shown) and
  **Set B — Fresh
  rotation** (next-best 7 numbers outside Set A, weighted toward numbers not
  seen in the last ~20 results). Set B is variety only — its coverage is
  honestly lower, and rotating numbers does not change the odds.
- **Hit tracker** — after each result, Step 2 shows whether the previous
  Set A / Set B hit it; Stats keeps a walk-forward record ("Set A hit X of
  last 30"), each past result checked against the sets shown before it.
- **Advanced colour ranking** — each colour's probability, multiplier and
  expected return.
- **Basic lean** — Small/Big and Odd/Even percentages.
- **One-tap logging** — colour-coded 0–27 grid, duplicate-tap guard, honest
  cloud-save errors (never a fake "saved").
- **Seeded history** — 166 past results (dictated 10 Dec 2026), clearly
  marked `seed`, applied once after the owner signs in so predictions work
  immediately. One-tap re-import on the Log Spin tab.
- **Bulk import** — paste past results (oldest first) to add history fast.
- **Stats** — frequency vs bell-curve expectation, hot/cold, gap since last
  seen, Small/Big and Odd/Even streaks, last-50 strip.
- **History** — full list, CSV export, undo/delete your own spins.
- **Owner lock + cloud sync** — only the owner account (config
  `ADMIN_EMAILS` or `profiles.is_admin`) can open the app; everyone else
  sees a locked sign-in screen. Spins sync to Supabase and are permanent
  and private per user (row level security). If the cloud table does not
  exist yet, the owner's spins save on-device with one-tap sync afterwards.
- **PWA** — installable, offline app shell.

## How the prediction works

Percentages blend three things:

1. **Transitions (45%)** — across the full history, what came after the
   last result (smoothed toward the bell curve so rare numbers never look
   certain).
2. **Pair transitions (20%)** — what came after the last pair of results.
3. **Base blend (35%)** — the game's true bell curve (50 pseudo-spins)
   mixed with your logged history, recency-weighted (newest spin weight
   1.0, halving every 25 spins).

So the picks change whenever the last result changes. Seed-history
walk-forward backtest (166 spins, from spin 50): transition set hit
58/116 (50.0%) vs 52/116 (44.8%) for the old static set — a small sample,
not proof of an edge. **Honest limit:** every spin is independent — past
results do not change the next spin, and no predictor can guarantee a win.

## Tech stack

- Vanilla HTML/CSS/JavaScript, phone-first, no build step
- GitHub Pages hosting
- Supabase (Postgres + Auth + RLS) for cloud spins — see `sql/wheel-spins.sql`
- Pure model logic in `js/model.js`, shared by the app and Node tests

## Run locally / tests

Open `index.html` in a browser, or serve the folder with any static server.

```bash
node scripts/test-wheel.js   # model tests
node scripts/test-seed.js    # seeded-history tests
node scripts/test-lock.js    # owner-lock tests
node scripts/test-clarity.js # simple-labels / refresh tests
node scripts/test-flow.js    # Step 1 sliding-flow (3, then +1 per bet) tests
node scripts/test-sets.js    # Set A / Set B + hit tracker tests
node scripts/test-transition.js # v9 last-3 lift picks tests
```

## Cloud setup (one time)

Run `sql/wheel-spins.sql` once in the Supabase SQL editor (project
`alqqhzbgcodgdbbcrinm`). Until then the app saves spins on the device and
offers one-tap sync from the Account tab.
