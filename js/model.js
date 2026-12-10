// Lucky Wheel Predictor — pure model logic (no DOM, no network).
// Loaded in the browser as window.WheelModel and in Node tests via
// module.exports, so the exact code the app runs is what gets tested.
//
// Game: Chamet "Lucky 28" (Lucky Wheel). Each round one number 0-27.
// The number is the sum of three digits 0-9, so probabilities follow a
// bell curve: 13 and 14 are most likely (7.5% each), 0 and 27 rarest
// (0.1% each). The Advanced-mode colour multipliers are essentially
// exactly fair under this curve (group probability x multiplier = ~100%).
//
// v9 (10 Dec 2026): lift-ranked transition picks — v8's raw-count
// blend pinned the same centre numbers every bet in real use.
// v8 (user request, 10 Dec 2026): transition-based suggestions. The
// picks now respond to the LAST result: across the full history we
// count what came after that number (and after the last pair), and
// blend that follow-frequency with the base curve. Backtest on the
// 166-spin seed history (walk-forward, from spin 50): transition blend
// hit 48.3% vs 44.8% for the old static set; from spin 80: 45.3% vs
// 44.2%. Small sample — not proof of an edge.
// Honest limits: every spin is independent. This is history-pattern
// based only; it cannot predict a random spin and never guarantees
// a win.

(function (root) {
  "use strict";

  // Ways to make each sum with three digits 0-9 (total 1000).
  var SUM_WAYS = [
    1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 63, 69, 73, 75,
    75, 73, 69, 63, 55, 45, 36, 28, 21, 15, 10, 6, 3, 1
  ];
  var BASE_PROB = SUM_WAYS.map(function (w) { return w / 1000; });

  // Advanced mode colour groups (confirmed from the game screen).
  var COLOR_GROUPS = [
    { name: "Red",       hex: "#e53935", numbers: [0, 1, 26, 27],    multiplier: 125.0 },
    { name: "Orange",    hex: "#fb8c00", numbers: [2, 3, 24, 25],    multiplier: 31.3 },
    { name: "Pink",      hex: "#ec407a", numbers: [4, 5, 22, 23],    multiplier: 13.9 },
    { name: "Dark Blue", hex: "#1e40c9", numbers: [6, 7, 20, 21],    multiplier: 7.8 },
    { name: "Sky Blue",  hex: "#29b6f6", numbers: [8, 9, 18, 19],    multiplier: 5.0 },
    { name: "Green",     hex: "#43a047", numbers: [10, 11, 16, 17],  multiplier: 3.8 },
    { name: "Grey",      hex: "#9e9e9e", numbers: [12, 13, 14, 15],  multiplier: 3.4 }
  ];

  var NUMBER_COLOR = {};
  COLOR_GROUPS.forEach(function (g) {
    g.numbers.forEach(function (n) { NUMBER_COLOR[n] = g; });
  });

  var MIN_SPINS_FOR_PREDICTION = 10;
  var RECOMMENDED_COUNT = 7; // Senior picks shown (user asked 6-7)

  function isValidNumber(n) {
    return Number.isInteger(n) && n >= 0 && n <= 27;
  }
  function isSmall(n) { return n <= 13; } // Basic: Small 0-13, Big 14-27
  function isOdd(n) { return n % 2 === 1; }

  // spins: array of numbers, OLDEST first.
  // Recency-weighted posterior: base curve counts as `priorStrength`
  // pseudo-spins; each real spin adds weight 0.5^(age/halfLife), newest
  // age 0. With few spins the curve dominates; with hundreds, the real
  // wheel's own behaviour takes over.
  function blendedProbabilities(spins, opts) {
    opts = opts || {};
    var halfLife = opts.halfLife || 25;
    var priorStrength = opts.priorStrength || 50;
    var weighted = new Array(28).fill(0);
    var totalWeight = 0;
    for (var i = 0; i < spins.length; i++) {
      var n = spins[i];
      if (!isValidNumber(n)) continue;
      var age = spins.length - 1 - i;
      var w = Math.pow(0.5, age / halfLife);
      weighted[n] += w;
      totalWeight += w;
    }
    var probs = new Array(28);
    for (var k = 0; k < 28; k++) {
      probs[k] = (BASE_PROB[k] * priorStrength + weighted[k]) /
                 (priorStrength + totalWeight);
    }
    return probs;
  }

  // ---- v8 transition logic ----
  // What followed a given number across the full history?
  // spins OLDEST first. Returns counts per next-number + how many
  // times `after` appeared with a following result.
  function followCounts(spins, after) {
    var counts = new Array(28).fill(0);
    var total = 0;
    for (var i = 0; i < spins.length - 1; i++) {
      if (spins[i] === after && isValidNumber(spins[i + 1])) {
        counts[spins[i + 1]]++;
        total++;
      }
    }
    return { counts: counts, total: total };
  }

  // What followed the pair (a then b)? Same idea, one step deeper —
  // this is the "what came before" context the owner asked for.
  function pairFollowCounts(spins, a, b) {
    var counts = new Array(28).fill(0);
    var total = 0;
    for (var i = 0; i < spins.length - 2; i++) {
      if (spins[i] === a && spins[i + 1] === b &&
          isValidNumber(spins[i + 2])) {
        counts[spins[i + 2]]++;
        total++;
      }
    }
    return { counts: counts, total: total };
  }

  // What followed an exact sequence (e.g. the last 3 numbers)?
  function sequenceFollowCounts(spins, seq) {
    var counts = new Array(28).fill(0);
    var total = 0;
    for (var i = 0; i + seq.length < spins.length; i++) {
      var ok = true;
      for (var j = 0; j < seq.length; j++) {
        if (spins[i + j] !== seq[j]) { ok = false; break; }
      }
      if (ok && isValidNumber(spins[i + seq.length])) {
        counts[spins[i + seq.length]]++;
        total++;
      }
    }
    return { counts: counts, total: total };
  }

  // Smoothed follow-probabilities: raw counts pulled toward the bell
  // curve by `alpha` pseudo-spins so rare numbers never look certain.
  function smoothed(counts, total, alpha) {
    var out = new Array(28);
    for (var n = 0; n < 28; n++) {
      out[n] = (counts[n] + alpha * BASE_PROB[n]) / (total + alpha);
    }
    return out;
  }

  // Blend weights (backtested on seed history, see header):
  // 35% recency-blended base + 45% after-last-number transitions
  // + 20% after-last-pair transitions (pair weight folds into the
  // other two when the pair never appeared before).
  var TRANSITION_WEIGHT = 0.45;
  var PAIR_WEIGHT = 0.20;
  var TRANSITION_ALPHA = 20;
  var PAIR_ALPHA = 10;

  function transitionProbabilities(spins, baseProbs, contextTail) {
    var valid = spins.filter(isValidNumber);
    if (valid.length < 2) {
      return { probs: baseProbs.slice(), last: valid.length ? valid[0] : null,
               follow: null, pair: null, topFollows: [] };
    }
    // v9: the results the user just tapped in Step 1 are the true
    // "last results" context, even if saved history's tail differs
    // (e.g. Reader import order). Follow counts still come from the
    // FULL saved history.
    var ctx = (contextTail || []).filter(isValidNumber);
    var last = ctx.length ? ctx[ctx.length - 1] : valid[valid.length - 1];
    var follow = followCounts(valid, last);
    var trans = smoothed(follow.counts, follow.total, TRANSITION_ALPHA);
    var pair = null, pairProbs = null;
    if (valid.length >= 3) {
      var a = ctx.length >= 2 ? ctx[ctx.length - 2]
        : ctx.length === 1 ? valid[valid.length - 1]
        : valid[valid.length - 2];
      var pf = pairFollowCounts(valid, a, last);
      pair = { before: a, counts: pf.counts, total: pf.total };
      if (pf.total > 0) {
        pairProbs = smoothed(pf.counts, pf.total, PAIR_ALPHA);
      }
    }
    var probs = new Array(28);
    for (var n = 0; n < 28; n++) {
      probs[n] = pairProbs
        ? (1 - TRANSITION_WEIGHT - PAIR_WEIGHT) * baseProbs[n] +
          TRANSITION_WEIGHT * trans[n] + PAIR_WEIGHT * pairProbs[n]
        : (1 - TRANSITION_WEIGHT - 0.10) * baseProbs[n] +
          (TRANSITION_WEIGHT + 0.10) * trans[n];
    }
    var topFollows = follow.counts
      .map(function (c, n) {
        var rate = follow.total ? c / follow.total : 0;
        return { number: n, count: c, lift: rate / BASE_PROB[n] };
      })
      .filter(function (r) { return r.count > 0; })
      .sort(function (x, y) {
        return y.lift - x.lift || y.count - x.count || x.number - y.number;
      })
      .slice(0, 5);
    // v9 owner spec: exact last-3 sequence, its pairs, then single.
    var tail = ctx.length >= 3 ? ctx.slice(-3)
      : valid.concat(ctx).slice(-3);
    var triple = tail.length === 3
      ? { seq: tail, counts: sequenceFollowCounts(valid, tail).counts,
          total: sequenceFollowCounts(valid, tail).total }
      : null;
    var pairAB = tail.length === 3
      ? { seq: tail.slice(0, 2),
          counts: sequenceFollowCounts(valid, tail.slice(0, 2)).counts,
          total: sequenceFollowCounts(valid, tail.slice(0, 2)).total }
      : null;
    function followers(f) {
      if (!f) return [];
      return f.counts.map(function (c, n) { return { number: n, count: c }; })
        .filter(function (r) { return r.count > 0; })
        .sort(function (x, y) { return y.count - x.count || x.number - y.number; });
    }
    return { probs: probs, last: last, follow: follow, pair: pair,
             topFollows: topFollows, last3: tail, triple: triple,
             pairAB: pairAB, tripleFollowers: followers(triple),
             pairFollowers: followers(pair), pairABFollowers: followers(pairAB) };
  }

  var FRESH_WINDOW = 20; // Set B favours numbers not seen in last ~20

  // Set B — "Fresh rotation": the next-best numbers OUTSIDE Set A,
  // weighted toward numbers not seen in the last ~20 results, so the
  // user gets a genuinely different set to look at. Honest limit: this
  // is variety only. Set B's real chance (its coverage) is LOWER than
  // Set A's, and rotating numbers does not change the odds of any spin.
  function freshRotation(spins, probs, exclude) {
    var lastSeenAge = new Array(28).fill(null);
    spins.forEach(function (n, i) {
      if (isValidNumber(n)) lastSeenAge[n] = spins.length - 1 - i;
    });
    var scored = [];
    for (var n = 0; n < 28; n++) {
      if (exclude.indexOf(n) !== -1) continue;
      var age = lastSeenAge[n] === null ? FRESH_WINDOW : lastSeenAge[n];
      // Freshness factor: just seen = 0.7, not seen in 20+ = 1.8.
      var factor = 0.7 + Math.min(age, FRESH_WINDOW) / FRESH_WINDOW * 1.1;
      scored.push({ number: n, prob: probs[n], score: probs[n] * factor,
                    gap: lastSeenAge[n] });
    }
    scored.sort(function (a, b) {
      return b.score - a.score || b.prob - a.prob || a.number - b.number;
    });
    // Display in honest probability order (percentages read top-down).
    var picks = scored.slice(0, RECOMMENDED_COUNT)
      .sort(function (a, b) { return b.prob - a.prob || a.number - b.number; });
    return {
      picks: picks,
      coverage: picks.reduce(function (s, r) { return s + r.prob; }, 0)
    };
  }

  // v9 lift ranking (user complaint 10 Dec: v8 gave the same centre
  // numbers every bet). Raw follow counts always favour centre
  // numbers, so picks are ranked by LIFT: how often a number followed
  // the last result vs how often it comes overall, smoothed and
  // capped so rare numbers cannot hijack the set. The bell curve
  // keeps only a 0.6-power voice — enough to stay sane, too weak to
  // pin the picks. score = base^0.6 * followLift^0.5 * pairLift^0.25.
  // Distinct Set A across last numbers 0-27: 20/28 on the 166 seed,
  // 28/28 on a simulated 1,766 history (v8: 17 and 21, and in real
  // use the centre set barely moved). Walk-forward hit rate is
  // LOWER than static centre picks (seed 48% vs 53% from spin 50;
  // simulated 1,766: ~47% vs ~51%) — variation is what the owner
  // asked for; it is not an edge and the app copy says so.
  var LIFT_BASE_POWER = 0.6;
  var LIFT_FOLLOW_POWER = 0.5;
  var LIFT_PAIR_POWER = 0.25;
  var LIFT_PAIR_AB_POWER = 0.1;
  var LIFT_TRIPLE_POWER = 0.6;
  var LIFT_TRIPLE_ALPHA = 2;
  var LIFT_TRIPLE_CAP = 6;
  var LIFT_ALPHA = 20;
  var LIFT_PAIR_ALPHA = 5;
  var LIFT_CAP = 4;

  function liftScore(n, follow, pair, pairAB, triple) {
    var score = Math.pow(BASE_PROB[n], LIFT_BASE_POWER);
    var lift = 1, pairLift = 1;
    if (follow && follow.total > 0) {
      var rate = (follow.counts[n] + LIFT_ALPHA * BASE_PROB[n]) /
                 (follow.total + LIFT_ALPHA);
      lift = Math.min(rate / BASE_PROB[n], LIFT_CAP);
      score *= Math.pow(lift, LIFT_FOLLOW_POWER);
    }
    if (pair && pair.total > 0) {
      var prate = (pair.counts[n] + LIFT_PAIR_ALPHA * BASE_PROB[n]) /
                  (pair.total + LIFT_PAIR_ALPHA);
      pairLift = Math.min(prate / BASE_PROB[n], LIFT_CAP);
      score *= Math.pow(pairLift, LIFT_PAIR_POWER);
    }
    if (pairAB && pairAB.total > 0) {
      var abRate = (pairAB.counts[n] + LIFT_PAIR_ALPHA * BASE_PROB[n]) /
                   (pairAB.total + LIFT_PAIR_ALPHA);
      score *= Math.pow(Math.min(abRate / BASE_PROB[n], LIFT_CAP),
                        LIFT_PAIR_AB_POWER);
    }
    if (triple && triple.total > 0) {
      var tRate = (triple.counts[n] + LIFT_TRIPLE_ALPHA * BASE_PROB[n]) /
                  (triple.total + LIFT_TRIPLE_ALPHA);
      score *= Math.pow(Math.min(tRate / BASE_PROB[n], LIFT_TRIPLE_CAP),
                        LIFT_TRIPLE_POWER);
    }
    return { score: score, lift: lift, pairLift: pairLift };
  }

  // Full prediction bundle for the Predict tab.
  // opts.contextTail: results just tapped in Step 1 (oldest first);
  // their last number/pair drive the transition context.
  function predict(spins, opts) {
    opts = opts || {};
    var baseProbs = blendedProbabilities(spins, opts);
    var transition = transitionProbabilities(spins, baseProbs,
                                             opts.contextTail);
    var probs = transition.probs;
    var ranked = probs
      .map(function (p, n) {
        var ls = liftScore(n, transition.follow, transition.pair,
                           transition.pairAB, transition.triple);
        return { number: n, prob: p, score: ls.score, lift: ls.lift,
                 pairLift: ls.pairLift,
                 followCount: transition.follow
                   ? transition.follow.counts[n] : 0 };
      })
      .sort(function (a, b) { return b.score - a.score || a.number - b.number; });

    var recommended = ranked.slice(0, RECOMMENDED_COUNT);
    var backup = ranked[RECOMMENDED_COUNT];
    var coverage = recommended.reduce(function (s, r) { return s + r.prob; }, 0);
    var setB = freshRotation(spins, probs,
      recommended.map(function (r) { return r.number; }));

    var colors = COLOR_GROUPS.map(function (g) {
      var p = g.numbers.reduce(function (s, n) { return s + probs[n]; }, 0);
      return {
        name: g.name, hex: g.hex, numbers: g.numbers.slice(),
        multiplier: g.multiplier, prob: p,
        expectedReturn: p * g.multiplier // 1.00 = exactly fair
      };
    }).sort(function (a, b) { return b.prob - a.prob; });

    var smallProb = 0, oddProb = 0;
    for (var n = 0; n < 28; n++) {
      if (isSmall(n)) smallProb += probs[n];
      if (isOdd(n)) oddProb += probs[n];
    }

    return {
      spinCount: spins.length,
      ready: spins.length >= MIN_SPINS_FOR_PREDICTION,
      probs: probs,
      baseProbs: baseProbs,
      transition: transition,
      ranked: ranked,
      recommended: recommended,
      backup: backup,
      coverage: coverage,
      setA: { picks: recommended, backup: backup, coverage: coverage },
      setB: setB,
      colors: colors,
      smallProb: smallProb,
      bigProb: 1 - smallProb,
      oddProb: oddProb,
      evenProb: 1 - oddProb
    };
  }

  // Hit tracker (walk-forward): for each of the last `window` results,
  // rebuild the sets from history BEFORE that result and check whether
  // the result was in Set A / Set B. No look-ahead — exactly what the
  // app would have shown at the time. spins OLDEST first.
  function hitTracker(spins, opts) {
    opts = opts || {};
    var windowSize = opts.window || 30;
    var valid = spins.filter(isValidNumber);
    var start = Math.max(MIN_SPINS_FOR_PREDICTION, valid.length - windowSize);
    var evaluated = 0, setAHits = 0, setBHits = 0, last = null;
    for (var i = start; i < valid.length; i++) {
      var pred = predict(valid.slice(0, i), opts);
      var n = valid[i];
      var aHit = pred.setA.picks.some(function (r) { return r.number === n; });
      var bHit = pred.setB.picks.some(function (r) { return r.number === n; });
      evaluated++;
      if (aHit) setAHits++;
      if (bHit) setBHits++;
      last = { number: n, setAHit: aHit, setBHit: bHit };
    }
    return {
      window: windowSize,
      evaluated: evaluated,
      setAHits: setAHits,
      setBHits: setBHits,
      last: last
    };
  }

  // Stats bundle. spins OLDEST first.
  function stats(spins) {
    var count = new Array(28).fill(0);
    var lastSeenAge = new Array(28).fill(null); // spins since last seen
    spins.forEach(function (n, i) {
      if (!isValidNumber(n)) return;
      count[n]++;
      lastSeenAge[n] = spins.length - 1 - i;
    });

    // Hot/cold over the most recent window vs bell-curve expectation.
    var windowSize = Math.min(30, spins.length);
    var recent = spins.slice(spins.length - windowSize);
    var recentCount = new Array(28).fill(0);
    recent.forEach(function (n) { if (isValidNumber(n)) recentCount[n]++; });

    var perNumber = [];
    for (var n = 0; n < 28; n++) {
      perNumber.push({
        number: n,
        count: count[n],
        expected: BASE_PROB[n] * spins.length,
        baseProb: BASE_PROB[n],
        gap: lastSeenAge[n], // null = never seen
        recentCount: recentCount[n],
        recentExpected: BASE_PROB[n] * windowSize
      });
    }

    function streaks(testFn) {
      var current = 0, longest = 0, run = 0;
      spins.forEach(function (n) {
        if (isValidNumber(n) && testFn(n)) { run++; longest = Math.max(longest, run); }
        else run = 0;
      });
      for (var i = spins.length - 1; i >= 0; i--) {
        if (isValidNumber(spins[i]) && testFn(spins[i])) current++;
        else break;
      }
      return { current: current, longest: longest };
    }

    var smallCount = spins.filter(function (n) { return isValidNumber(n) && isSmall(n); }).length;
    var oddCount = spins.filter(function (n) { return isValidNumber(n) && isOdd(n); }).length;

    return {
      total: spins.length,
      perNumber: perNumber,
      windowSize: windowSize,
      smallCount: smallCount,
      bigCount: spins.length - smallCount,
      oddCount: oddCount,
      evenCount: spins.length - oddCount,
      streaks: {
        small: streaks(isSmall),
        big: streaks(function (n) { return !isSmall(n); }),
        odd: streaks(isOdd),
        even: streaks(function (n) { return !isOdd(n); })
      },
      last50: spins.slice(-50)
    };
  }

  // Overlap dedup for Step 1 taps. The user taps the last results in
  // order (oldest first); the start of that sequence is usually already
  // saved at the tail of history. Return only the truly new tail, so
  // re-adding last results never duplicates them.
  // saved/tapped: arrays of numbers, OLDEST first.
  // A match shorter than MIN_OVERLAP is treated as coincidence (a fresh
  // sequence can easily start with the same 1-2 numbers history ended
  // with), so those taps are kept as genuinely new results.
  var MIN_OVERLAP = 3;
  function newTail(saved, tapped) {
    var maxK = Math.min(saved.length, tapped.length);
    for (var k = maxK; k >= MIN_OVERLAP; k--) {
      var match = true;
      for (var i = 0; i < k; i++) {
        if (saved[saved.length - k + i] !== tapped[i]) { match = false; break; }
      }
      if (match) return tapped.slice(k);
    }
    return tapped.slice();
  }

  // Session save plan for the Step 1 sliding flow (v10). The user taps
  // the last 3 numbers, RUNs, then taps ONLY the 1 new number per bet;
  // the tapped sequence keeps growing until page refresh.
  // state.savedThrough: how many tapped numbers are already saved.
  // state.overlapCheck: true at session start / after Start fresh /
  // after history edits — the first RUN dedups against saved history
  // via newTail. Later RUNs save only taps past savedThrough, so
  // re-running without a new tap saves nothing and each new tap is
  // saved exactly once, even if Undo/Start-fresh happened in between
  // (Undo only removes unsaved taps — enforced in app.js).
  function sessionPlan(saved, pending, state) {
    state = state || {};
    var base;
    if (state.overlapCheck) {
      base = pending.length - newTail(saved, pending).length;
    } else {
      base = Math.min(state.savedThrough || 0, pending.length);
    }
    return { toSave: pending.slice(base), base: base,
             savedThroughAfter: pending.length };
  }

  // Parse bulk-import text: numbers separated by spaces, commas or lines.
  // Order is preserved as pasted (oldest first). Invalid tokens reported.
  function parseBulk(text) {
    var tokens = String(text || "").split(/[\s,;]+/).filter(function (t) { return t !== ""; });
    var numbers = [], invalid = [];
    tokens.forEach(function (t) {
      if (/^\d+$/.test(t)) {
        var n = parseInt(t, 10);
        if (isValidNumber(n)) { numbers.push(n); return; }
      }
      invalid.push(t);
    });
    return { numbers: numbers, invalid: invalid };
  }

  var api = {
    SUM_WAYS: SUM_WAYS,
    BASE_PROB: BASE_PROB,
    COLOR_GROUPS: COLOR_GROUPS,
    NUMBER_COLOR: NUMBER_COLOR,
    MIN_SPINS_FOR_PREDICTION: MIN_SPINS_FOR_PREDICTION,
    RECOMMENDED_COUNT: RECOMMENDED_COUNT,
    isValidNumber: isValidNumber,
    isSmall: isSmall,
    isOdd: isOdd,
    blendedProbabilities: blendedProbabilities,
    followCounts: followCounts,
    pairFollowCounts: pairFollowCounts,
    sequenceFollowCounts: sequenceFollowCounts,
    transitionProbabilities: transitionProbabilities,
    liftScore: liftScore,
    predict: predict,
    freshRotation: freshRotation,
    hitTracker: hitTracker,
    FRESH_WINDOW: FRESH_WINDOW,
    stats: stats,
    parseBulk: parseBulk,
    newTail: newTail,
    sessionPlan: sessionPlan,
    MIN_OVERLAP: MIN_OVERLAP
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.WheelModel = api;
})(typeof window !== "undefined" ? window : globalThis);
