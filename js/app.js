// Lucky Wheel Predictor — app logic.
// OWNER LOCK: prediction, stats, history and log-spin are visible only
// to the signed-in owner (ADMIN_EMAILS in js/config.js, or
// profiles.is_admin = true — same pattern as Lucky Race Predictor).
// Everyone else sees a locked screen with sign-in only: no picks, no
// history, no seeded data. There is no demo/local mode without the
// owner sign-in. Note: this is a static site in a public repo, so the
// JS files themselves are viewable; the lock protects use of the app
// and the owner's cloud data (RLS), not the source code.
// Storage rules (lessons from Lucky Race Predictor lrp-v25):
//  - Duplicate-tap guard: a save in flight blocks further taps.
//  - Cloud failure is shown honestly; a spin is never reported saved
//    when the server rejected it.
//  - If the wheel_spins table does not exist yet, spins save on this
//    device with a clear banner, and can be synced to the cloud later
//    from the Account tab. Nothing is silently dropped.
//  - Saved spins are permanent; only the user can delete their own.
(function () {
  "use strict";

  var APP_VERSION = "v10";
  var MIN_TAPS = 3; // owner spec: last 3 numbers are enough to RUN
  var CONFIG = window.LWP_CONFIG || {};
  var M = window.WheelModel;
  var LOCAL_KEY = "lwp_local_spins_v1";

  var sb = null;
  var currentUser = null;
  var cloudReady = false;   // signed in AND wheel_spins table reachable
  var tableMissing = false;
  var cloudSpins = [];      // [{id, number, created_at}] oldest first
  var localSpins = loadLocal(); // [{number, created_at, source}] oldest first
  var isOwner = false;      // signed-in user verified as the owner
  var ownerChecked = false; // owner check finished for current session

  // Owner check — same pattern as Lucky Race Predictor checkAdmin():
  // config ADMIN_EMAILS, or profiles.is_admin = true in the database.
  async function checkOwner() {
    isOwner = false;
    if (!currentUser) { ownerChecked = true; return; }
    if ((CONFIG.ADMIN_EMAILS || []).indexOf(currentUser.email) !== -1) isOwner = true;
    try {
      var res = await sb.from("profiles").select("is_admin")
        .eq("id", currentUser.id).maybeSingle();
      if (res && res.data && res.data.is_admin) isOwner = true;
    } catch (e) { /* profiles may be unreachable — config list still works */ }
    ownerChecked = true;
  }

  // Seed the owner's dictated history (166 spins, source "seed") once,
  // ONLY after owner sign-in and only when the owner has no spins yet
  // (cloud + device). Non-owners never trigger or see the seed.
  function applyOwnerSeed() {
    if (!isOwner || !window.WheelSeed) return;
    if (allSpins().length > 0) return;
    try {
      if (localStorage.getItem("lwp_seed_applied_v2")) return;
      localStorage.setItem("lwp_seed_applied_v2", "1");
    } catch (e) { /* storage blocked — seed in memory only */ }
    localSpins = window.WheelSeed.SEED_SPINS.map(function (n) {
      return { number: n, created_at: null, source: "seed" };
    });
    saveLocal();
  }
  var saveInFlight = false;
  var lastSaveAt = 0;
  var picksBeforeSave = null; // numbers shown before the last save
  var changedPicks = [];      // picks that are new after the last save
  var justUpdated = false;    // show "Updated for next bet" banner
  var pendingResults = [];    // session sequence: last 3, then +1 per bet
  var pendingSavedThrough = 0; // tapped numbers already saved to history
  var overlapCheckNeeded = true; // first RUN dedups vs saved history
  var resultShown = false;    // Step 2 visible after RUN

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }
  function pct(p, digits) { return (p * 100).toFixed(digits == null ? 1 : digits) + "%"; }
  function toast(msg, isError) {
    var t = $("toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.className = "toast hidden"; }, 3200);
  }
  function loadLocal() {
    try {
      var raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");
      return Array.isArray(raw) ? raw.filter(function (s) { return M.isValidNumber(s.number); }) : [];
    } catch (e) { return []; }
  }
  function saveLocal() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(localSpins)); } catch (e) { /* full/blocked */ }
  }
  // All spins oldest-first: cloud history, then device-only spins
  // (device spins are the ones logged while cloud was unavailable,
  // so they belong at the recent end until synced).
  function allSpins() {
    return cloudSpins.concat(localSpins.map(function (s) {
      return { id: null, number: s.number, created_at: s.created_at,
               source: s.source || "live", local: true };
    }));
  }
  function spinNumbers() { return allSpins().map(function (s) { return s.number; }); }
  function cloudMode() { return !!(sb && currentUser && cloudReady); }

  function isTableMissingError(err) {
    if (!err) return false;
    var msg = String(err.message || err.code || "");
    return err.code === "42P01" || err.code === "PGRST205" ||
      /wheel_spins/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);
  }

  // ---------- cloud ----------
  async function loadCloudSpins() {
    if (!sb || !currentUser) return;
    var all = [], from = 0, page = 1000;
    while (true) {
      var res = await sb.from("wheel_spins")
        .select("id, number, created_at, source")
        .eq("user_id", currentUser.id)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + page - 1);
      if (res.error) {
        if (isTableMissingError(res.error)) {
          tableMissing = true; cloudReady = false;
        } else {
          toast("Could not load your saved results. Check internet.", true);
        }
        return;
      }
      all = all.concat(res.data || []);
      if (!res.data || res.data.length < page) break;
      from += page;
    }
    tableMissing = false;
    cloudReady = true;
    cloudSpins = all;
  }

  // Returns saved row, or null on failure (caller shows honest error).
  // entries: [{number, source}] oldest first. created_at is staggered
  // 1s apart ending now so bulk/seed order survives in the cloud
  // (identical timestamps + random uuids would scramble history).
  async function cloudInsert(entries) {
    var base = Date.now() - entries.length * 1000;
    var rows = entries.map(function (e, i) {
      return { user_id: currentUser.id, number: e.number,
               source: e.source || "live",
               created_at: new Date(base + (i + 1) * 1000).toISOString() };
    });
    var res = await sb.from("wheel_spins").insert(rows)
      .select("id, number, created_at, source");
    if (res.error) {
      if (isTableMissingError(res.error)) { tableMissing = true; cloudReady = false; }
      return { error: res.error };
    }
    // Keep oldest-first order even if the DB returns rows unordered.
    var saved = (res.data || []).slice().sort(function (a, b) {
      return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
    });
    cloudSpins = cloudSpins.concat(saved);
    return { saved: saved };
  }

  async function syncLocalToCloud() {
    if (!cloudMode() || localSpins.length === 0) return;
    var numbers = localSpins.map(function (s) { return s.number; });
    var out = await cloudInsert(localSpins.map(function (s) {
      return { number: s.number, source: s.source || "live" };
    }));
    if (out.error) {
      toast("Could not save online. Results are still on this phone.", true);
      return;
    }
    localSpins = [];
    saveLocal();
    toast(numbers.length + " results saved online.");
    renderAll();
  }

  // ---------- saving ----------
  async function saveNumbers(numbers, source) {
    if (!isOwner) { toast("Private app — owner sign-in required.", true); return false; }
    if (saveInFlight) { toast("Saving… please wait."); return false; }
    if (!numbers.length) return false;
    saveInFlight = true;
    setGridEnabled(false);
    picksBeforeSave = currentPickNumbers();
    try {
      if (sb && currentUser && !tableMissing) {
        if (!cloudReady) await loadCloudSpins();
        if (cloudMode()) {
          var out = await cloudInsert(numbers.map(function (n) {
            return { number: n, source: source || "live" };
          }));
          if (out.error) {
            toast("Could not save to server — check connection and tap again.", true);
            return false;
          }
        } else {
          // Signed in but table not created yet: device save, clearly told.
          numbers.forEach(function (n) {
            localSpins.push({ number: n, created_at: new Date().toISOString(),
                              source: source || "live" });
          });
          saveLocal();
          toast("Saved on this phone.");
        }
      } else {
        numbers.forEach(function (n) {
          localSpins.push({ number: n, created_at: new Date().toISOString(),
                            source: source || "live" });
        });
        saveLocal();
      }
      lastSaveAt = Date.now();
      justUpdated = true;
      renderAll();
      return true;
    } finally {
      saveInFlight = false;
      setGridEnabled(true);
    }
  }

  async function deleteSpin(spin) {
    if (!isOwner) { toast("Private app — owner sign-in required.", true); return; }
    if (spin.local || !spin.id) {
      var idx = localSpins.findIndex(function (s) {
        return s.number === spin.number && s.created_at === spin.created_at;
      });
      if (idx >= 0) { localSpins.splice(idx, 1); saveLocal(); }
      overlapCheckNeeded = true;
      renderAll();
      return;
    }
    if (!cloudMode()) { toast("Sign in first, then delete.", true); return; }
    var res = await sb.from("wheel_spins").delete().eq("id", spin.id);
    if (res.error) {
      toast("Could not delete. Check internet and try again.", true);
      return;
    }
    cloudSpins = cloudSpins.filter(function (s) { return s.id !== spin.id; });
    overlapCheckNeeded = true;
    renderAll();
  }

  function currentPickNumbers() {
    var pred = M.predict(spinNumbers(), {
      halfLife: CONFIG.HISTORY_HALF_LIFE_SPINS || 25,
      priorStrength: CONFIG.PRIOR_STRENGTH || 50,
      contextTail: pendingResults
    });
    return pred.ready ? pred.recommended.map(function (r) { return r.number; }) : [];
  }

  function showTab(name) {
    document.querySelectorAll(".nav-btn").forEach(function (b) {
      b.classList.toggle("active", b.dataset.tab === name);
    });
    document.querySelectorAll(".tab").forEach(function (t) {
      t.classList.toggle("active", t.id === "tab-" + name);
    });
    window.scrollTo(0, 0);
  }

  // ---------- rendering ----------
  function setGridEnabled(on) {
    document.querySelectorAll(".num-btn").forEach(function (b) { b.disabled = !on; });
  }

  function renderBanner() {
    var b = $("modeBanner");
    if (sb && currentUser && tableMissing) {
      b.textContent = "Results are saving on this phone for now. " +
        "Open the Account tab to save them online.";
      b.className = "demo-banner";
    } else {
      b.className = "demo-banner hidden";
    }
  }

  function renderPredict() {
    var section = $("resultSection");
    if (section) section.classList.toggle("hidden", !resultShown);
    if (!resultShown) return;
    var spins = spinNumbers();
    var pred = M.predict(spins, {
      halfLife: CONFIG.HISTORY_HALF_LIFE_SPINS || 25,
      priorStrength: CONFIG.PRIOR_STRENGTH || 50,
      contextTail: pendingResults
    });

    var body = $("predictBody");
    body.innerHTML = "";
    if (!pred.ready) {
      var box = document.createElement("div");
      box.className = "locked-box";
      box.innerHTML = "Add <b>" + M.MIN_SPINS_FOR_PREDICTION +
        " results</b> in Step 1, then tap <b>RUN</b>.";
      body.appendChild(box);
    } else {
      if (justUpdated) {
        changedPicks = picksBeforeSave
          ? pred.recommended.map(function (r) { return r.number; })
              .filter(function (n) { return picksBeforeSave.indexOf(n) === -1; })
          : [];
        var upd = document.createElement("div");
        upd.className = "updated-banner";
        upd.textContent = changedPicks.length
          ? "Updated for next bet — new number" +
            (changedPicks.length > 1 ? "s" : "") + ": " + changedPicks.join(", ")
          : "Updated for next bet — same best numbers this time.";
        body.appendChild(upd);
      }
      // Did the previous sets hit the newest result? (walk-forward:
      // sets rebuilt from history before that result — no look-ahead)
      var hits = M.hitTracker(spins, {
        halfLife: CONFIG.HISTORY_HALF_LIFE_SPINS || 25,
        priorStrength: CONFIG.PRIOR_STRENGTH || 50
      });
      if (hits.last) {
        var hitBanner = document.createElement("div");
        hitBanner.className = "hit-banner";
        hitBanner.innerHTML = "Last result <b>" + hits.last.number + "</b>" +
          " — Set A: <b class='" + (hits.last.setAHit ? "hit-yes" : "hit-no") +
          "'>" + (hits.last.setAHit ? "HIT" : "miss") + "</b>" +
          " · Set B: <b class='" + (hits.last.setBHit ? "hit-yes" : "hit-no") +
          "'>" + (hits.last.setBHit ? "HIT" : "miss") + "</b>";
        body.appendChild(hitBanner);
      }

      function renderSet(title, picks, coverage, markNew) {
        var head = document.createElement("h3");
        head.className = "set-title";
        head.textContent = title;
        body.appendChild(head);
        var grid = document.createElement("div");
        grid.className = "pick-grid";
        picks.forEach(function (r, i) {
          var card = document.createElement("div");
          var isNew = markNew && justUpdated &&
            changedPicks.indexOf(r.number) !== -1;
          card.className = "pick-card" + (i === 0 ? " top" : "") +
            (isNew ? " changed" : "");
          var num = document.createElement("div");
          num.className = "pick-num"; num.textContent = r.number;
          var p = document.createElement("div");
          p.className = "pick-pct"; p.textContent = pct(r.prob);
          var dot = document.createElement("div");
          dot.className = "pick-dot";
          dot.style.background = M.NUMBER_COLOR[r.number].hex;
          card.appendChild(num); card.appendChild(p); card.appendChild(dot);
          if (isNew) {
            var badge = document.createElement("div");
            badge.className = "new-badge";
            badge.textContent = "NEW";
            card.appendChild(badge);
          }
          grid.appendChild(card);
        });
        body.appendChild(grid);
        var cov = document.createElement("div");
        cov.className = "coverage";
        cov.innerHTML = "Together, these " + picks.length +
          " numbers come about <b>" + pct(coverage, 0) + "</b> of the time.";
        body.appendChild(cov);
      }

      // v9 owner spec reasoning: exact last-3, its pairs, then single.
      var tr = pred.transition;
      if (tr && tr.last3 && tr.last3.length === 3) {
        var based = document.createElement("div");
        based.className = "based-on";
        function cameList(list) {
          return list.slice(0, 4).map(function (r) {
            return "<b>" + r.number + "</b>" +
              (r.count > 1 ? " (" + r.count + " times)" : "");
          }).join(", ");
        }
        var parts = [];
        if (tr.triple && tr.triple.total > 0) {
          parts.push("These 3 numbers (<b>" + tr.last3.join(", ") +
            "</b>) came together " + tr.triple.total +
            (tr.triple.total === 1 ? " time" : " times") +
            " before — after them came " + cameList(tr.tripleFollowers) + ".");
        } else {
          parts.push("These exact 3 numbers (<b>" + tr.last3.join(", ") +
            "</b>) never came together in your history, so the pairs " +
            "and last number decide.");
        }
        if (tr.pair && tr.pair.total > 0) {
          parts.push("After <b>" + tr.last3[1] + ", " + tr.last3[2] +
            "</b> together (" + tr.pair.total + " times), came " +
            cameList(tr.pairFollowers) + ".");
        }
        if (tr.topFollows.length) {
          var top = tr.topFollows.slice().sort(function (x, y) {
            return y.count - x.count;
          })[0];
          parts.push("After <b>" + tr.last + "</b> alone, <b>" +
            top.number + "</b> came most often (" + top.count +
            " times).");
        }
        based.innerHTML = parts.join(" ") +
          " History-pattern based — no guarantee.";
        body.appendChild(based);
      }

      renderSet("Set A — After " + (pred.transition.last != null ? pred.transition.last : "last result"), pred.setA.picks, pred.setA.coverage, true);

      var backup = document.createElement("div");
      backup.className = "backup-row";
      backup.innerHTML = "Backup number: <b>" + pred.backup.number + "</b>" +
        " <span class='backup-pct'>" + pct(pred.backup.prob) + "</span>";
      body.appendChild(backup);

      renderSet("Set B — Fresh rotation", pred.setB.picks, pred.setB.coverage, false);

      var honest = document.createElement("p");
      honest.className = "set-honest";
      honest.textContent = "Set A follows what came after your last " +
        "result in history. Set B is only for variety — same game, " +
        "lower chance. No set can guarantee a win.";
      body.appendChild(honest);
    }

    var how = $("howBody");
    if (how) {
      how.innerHTML = "<p>Your numbers come from " + spins.length +
        " saved results. The app checks your full history: every " +
        "time your last number came, what came after it — and after " +
        "the last pair. Numbers that followed more often than usual " +
        "rank highest, so the picks change with your last result. " +
        "Changing numbers does not guarantee a win.</p>";
    }

    // Advanced colours
    var cb = $("colorBody");
    cb.innerHTML = "";
    pred.colors.slice(0, 3).forEach(function (c, ci) {
      var row = document.createElement("div");
      row.className = "color-row" + (ci === 0 ? " top-color" : "");
      var sw = document.createElement("div");
      sw.className = "color-swatch"; sw.style.background = c.hex;
      var main = document.createElement("div");
      main.className = "color-main";
      var name = document.createElement("div");
      name.className = "color-name"; name.textContent = c.name;
      var nums = document.createElement("div");
      nums.className = "color-nums";
      nums.textContent = c.numbers.join(" · ") + "  —  win pays ×" + c.multiplier;
      main.appendChild(name); main.appendChild(nums);
      var figs = document.createElement("div");
      figs.className = "color-figs";
      var cp = document.createElement("div");
      cp.className = "color-pct"; cp.textContent = pct(c.prob);
      figs.appendChild(cp);
      row.appendChild(sw); row.appendChild(main); row.appendChild(figs);
      cb.appendChild(row);
    });

    // Basic Small/Big
    var bb = $("basicBody");
    bb.innerHTML = "";
    var bar = document.createElement("div");
    bar.className = "lean-bar";
    var s = document.createElement("div");
    s.className = "lean-small";
    s.style.width = (pred.smallProb * 100) + "%";
    s.textContent = "Small 0–13 · " + pct(pred.smallProb, 0);
    var g = document.createElement("div");
    g.className = "lean-big";
    g.style.width = (pred.bigProb * 100) + "%";
    g.textContent = "Big 14–27 · " + pct(pred.bigProb, 0);
    bar.appendChild(s); bar.appendChild(g);
    bb.appendChild(bar);
    var note = document.createElement("div");
    note.className = "lean-note";
    var lean = Math.abs(pred.smallProb - 0.5) < 0.02
      ? "Almost 50/50. Both sides are nearly equal."
      : "<b>" + (pred.smallProb > 0.5 ? "Small" : "Big") +
        "</b> is a little ahead in recent results.";
    note.innerHTML = lean + "<br>Odd " + pct(pred.oddProb, 0) +
      " · Even " + pct(pred.evenProb, 0);
    bb.appendChild(note);
  }

  // Step 1 strip: ONLY the results tapped in this session. It starts
  // empty on every page load/refresh — saved history is never prefilled
  // here (user rule, v6). Saved total lives in the History tab.
  function renderStrip() {
    var strip = $("resultStrip");
    if (!strip) return;
    strip.innerHTML = "";
    if (!pendingResults.length) {
      strip.innerHTML = "<span class='strip-empty'>Nothing added yet. " +
        "Tap the last 3 numbers that came, in order.</span>";
    }
    // Long sessions: show only the latest chips; the full sequence
    // stays in memory and the last 3 drive the prediction.
    var SHOW = 12;
    var startAt = Math.max(0, pendingResults.length - SHOW);
    if (startAt > 0) {
      var earlier = document.createElement("span");
      earlier.className = "strip-earlier";
      earlier.textContent = "+" + startAt + " earlier";
      strip.appendChild(earlier);
    }
    pendingResults.slice(startAt).forEach(function (n, j) {
      var i = startAt + j;
      var chip = document.createElement("span");
      chip.className = "chip strip-chip" +
        (i >= pendingSavedThrough ? " pending" : " saved") +
        (i === pendingResults.length - 1 ? " latest" : "");
      chip.textContent = n;
      chip.style.background = M.NUMBER_COLOR[n].hex;
      strip.appendChild(chip);
    });
    var added = pendingResults.length;
    var unsaved = added - pendingSavedThrough;
    $("stripCount").innerHTML = "Added now: <b>" + added + "</b>" +
      (added >= MIN_TAPS
        ? "<br>Last 3 for prediction: <b>" +
          pendingResults.slice(-3).join(", ") + "</b>"
        : "<br>Add " + (MIN_TAPS - added) + " more to use RUN.");
    var runBtn = $("runBtn");
    if (runBtn) {
      runBtn.disabled = added < MIN_TAPS || saveInFlight;
      runBtn.textContent = "RUN";
    }
    $("runHint").textContent = added < MIN_TAPS
      ? "Tap the last " + MIN_TAPS + " numbers that came, then tap RUN."
      : resultShown && unsaved === 0
        ? "Next bet: tap only the 1 new number above, then RUN again."
        : resultShown
          ? "Tap RUN for the next bet."
          : "Tap RUN. Picks come from your full history.";
    // Undo removes only unsaved taps; saved numbers stay in history.
    $("undoTapBtn").disabled = unsaved <= 0;
    $("clearTapBtn").disabled = !pendingResults.length;
  }

  function tapResult(num) {
    if (saveInFlight) return;
    pendingResults.push(num);
    renderStrip();
  }

  async function runPredict() {
    if (pendingResults.length < MIN_TAPS) {
      toast("Tap the last " + MIN_TAPS + " numbers first.", true);
      return;
    }
    // Sliding flow: first RUN dedups the tapped last-3 against saved
    // history; after that each RUN saves only the taps added since
    // the previous RUN (normally the 1 new number). Re-running with
    // no new tap saves nothing. Taps stay in the strip all session.
    var plan = M.sessionPlan(spinNumbers(), pendingResults, {
      savedThrough: pendingSavedThrough,
      overlapCheck: overlapCheckNeeded
    });
    if (plan.toSave.length) {
      var ok = await saveNumbers(plan.toSave);
      if (!ok) { renderStrip(); return; }
      toast(plan.toSave.length === 1
        ? "Result " + plan.toSave[0] + " saved. Picks updated."
        : plan.toSave.length + " new results saved. Picks updated.");
    } else {
      justUpdated = false;
      toast("Those results are already saved. Picks are up to date.");
    }
    pendingSavedThrough = plan.savedThroughAfter;
    overlapCheckNeeded = false;
    resultShown = true;
    renderAll();
    var section = $("resultSection");
    if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function buildGrid() {
    var quick = $("quickAddGrid");
    if (!quick) return;
    quick.innerHTML = "";
    for (var n = 0; n < 28; n++) {
      (function (num) {
        var q = document.createElement("button");
        q.className = "num-btn quick-btn";
        q.textContent = num;
        q.style.background = M.NUMBER_COLOR[num].hex;
        q.addEventListener("click", function () { tapResult(num); });
        quick.appendChild(q);
      })(n);
    }
  }

  function renderStats() {
    var spins = spinNumbers();
    var body = $("statsBody");
    body.innerHTML = "";
    if (!spins.length) {
      body.innerHTML = "<p class='help-text'>No results yet. Add results first, " +
        "then come back here.</p>";
      return;
    }
    var st = M.stats(spins);

    var cards = document.createElement("div");
    cards.className = "stat-cards";
    [
      ["Total results", st.total],
      ["Small / Big", st.smallCount + " / " + st.bigCount],
      ["Odd / Even", st.oddCount + " / " + st.evenCount],
      ["Current streak",
        st.streaks.small.current ? "Small ×" + st.streaks.small.current
        : "Big ×" + st.streaks.big.current]
    ].forEach(function (pair) {
      var c = document.createElement("div");
      c.className = "stat-card";
      c.innerHTML = "<div class='k'></div><div class='v'></div>";
      c.children[0].textContent = pair[0];
      c.children[1].textContent = pair[1];
      cards.appendChild(c);
    });
    body.appendChild(cards);

    // Hit record: walk-forward — each past result checked against the
    // sets the app would have shown before it. Honest record only;
    // past hits do not change the next spin.
    var hitTitle = document.createElement("h3");
    hitTitle.className = "section-title";
    hitTitle.textContent = "Set A / Set B record";
    body.appendChild(hitTitle);
    var hits = M.hitTracker(spins, {
      halfLife: CONFIG.HISTORY_HALF_LIFE_SPINS || 25,
      priorStrength: CONFIG.PRIOR_STRENGTH || 50
    });
    var hitBox = document.createElement("div");
    hitBox.className = "hit-record";
    if (hits.evaluated) {
      hitBox.innerHTML = "Set A hit <b>" + hits.setAHits + " of last " +
        hits.evaluated + "</b> · Set B hit <b>" + hits.setBHits +
        " of last " + hits.evaluated + "</b>" +
        "<br><span class='hit-note'>Checked honestly: each result against " +
        "the numbers shown before it. Past hits do not change the next spin.</span>";
    } else {
      hitBox.innerHTML = "Add more results — the record starts after " +
        (M.MIN_SPINS_FOR_PREDICTION + 1) + " saved results.";
    }
    body.appendChild(hitBox);

    var stripTitle = document.createElement("h3");
    stripTitle.className = "section-title";
    stripTitle.textContent = "Last " + st.last50.length + " results";
    body.appendChild(stripTitle);
    var strip = document.createElement("div");
    strip.className = "strip";
    st.last50.slice().reverse().forEach(function (n) {
      var chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = n;
      chip.style.background = M.NUMBER_COLOR[n].hex;
      strip.appendChild(chip);
    });
    body.appendChild(strip);

    var tableTitle = document.createElement("h3");
    tableTitle.className = "section-title";
    tableTitle.textContent = "How often each number came";
    body.appendChild(tableTitle);

    var table = document.createElement("table");
    table.className = "freq";
    table.innerHTML = "<tr><th>Number</th><th>Came</th><th>Normal</th>" +
      "<th>Missing</th><th>Hot/Cold</th></tr>";
    st.perNumber.forEach(function (r) {
      var tr = document.createElement("tr");
      var hotCold = "—", cls = "";
      if (st.windowSize >= 10) {
        if (r.recentCount >= r.recentExpected + 2) { hotCold = "Hot"; cls = "hot"; }
        else if (r.recentCount === 0 && r.recentExpected >= 1) { hotCold = "Cold"; cls = "cold"; }
      }
      tr.innerHTML =
        "<td><span class='chip' style='background:" + M.NUMBER_COLOR[r.number].hex +
          ";min-width:30px;height:30px'>" + r.number + "</span></td>" +
        "<td>" + r.count + "</td>" +
        "<td>" + r.expected.toFixed(1) + "</td>" +
        "<td>" + (r.gap === null ? "never" : r.gap) + "</td>" +
        "<td class='" + cls + "'>" + hotCold + "</td>";
      table.appendChild(tr);
    });
    body.appendChild(table);
  }

  function renderHistory() {
    var spins = allSpins();
    $("historyCount").textContent = spins.length ? "(" + spins.length + " results)" : "";
    var body = $("historyBody");
    body.innerHTML = "";
    if (!spins.length) {
      body.innerHTML = "<p class='help-text'>Nothing saved yet.</p>";
      return;
    }
    spins.slice().reverse().slice(0, 200).forEach(function (spin) {
      var row = document.createElement("div");
      row.className = "hist-row";
      var chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = spin.number;
      chip.style.background = M.NUMBER_COLOR[spin.number].hex;
      var label = document.createElement("span");
      label.textContent = M.NUMBER_COLOR[spin.number].name + " · " +
        (M.isSmall(spin.number) ? "Small" : "Big") + " " +
        (M.isOdd(spin.number) ? "Odd" : "Even") +
        (spin.source === "seed" || spin.source === "import" ? " · old history" : "") +
        (spin.local ? " · on phone" : "");
      var when = document.createElement("span");
      when.className = "when";
      when.textContent = spin.created_at
        ? new Date(spin.created_at).toLocaleString()
        : (spin.source === "seed" ? "old history" : "");
      var del = document.createElement("button");
      del.className = "hist-del";
      del.textContent = "×";
      del.title = "Delete this result";
      del.addEventListener("click", function () {
        if (confirm("Delete result " + spin.number + "? This cannot be undone.")) {
          deleteSpin(spin);
        }
      });
      row.appendChild(chip); row.appendChild(label);
      row.appendChild(when); row.appendChild(del);
      body.appendChild(row);
    });
    if (spins.length > 200) {
      var more = document.createElement("p");
      more.className = "help-text";
      more.textContent = "Showing latest 200 of " + spins.length +
        ". Export CSV for the full list.";
      body.appendChild(more);
    }
  }

  function renderAccount() {
    var body = $("accountBody");
    body.innerHTML = "";
    if (!sb || !currentUser) {
      body.innerHTML = "<p class='help-text'>Owner sign-in required.</p>";
      return;
    }
    if (currentUser) {
      var info = document.createElement("p");
      info.className = "help-text";
      info.textContent = "Signed in as " + currentUser.email + ". " +
        (cloudReady
          ? cloudSpins.length + " results saved online."
          : tableMissing
            ? "Results are saving on this phone for now."
            : "Connecting…");
      body.appendChild(info);

      if (localSpins.length) {
        var syncBtn = document.createElement("button");
        syncBtn.className = "btn btn-yellow btn-wide";
        syncBtn.textContent = "Save " + localSpins.length + " phone results online";
        syncBtn.disabled = !cloudReady;
        syncBtn.addEventListener("click", syncLocalToCloud);
        body.appendChild(syncBtn);
        if (!cloudReady) {
          var hint = document.createElement("p");
          hint.className = "help-text";
          hint.textContent = "Online saving is not ready yet. Your results are safe on this phone.";
          body.appendChild(hint);
        }
      }

      var out = document.createElement("button");
      out.className = "btn btn-ghost btn-wide";
      out.textContent = "Sign out";
      out.addEventListener("click", async function () {
        await sb.auth.signOut();
        currentUser = null; cloudSpins = []; cloudReady = false;
        isOwner = false; ownerChecked = true;
        renderAll();
      });
      body.appendChild(out);
      return;
    }

    body.innerHTML = "<p class='help-text'>Owner sign-in required.</p>";
  }

  // Locked screen for everyone who is not the verified owner.
  function renderGate() {
    $("lockedScreen").classList.remove("hidden");
    $("appMain").classList.add("hidden");
    $("bottomNav").classList.add("hidden");
    $("modeBanner").className = "demo-banner hidden";
    // Clear any owner content so nothing lingers behind the lock.
    ["predictBody", "colorBody", "basicBody", "statsBody", "historyBody",
     "accountBody", "resultStrip", "stripCount"].forEach(function (id) {
       var el = $(id); if (el) el.innerHTML = "";
     });
    // Taps stay in memory (DOM above is cleared, so nothing shows
    // behind the lock) — an auth token refresh must not wipe Step 1.
    justUpdated = false; // resultShown/pending kept: token refresh must not wipe the session flow
    $("historyCount").textContent = "";

    var body = $("lockedBody");
    body.innerHTML = "";
    // The sign-in form is static HTML — always visible when signed out,
    // even if the Supabase library has not loaded yet.
    var form = $("lockForm");
    if (form) form.classList.toggle("hidden", !!currentUser);
    if (!sb) {
      body.innerHTML = "<p class='help-text'>Connecting… if sign-in does " +
        "not work, check your internet and refresh.</p>";
      return;
    }
    if (currentUser && !ownerChecked) {
      body.innerHTML = "<p class='help-text'>Verifying owner access…</p>";
      return;
    }
    if (currentUser && !isOwner) {
      var msg = document.createElement("p");
      msg.className = "help-text";
      msg.textContent = "Signed in as " + currentUser.email +
        ", which is not the owner account. This app is private.";
      body.appendChild(msg);
      var out = document.createElement("button");
      out.className = "btn btn-ghost btn-wide";
      out.textContent = "Sign out";
      out.addEventListener("click", async function () {
        await sb.auth.signOut();
        currentUser = null; cloudSpins = []; cloudReady = false;
        isOwner = false; ownerChecked = true;
        renderAll();
      });
      body.appendChild(out);
      return;
    }
    // Signed out: static form above handles sign-in.
  }

  function wireLockForm() {
    var btn = $("lockSignInBtn");
    if (!btn) return;
    async function doSignIn() {
      if (!sb) {
        toast("Still connecting. Check internet, then tap Sign in again.", true);
        return;
      }
      btn.disabled = true;
      btn.textContent = "Signing in…";
      var res = await sb.auth.signInWithPassword({
        email: $("lockEmail").value.trim(), password: $("lockPass").value
      });
      btn.disabled = false;
      btn.textContent = "Sign in";
      if (res.error) toast(res.error.message, true);
    }
    btn.addEventListener("click", doSignIn);
    $("lockPass").addEventListener("keydown", function (e) {
      if (e.key === "Enter") doSignIn();
    });
  }

  function renderAll() {
    if (!isOwner) { renderGate(); return; }
    $("lockedScreen").classList.add("hidden");
    $("appMain").classList.remove("hidden");
    $("bottomNav").classList.remove("hidden");
    renderBanner();
    renderStrip();
    renderPredict();
    renderStats();
    renderHistory();
    renderAccount();
  }

  // ---------- wiring ----------
  document.querySelectorAll(".nav-btn").forEach(function (btn) {
    btn.addEventListener("click", function () { showTab(btn.dataset.tab); });
  });

  $("runBtn").addEventListener("click", runPredict);
  $("undoTapBtn").addEventListener("click", function () {
    if (pendingResults.length <= pendingSavedThrough) {
      toast("That number is already saved. Delete it from History if it was wrong.", true);
      return;
    }
    pendingResults.pop();
    renderStrip();
  });
  $("clearTapBtn").addEventListener("click", function () {
    // Session strip only — saved history is never touched.
    pendingResults = [];
    pendingSavedThrough = 0;
    overlapCheckNeeded = true;
    resultShown = false;
    renderAll();
  });
  $("addNextBtn").addEventListener("click", function () {
    showTab("home");
    var card = $("step1Card");
    if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
    toast("Tap only the 1 new number, then RUN.");
  });

  $("bulkBtn").addEventListener("click", async function () {
    var parsed = M.parseBulk($("bulkInput").value);
    if (!parsed.numbers.length) {
      $("bulkResult").textContent = "No numbers found. Paste numbers from 0 to 27.";
      return;
    }
    var ok = await saveNumbers(parsed.numbers, "import");
    if (ok) {
      $("bulkInput").value = "";
      $("bulkResult").textContent = "Added " + parsed.numbers.length + " results." +
        (parsed.invalid.length
          ? " These were not added: " + parsed.invalid.join(", ") + "." : "");
      overlapCheckNeeded = true;
      resultShown = true; showTab("home");
      toast("History added. Picks updated.");
    }
  });

  $("undoBtn").addEventListener("click", function () {
    if (!isOwner) return;
    var spins = allSpins();
    if (!spins.length) { toast("Nothing to undo."); return; }
    deleteSpin(spins[spins.length - 1]);
    toast("Last result removed.");
  });

  $("exportBtn").addEventListener("click", function () {
    if (!isOwner) return;
    var spins = allSpins();
    if (!spins.length) { toast("Nothing to export yet."); return; }
    var lines = ["number,color,size,odd_even,created_at,storage"];
    spins.forEach(function (s) {
      lines.push([s.number, M.NUMBER_COLOR[s.number].name,
        M.isSmall(s.number) ? "Small" : "Big",
        M.isOdd(s.number) ? "Odd" : "Even",
        s.created_at || "",
        (s.source || "live") + "-" + (s.local ? "device" : "cloud")].join(","));
    });
    var blob = new Blob([lines.join("\n")], { type: "text/csv" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "lucky-wheel-spins.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  var seedBtn = $("seedBtn");
  if (seedBtn && window.WheelSeed) {
    seedBtn.textContent = "Add my old history (" +
      window.WheelSeed.SEED_SPINS.length + " results)";
    seedBtn.addEventListener("click", async function () {
      var existing = allSpins().filter(function (s) { return s.source === "seed"; }).length;
      if (existing && !confirm("Your old history is already added (" + existing +
          " results). Add it again? It will double.")) return;
      var ok = await saveNumbers(window.WheelSeed.SEED_SPINS.slice(), "seed");
      if (ok) { overlapCheckNeeded = true; resultShown = true; showTab("home"); toast("Old history added. Picks updated."); }
    });
  }

  // ---------- init ----------
  $("appVersion").textContent = APP_VERSION;
  wireLockForm();
  buildGrid();
  renderAll(); // locked until the owner is verified

  if (window.supabase && CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY) {
    sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
    sb.auth.onAuthStateChange(async function (_event, session) {
      currentUser = session ? session.user : null;
      cloudSpins = []; cloudReady = false;
      isOwner = false; ownerChecked = false;
      renderAll(); // locked screen while the owner check runs
      if (!currentUser) { ownerChecked = true; renderAll(); return; }
      await checkOwner();
      if (isOwner) {
        await loadCloudSpins();
        applyOwnerSeed();
      }
      renderAll();
    });
  }

  if ("serviceWorker" in navigator) {
    // Force an update check on every open so a stale cached shell
    // (e.g. stuck on v1) is replaced, then reload once when the new
    // worker takes control.
    var hadController = !!navigator.serviceWorker.controller;
    var reloadedForUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!hadController || reloadedForUpdate) return;
      reloadedForUpdate = true;
      window.location.reload();
    });
    navigator.serviceWorker.register("sw.js").then(function (reg) {
      if (reg) reg.update().catch(function () {});
    }).catch(function () { /* offline cache optional */ });
  }
})();
