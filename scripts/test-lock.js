// Owner-lock checks (v2). Run: node scripts/test-lock.js
// Static checks that the gate cannot silently regress: app content is
// hidden by default, renderAll gates on isOwner, seed applies only
// after owner sign-in, and no sign-up/demo path exists.
"use strict";
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
let pass = 0, fail = 0;
function check(name, cond) { cond ? pass++ : (fail++, console.log("FAIL:", name)); }

check("locked screen present", html.includes('id="lockedScreen"'));
check("private app wording", html.includes("Private app") && html.includes("Owner access only"));
check("main hidden by default", html.includes('<main id="appMain" class="hidden">'));
check("nav hidden by default", html.includes('id="bottomNav" class="bottom-nav hidden"'));
check("renderAll gates on isOwner", /function renderAll\(\) \{\s*if \(!isOwner\) \{ renderGate\(\); return; \}/.test(app));
check("owner check uses ADMIN_EMAILS", app.includes("CONFIG.ADMIN_EMAILS") && app.includes("currentUser.email"));
check("owner check uses profiles.is_admin", app.includes('.from("profiles")') && app.includes("is_admin"));
check("seed only after owner sign-in", /function applyOwnerSeed\(\) \{\s*if \(!isOwner/.test(app));
check("no first-run auto-seed", !app.includes("lwp_seed_applied_v1"));
check("saveNumbers owner-guarded", /async function saveNumbers[\s\S]{0,120}if \(!isOwner\)/.test(app));
check("deleteSpin owner-guarded", /async function deleteSpin[\s\S]{0,120}if \(!isOwner\)/.test(app));
check("no sign-up path", !app.includes("signUp") && !html.includes("Create account"));
check("no device/demo mode", !app.includes("Device mode"));
check("gate clears owner content", app.includes('"predictBody", "colorBody", "basicBody", "statsBody", "historyBody"'));
check("version v10", app.includes('APP_VERSION = "v10"') && sw.includes('"lwp-v10"'));
check("static sign-in form in HTML", html.includes('id="lockForm"') &&
  html.includes('id="lockEmail"') && html.includes('id="lockPass"') &&
  html.includes('id="lockSignInBtn"'));
check("lock form wired", app.includes("wireLockForm") && app.includes("signInWithPassword"));
check("versioned assets", html.includes("js/app.js?v=10") && html.includes("css/style.css?v=10"));
check("sw network-first", sw.includes("Network-first") && sw.includes("skipWaiting") &&
  sw.includes("clients.claim"));
console.log(pass + " pass / " + fail + " fail");
process.exit(fail ? 1 : 0);
