// Set A / Set B + hit tracker checks (v8 transition picks). Run: node scripts/test-sets.js
// User complaint: "90% same numbers". Set A stays the honest best-chance
// set; Set B is a fresh rotation (variety only, lower chance). The hit
// tracker is walk-forward: no look-ahead.
"use strict";
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
const M = require(path.join(root, "js/model.js"));
const seed = require(path.join(root, "js/seed.js")).SEED_SPINS;
let pass = 0, fail = 0;
function check(name, cond) { cond ? pass++ : (fail++, console.log("FAIL:", name)); }
function nums(picks) { return picks.map(r => r.number); }

const pred = M.predict(seed);

// --- Set A unchanged: top 7 + backup, honest coverage ---
check("set A has 7 picks", pred.setA.picks.length === 7);
check("set A equals recommended",
  JSON.stringify(nums(pred.setA.picks)) === JSON.stringify(nums(pred.recommended)));
check("set A backup kept", pred.setA.backup.number === pred.backup.number);
check("set A coverage is sum of probs",
  Math.abs(pred.setA.coverage -
    pred.setA.picks.reduce((s, r) => s + r.prob, 0)) < 1e-12);

// --- Set B: 7 different numbers, none from Set A, lower coverage ---
check("set B has 7 picks", pred.setB.picks.length === 7);
check("set B excludes set A",
  nums(pred.setB.picks).every(n => !nums(pred.setA.picks).includes(n)));
check("set B numbers unique", new Set(nums(pred.setB.picks)).size === 7);
check("set B coverage honest sum",
  Math.abs(pred.setB.coverage -
    pred.setB.picks.reduce((s, r) => s + r.prob, 0)) < 1e-12);
check("set B coverage lower than set A", pred.setB.coverage < pred.setA.coverage);
check("set B picks are valid numbers",
  nums(pred.setB.picks).every(n => M.isValidNumber(n)));

// --- Freshness: a number missing 20+ spins is favoured over an
// equally likely number seen just now ---
// 11 and 16 have equal base prob (69/1000). Make 16 just-seen and
// 11 unseen in last 20+, with 16 kept out of Set A by construction:
// heavy middle history pushes Set A to 12-15/13/14 area; check scores
// directly through freshRotation with equal probs.
const probs = M.BASE_PROB.slice();
const hist = [];
for (let i = 0; i < 30; i++) hist.push(13);
hist.push(16); // 16 just seen, 11 never seen
const rot = M.freshRotation(hist, probs, [12, 13, 14, 15, 9, 17, 10]);
check("fresh number beats just-seen twin",
  nums(rot.picks).includes(11) && !nums(rot.picks).includes(16));

// --- Hit tracker: walk-forward, no look-ahead ---
const few = M.hitTracker([13, 14, 12, 15, 11]);
check("tracker empty before 11 results",
  few.evaluated === 0 && few.last === null);
const hits = M.hitTracker(seed);
check("tracker evaluates last 30", hits.evaluated === 30);
check("tracker hits within bounds",
  hits.setAHits >= 0 && hits.setAHits <= 30 &&
  hits.setBHits >= 0 && hits.setBHits <= 30);
check("tracker last is newest result",
  hits.last.number === seed[seed.length - 1]);
// Recompute last by hand: sets from history before the final result.
const beforeLast = M.predict(seed.slice(0, -1));
check("tracker last A matches manual walk-forward",
  hits.last.setAHit === nums(beforeLast.setA.picks).includes(seed[seed.length - 1]));
check("tracker last B matches manual walk-forward",
  hits.last.setBHit === nums(beforeLast.setB.picks).includes(seed[seed.length - 1]));
// A and B are disjoint, so one result can never hit both.
check("last cannot hit both sets", !(hits.last.setAHit && hits.last.setBHit));
// Longer window: Set A (higher coverage) must lead on seed history.
const long = M.hitTracker(seed, { window: 156 });
check("long window evaluates all", long.evaluated === 156);
check("set A leads over long window", long.setAHits > long.setBHits);

// --- UI labels + honest line ---
check("set A label", app.includes("Set A — After "));
check("set B label", app.includes("Set B — Fresh rotation"));
check("honest line", app.includes(
  "Set A follows what came after your last "));
check("hit banner", app.includes("Last result") && app.includes("Set A:"));
check("stats record", app.includes("Set A / Set B record") &&
  app.includes("of last"));

console.log(pass + " pass / " + fail + " fail");
process.exit(fail ? 1 : 0);
