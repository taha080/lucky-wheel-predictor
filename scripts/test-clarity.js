// Clarity checks (v3). Run: node scripts/test-clarity.js
// Main screen must stay simple: huge picks, plain labels, quick-add on
// the Predict screen, visible "Updated for next bet" refresh state.
"use strict";
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
const css = fs.readFileSync(path.join(root, "css/style.css"), "utf8");
let pass = 0, fail = 0;
function check(name, cond) { cond ? pass++ : (fail++, console.log("FAIL:", name)); }

check("step1 heading", html.includes("Add last 3 numbers"));
check("step2 heading", html.includes("Your numbers"));
check("refresh hint", html.includes("tap only the 1 new number, RUN again"));
check("tap grid on home", html.includes('id="quickAddGrid"'));
check("big RUN button", html.includes('id="runBtn"') && html.includes(">RUN<"));
check("result strip", html.includes('id="resultStrip"'));
check("undo and start fresh", html.includes("Undo tap") && html.includes("Start fresh"));
check("add next result loop", html.includes("Add next result"));
check("no old log tab", !html.includes("tab-log"));
check("nav home label", html.includes(">Home<"));
check("no Senior picks jargon heading", !html.includes("Senior picks"));
check("no Log Spin label", !html.includes("Log Spin"));
check("how it works collapsed", html.includes("<details") && html.includes("How it works"));
check("updated banner text", app.includes("Updated for next bet"));
check("changed pick highlight", app.includes("changedPicks") && app.includes('"NEW"'));
check("run reveals result", app.includes("resultShown = true") && app.includes("runPredict"));
check("clear saved toast", app.includes("saved. Picks updated."));
check("no confusing Spin saved toast", !app.includes('"Spin " + num + " saved."'));
check("no coverage jargon", !app.includes("logged spins + the game's number curve"));
check("no expected return jargon", !app.includes("return ≈"));
check("backup labelled", app.includes("Backup number:"));
check("huge pick numbers", css.includes(".pick-num { font-size: 42px"));
check("quick grid big targets", css.includes(".quick-btn { min-height: 52px"));
console.log(pass + " pass / " + fail + " fail");
process.exit(fail ? 1 : 0);
