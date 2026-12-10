// Step 1 flow checks (v6). Run: node scripts/test-flow.js
// User rule: strip starts EMPTY on every load/refresh (no prefilled old
// results, no big total), he taps last results in order, RUN needs at
// least 10 taps, and re-added results never duplicate saved history.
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
check("hint wording", html.includes("Tap the last 3 numbers that came, in order."));
check("start fresh button", html.includes("Start fresh"));
check("start fresh empties strip",
  /\$\("clearTapBtn"\)\.addEventListener\("click", function \(\) \{\s*pendingResults = \[\];/.test(app));
check("undo tap kept", app.includes("pendingResults.pop()"));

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
check("add-next-result loop appends 1",
  eq(M.newTail(saved.concat([11]),
    [23, 16, 8, 4, 17, 9, 16, 11, 5]), [5]));
check("fresh sequence kept whole",
  eq(M.newTail(saved, [1, 3, 5, 7, 9, 11, 13, 15, 17, 19]),
    [1, 3, 5, 7, 9, 11, 13, 15, 17, 19]));
check("1-2 number coincidence kept",
  eq(M.newTail(saved, [9, 16, 3, 5, 7, 11, 13, 15, 17, 19]),
    [9, 16, 3, 5, 7, 11, 13, 15, 17, 19]));
check("empty history keeps taps",
  eq(M.newTail([], [1, 2, 3]), [1, 2, 3]));
check("longest overlap wins on repeats",
  eq(M.newTail([9, 9, 9, 9], [9, 9, 9, 9, 9]), [9]));
check("run uses newTail", app.includes("M.newTail(spinNumbers(), pendingResults)"));
check("already-saved honest toast", app.includes("already saved. Picks are up to date."));
check("taps kept after RUN for add-next",
  !/var ok = await saveNumbers\(toSave\);\s*if \(!ok\) \{ renderStrip\(\); return; \}\s*pendingResults = \[\];/.test(app));

// --- saved total only in History tab ---
check("history count kept", app.includes('$("historyCount")'));

console.log(pass + " pass / " + fail + " fail");
process.exit(fail ? 1 : 0);
