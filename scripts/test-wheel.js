// Lucky Wheel Predictor — model tests. Run: node scripts/test-wheel.js
"use strict";
const M = require("../js/model.js");

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; }
  else { fail++; console.log("FAIL:", name); }
}
function approx(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-9); }

// Bell curve
check("SUM_WAYS sums to 1000", M.SUM_WAYS.reduce((a, b) => a + b, 0) === 1000);
check("28 numbers", M.BASE_PROB.length === 28);
check("P(13)=7.5%", approx(M.BASE_PROB[13], 0.075));
check("P(14)=7.5%", approx(M.BASE_PROB[14], 0.075));
check("P(0)=0.1%", approx(M.BASE_PROB[0], 0.001));
check("P(27)=0.1%", approx(M.BASE_PROB[27], 0.001));
check("curve symmetric", M.BASE_PROB.every((p, n) => approx(p, M.BASE_PROB[27 - n])));
check("probs sum to 1", approx(M.BASE_PROB.reduce((a, b) => a + b, 0), 1));

// Colour groups cover 0-27 exactly once
const covered = M.COLOR_GROUPS.flatMap(g => g.numbers).sort((a, b) => a - b);
check("colours cover 0-27 once", covered.length === 28 && covered.every((n, i) => n === i));
check("7 colour groups", M.COLOR_GROUPS.length === 7);

// Multipliers essentially fair under the curve (prob x mult ~= 1)
M.COLOR_GROUPS.forEach(g => {
  const p = g.numbers.reduce((s, n) => s + M.BASE_PROB[n], 0);
  check(g.name + " multiplier ~fair (" + (p * g.multiplier).toFixed(3) + ")",
        Math.abs(p * g.multiplier - 1) < 0.01);
});

// Basic / odd-even
check("Small is 0-13", M.isSmall(0) && M.isSmall(13) && !M.isSmall(14) && !M.isSmall(27));
check("Small prob exactly 50%", approx(
  M.BASE_PROB.filter((_, n) => M.isSmall(n)).reduce((a, b) => a + b, 0), 0.5));
check("Odd prob exactly 50%", approx(
  M.BASE_PROB.filter((_, n) => M.isOdd(n)).reduce((a, b) => a + b, 0), 0.5));

// Blending: no history = base curve
const p0 = M.blendedProbabilities([]);
check("empty history = base curve", p0.every((p, n) => approx(p, M.BASE_PROB[n])));

// Blending: many 13s pushes 13 up, probs still sum to 1, never 100%
const many13 = new Array(200).fill(13);
const p1 = M.blendedProbabilities(many13);
// 200 spins of 13: recency weight totals ~36, so posterior ~= 0.46.
check("history lifts frequent number", p1[13] > 0.4 && p1[13] < 1);
check("blended probs sum to 1", approx(p1.reduce((a, b) => a + b, 0), 1, 1e-9));

// Recency: same count, recent occurrence weighs more than old
const recentHot = [...new Array(49).fill(14), 5];
const oldHot = [5, ...new Array(49).fill(14)];
check("recent spin weighs more than old",
  M.blendedProbabilities(recentHot)[5] > M.blendedProbabilities(oldHot)[5]);

// Predict bundle
const few = M.predict([12, 13, 14]);
check("not ready under 10 spins", few.ready === false);
const hist = [11, 6, 14, 14, 15, 13, 15, 7, 2, 9, 20, 8];
const pred = M.predict(hist);
check("ready at 10+ spins", pred.ready === true);
check("7 recommended numbers", pred.recommended.length === 7);
check("backup exists and differs", pred.backup &&
  !pred.recommended.some(r => r.number === pred.backup.number));
check("recommended sorted by lift score desc", pred.recommended.every((r, i, a) =>
  i === 0 || a[i - 1].score >= r.score));
check("coverage = sum of recommended", approx(pred.coverage,
  pred.recommended.reduce((s, r) => s + r.prob, 0)));
check("coverage sane (30-70%)", pred.coverage > 0.3 && pred.coverage < 0.7);
check("no prob is 100%", pred.ranked.every(r => r.prob < 1 && r.prob > 0));
check("small+big = 1", approx(pred.smallProb + pred.bigProb, 1));
check("odd+even = 1", approx(pred.oddProb + pred.evenProb, 1));
check("7 colours ranked", pred.colors.length === 7 &&
  pred.colors.every((c, i, a) => i === 0 || a[i - 1].prob >= c.prob));

// With no history bias, top picks are the curve centre
const centre = M.predict(new Array(10).fill(13));
check("centre numbers lead", [12, 13, 14, 15].includes(centre.recommended[0].number));

// Stats
const st = M.stats(hist);
check("stats total", st.total === 12);
check("count of 14 is 2", st.perNumber[14].count === 2);
check("expected uses base prob", approx(st.perNumber[13].expected, 0.075 * 12));
check("gap: last spin age 0", st.perNumber[8].gap === 0);
check("gap: never seen is null", st.perNumber[27].gap === null);
check("small+big counts", st.smallCount + st.bigCount === 12);
check("odd+even counts", st.oddCount + st.evenCount === 12);
const streakHist = [1, 2, 15, 16, 17, 3, 4, 5];
const st2 = M.stats(streakHist);
check("current small streak 3", st2.streaks.small.current === 3);
check("longest big streak 3", st2.streaks.big.longest === 3);
check("last50 capped", M.stats(new Array(80).fill(13)).last50.length === 50);

// Bulk parse
const bulk = M.parseBulk("11 6,14\n14 15;13 abc 28 -1 7");
check("bulk numbers parsed in order",
  JSON.stringify(bulk.numbers) === JSON.stringify([11, 6, 14, 14, 15, 13, 7]));
check("bulk invalid reported", bulk.invalid.length === 3);
check("bulk empty", M.parseBulk("").numbers.length === 0);
check("bulk keeps duplicates", M.parseBulk("14 14 14").numbers.length === 3);

console.log(pass + " pass / " + fail + " fail");
process.exit(fail ? 1 : 0);
