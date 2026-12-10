// Step 1 flow checks (v10 sliding flow). Run: node scripts/test-flow.js
// User flow: strip starts EMPTY on every load/refresh; he taps the
// last 3 numbers, RUNs, then taps ONLY the 1 new number per bet and
// RUNs again. Sequence grows in-session; each tap saves exactly once.
"use strict";
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
const M = require(path.join(root, "js/model.js"));
let pass = 0, fail = 0;
function check(name, cond) { cond ? pass++ : (fail++, console.log("FAIL:", name)); }
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

// --- empty strip on load ---
check("pending starts empty", app.includes("var pendingResults = [];"));
check("no saved prefill in strip", !app.includes("saved.slice(-15)"));
check("no big total in step 1", !app.includes('"Total results: <b>" + total'));
check("added-now count", app.includes('"Added now: <b>" + added'));
check("empty strip message", app.includes("Nothing added yet."));
check("hint wording", html.includes("each new bet needs only 1 new tap"));
check("start fresh button", html.includes("Start fresh"));
check("start fresh empties strip only",
  app.includes("pendingResults = [];") &&
  app.includes("pendingSavedThrough = 0;") &&
  app.includes("overlapCheckNeeded = true;"));
check("undo only unsaved taps",
  app.includes("pendingResults.length <= pendingSavedThrough") &&
  app.includes("pendingResults.pop()"));
check("next-bet hint",
  app.includes("tap only the 1 new number above, then RUN again"));
check("last-3 shown", app.includes("Last 3 for prediction:"));

// --- RUN needs last 3 numbers this session (owner spec) ---
check("run gated on taps", app.includes("added < MIN_TAPS"));
check("runPredict gated on taps",
  app.includes("pendingResults.length < MIN_TAPS") && app.includes("var MIN_TAPS = 3"));
check("min spins is 10", M.MIN_SPINS_FOR_PREDICTION === 10);

// --- overlap dedup (model.newTail) ---
const saved = [15, 14, 14, 7, 2, 9, 20, 8, 23, 16, 8, 4, 17, 9, 16];
check("all re-added, nothing new",
  eq(M.newTail(saved, [8, 23, 16, 8, 4, 17, 9, 16]), []));
check("re-added plus 2 new",
  eq(M.newTail(saved, [23, 16, 8, 4, 17, 9, 16, 11, 13]), [11, 13]));
check("fresh sequence kept whole",
  eq(M.newTail(saved, [1, 3, 5, 7, 9, 11, 13, 15, 17, 19]),
    [1, 3, 5, 7, 9, 11, 13, 15, 17, 19]));
check("empty history keeps taps", eq(M.newTail([], [1, 2, 3]), [1, 2, 3]));
check("longest overlap wins on repeats",
  eq(M.newTail([9, 9, 9, 9], [9, 9, 9, 9, 9]), [9]));
check("run uses sessionPlan",
  app.includes("M.sessionPlan(spinNumbers(), pendingResults"));
check("already-saved honest toast",
  app.includes("already saved. Picks are up to date."));
check("taps kept after RUN for add-next",
  !/await saveNumbers\(plan\.toSave\);[\s\S]{0,200}pendingResults = \[\];/.test(app));

// --- v10 sliding session: 3 taps, then +1 per bet, saved exactly once ---
(function () {
  let hist = [4, 17, 9, 16]; // saved tail ends 17,9,16
  let pending = [17, 9, 16];
  let plan = M.sessionPlan(hist, pending, { savedThrough: 0, overlapCheck: true });
  check("first RUN: last-3 already saved", eq(plan.toSave, []));
  let through = plan.savedThroughAfter;
  pending = pending.concat([11]);
  plan = M.sessionPlan(hist, pending, { savedThrough: through, overlapCheck: false });
  check("next bet saves only the 1 new number", eq(plan.toSave, [11]));
  hist = hist.concat(plan.toSave); through = plan.savedThroughAfter;
  plan = M.sessionPlan(hist, pending, { savedThrough: through, overlapCheck: false });
  check("re-RUN without new tap saves nothing", eq(plan.toSave, []));
  pending = pending.concat([5]);
  plan = M.sessionPlan(hist, pending, { savedThrough: through, overlapCheck: false });
  check("second new bet saves only its number", eq(plan.toSave, [5]));

  // Fresh last-3 not in history: all 3 save, then +1 saves 1.
  let h2 = [1, 2, 3], p2 = [20, 21, 22];
  let plan2 = M.sessionPlan(h2, p2, { savedThrough: 0, overlapCheck: true });
  check("fresh last-3 all save", eq(plan2.toSave, [20, 21, 22]));
  const through2 = plan2.savedThroughAfter;
  p2 = p2.concat([7]);
  plan2 = M.sessionPlan(h2.concat([20, 21, 22]), p2,
    { savedThrough: through2, overlapCheck: false });
  check("fresh flow then +1", eq(plan2.toSave, [7]));

  // Start fresh mid-session, re-tap last 3 + new: overlap dedups again.
  const plan3 = M.sessionPlan([4, 17, 9, 16, 11, 5], [16, 11, 5, 8],
    { savedThrough: 0, overlapCheck: true });
  check("start-fresh re-tap dedups", eq(plan3.toSave, [8]));
})();

// --- saved total only in History tab ---
check("history count kept", app.includes('$("historyCount")'));

console.log(pass + " pass / " + fail + " fail");
process.exit(fail ? 1 : 0);
