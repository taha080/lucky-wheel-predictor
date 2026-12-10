// v9 lift-ranked transition picks. Run: node scripts/test-transition.js
// User complaint: same 7 numbers every bet. Picks must now respond to
// the last result: what followed it across the full history.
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

// followCounts: exact counts on a known sequence
const fc = M.followCounts([10, 14, 10, 12, 10, 14, 9], 10);
check("follow total", fc.total === 3);
check("follow counts", fc.counts[14] === 2 && fc.counts[12] === 1);
const pc = M.pairFollowCounts([9, 10, 14, 9, 10, 12, 9, 10, 14], 9, 10);
check("pair total", pc.total === 3 && pc.counts[14] === 2 && pc.counts[12] === 1);

// prediction exposes transition reasoning
const pred = M.predict(seed);
check("transition last = newest result", pred.transition.last === seed[seed.length - 1]);
check("topFollows present with counts",
  pred.transition.topFollows.length > 0 &&
  pred.transition.topFollows.every(r => r.count > 0));
check("follow total matches history",
  pred.transition.follow.total ===
    M.followCounts(seed, seed[seed.length - 1]).total);
check("probs sum to 1",
  Math.abs(pred.probs.reduce((a, b) => a + b, 0) - 1) < 1e-9);
check("set A still 7 + backup",
  pred.setA.picks.length === 7 && pred.backup != null);
check("set B still disjoint",
  nums(pred.setB.picks).every(n => !nums(pred.setA.picks).includes(n)));

// picks visibly change with the last number
const sets = new Set();
for (let L = 0; L < 28; L++) {
  const s = seed.slice(); s[s.length - 1] = L;
  sets.add(nums(M.predict(s).setA.picks).sort((a, b) => a - b).join(","));
}
check("many distinct sets across last numbers (v9 lift)", sets.size >= 18);
const s10 = seed.slice(); s10[s10.length - 1] = 10;
check("last=10 changes picks vs last=16",
  JSON.stringify(nums(M.predict(s10).setA.picks)) !==
  JSON.stringify(nums(pred.setA.picks)));

// walk-forward sanity on seed: transition blend not worse than static
function top7(p) {
  return p.map((v, n) => [v, n]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, 7).map(x => x[1]);
}
let transHits = 0, staticHits = 0, evals = 0;
for (let i = 50; i < seed.length; i++) {
  const hist = seed.slice(0, i);
  if (nums(M.predict(hist).setA.picks).includes(seed[i])) transHits++;
  const base = M.blendedProbabilities(hist, { halfLife: 25, priorStrength: 50 });
  if (top7(base).includes(seed[i])) staticHits++;
  evals++;
}
console.log("seed walk-forward from 50: transition", transHits + "/" + evals,
  "static", staticHits + "/" + evals);
// Honest: lift picks trade hit rate for variation (owner requirement).
// They must stay in a sane band, not collapse.
check("lift picks sane band on seed backtest", transHits >= staticHits - 10);

// app shows the reasoning line + honest label
check("based-on line in app", app.includes("came together") && app.includes("came most often"));
check("no-guarantee label", app.includes("no guarantee"));
check("version v10 in app", app.includes('APP_VERSION = "v10"'));
// exact last-3 sequence search
const tf = M.sequenceFollowCounts([9,10,16,17,9,10,16,11,9,10,12], [9,10,16]);
check("triple follow counts", tf.total === 2 && tf.counts[17] === 1 && tf.counts[11] === 1);
const tp = M.predict(seed, { contextTail: [9, 10, 16] });
check("transition exposes last3/triple/pairs",
  tp.transition.last3.join() === "9,10,16" && tp.transition.triple &&
  tp.transition.pairAB && tp.transition.pair);
// contextTail: tapped last results drive the picks even when the
// saved tail is different
const ctxA = nums(M.predict(seed, { contextTail: [9, 10] }).setA.picks);
const ctxB = nums(M.predict(seed, { contextTail: [9, 4] }).setA.picks);
check("contextTail changes picks", JSON.stringify(ctxA) !== JSON.stringify(ctxB));
check("contextTail last honoured",
  M.predict(seed, { contextTail: [9, 10] }).transition.last === 10);
// examples must differ meaningfully (overlap <= 5 of 7)
function overlap(a, b) { return a.filter(n => b.includes(n)).length; }
const ex = [10, 16, 4].map(L => nums(M.predict(seed.concat([L])).setA.picks));
check("last 10/16/4 examples differ meaningfully",
  overlap(ex[0], ex[1]) <= 5 && overlap(ex[0], ex[2]) <= 5 &&
  overlap(ex[1], ex[2]) <= 5);

console.log(`test-transition: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
