// Seeded dictated-history checks. Run: node scripts/test-seed.js
"use strict";
const M = require("../js/model.js");
const S = require("../js/seed.js");
let pass = 0, fail = 0;
function check(name, cond) { cond ? pass++ : (fail++, console.log("FAIL:", name)); }
check("166 seeded spins", S.SEED_SPINS.length === 166);
check("all seeded numbers valid 0-27", S.SEED_SPINS.every(M.isValidNumber));
check("oldest first starts 16,11,14", S.SEED_SPINS.slice(0,3).join() === "16,11,14");
check("newest last is 16", S.SEED_SPINS[S.SEED_SPINS.length-1] === 16);
const p = M.predict(S.SEED_SPINS);
check("prediction ready on seed alone", p.ready === true);
check("7 picks + backup", p.recommended.length === 7 && !!p.backup);
console.log(pass + " pass / " + fail + " fail");
process.exit(fail ? 1 : 0);
