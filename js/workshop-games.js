/* Workshop games: the eight games, their icon tiles and today's status, used to
   dress every link from one game to another: the Today page's "More from the
   workshop" row, the More games sheet and the win screen's links. A link is
   matched by its address, so the markup only needs the plain link. Progress is
   read from the other games' saved stats (they share this origin), the same way
   the Wordsmithy landing page does.

   It also keeps today's report card: each game calls
   WorkshopGames.record(id, result) once, on the first win of today's puzzle,
   and the result becomes a letter grade. Three or more games today put the
   player on the overall leaderboard (workshop/daily/{date} in the shared
   Firebase), and every win screen shows how close they are.

   Keep this file identical in every repo (the landing page included), like
   css/workshop.css. */
(function () {
  "use strict";
  var DAY = 86400000;
  var pad = function (n) { return String(n).padStart(2, "0"); };
  var ymd = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  // Same day maths as each game, so "#N" and "solved today" match what the game shows.
  var dayFrom = function (y, m, d) { return Math.floor((new Date() - new Date(y, m, d)) / DAY); };
  var dayUTC = function (y, m, d) {
    var n = new Date();
    return Math.round((Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - Date.UTC(y, m, d)) / DAY);
  };
  // Typeset, Currents, Cascade, Fulcrum, Pathword, Tether and Glaze share one stats shape: {lastWonDay}.
  var fromStats = function (key, day) {
    var s = read(key) || {};
    return { num: day + 1, solved: s.lastWonDay === day };
  };

  // mark: the icon motif, the same drawing as the game's favicon and app icon (52x52 tile).
  var GAMES = {
    typeset: { name: "Typeset", color: "#FFC83D",
      state: function () { return fromStats("typeset_stats", dayFrom(2026, 8, 14)); },
      mark: '<rect x="6.9" y="6.9" width="11" height="11" rx="2.2" fill="#FFFDF8" stroke="#17140F" stroke-width="2.4"/><rect x="20.5" y="6.9" width="11" height="11" rx="2.2" fill="#FFFDF8" stroke="#17140F" stroke-width="2.4"/><rect x="34.1" y="6.9" width="11" height="11" rx="2.2" fill="#17140F" stroke="#17140F" stroke-width="2.4"/><rect x="6.9" y="20.5" width="11" height="11" rx="2.2" fill="#FFFDF8" stroke="#17140F" stroke-width="2.4"/><rect x="20.5" y="20.5" width="11" height="11" rx="2.2" fill="#FFFDF8" stroke="#17140F" stroke-width="2.4"/><rect x="34.1" y="20.5" width="11" height="11" rx="2.2" fill="#FFFDF8" stroke="#17140F" stroke-width="2.4"/><rect x="6.9" y="34.1" width="11" height="11" rx="2.2" fill="#17140F" stroke="#17140F" stroke-width="2.4"/><rect x="20.5" y="34.1" width="11" height="11" rx="2.2" fill="#FFFDF8" stroke="#17140F" stroke-width="2.4"/><rect x="34.1" y="34.1" width="11" height="11" rx="2.2" fill="#FFFDF8" stroke="#17140F" stroke-width="2.4"/>' },
    pathword: { name: "Pathword", color: "#A78BFA",
      state: function () { return fromStats("pathword_stats_v1", dayFrom(2026, 10, 11)); },
      mark: '<path d="M21 17V31H36V43" fill="none" stroke="#17140F" stroke-width="2.2" stroke-dasharray="2.4 3" stroke-linecap="round"/><path d="M6 26H14.5M27.5 26H46M6 38H29.5M42.5 38H46" stroke="#17140F" stroke-width="4.6" stroke-linecap="round"/><circle cx="21" cy="11" r="6.6" fill="#FFFDF8" stroke="#17140F" stroke-width="2.8"/>' },
    cascade: { name: "Cascade", color: "#2EC4B6",
      state: function () { return fromStats("cascade_stats", dayFrom(2026, 9, 27)); },
      mark: '<rect x="8" y="7" width="13" height="13" rx="2.6" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/><rect x="27" y="15" width="13" height="13" rx="2.6" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/><circle cx="26" cy="33" r="3.4" fill="none" stroke="#17140F" stroke-width="2.6"/><path d="M16.5 36h19l3.2 10.5H13.3z" fill="#17140F" stroke="#17140F" stroke-width="2" stroke-linejoin="round"/>' },
    fulcrum: { name: "Fulcrum", color: "#B8E04A",
      state: function () { return fromStats("fulcrum_stats", dayUTC(2026, 10, 24)); },
      mark: '<g transform="rotate(-14 26 26)"><rect x="5" y="25" width="42" height="4.8" rx="2.4" fill="#17140F"/><rect x="8.5" y="12.5" width="12.5" height="12.5" rx="2.6" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/><rect x="32" y="17" width="8" height="8" rx="2" fill="#17140F"/></g><path d="M26 30.5L35 46H17z" fill="#FFFDF8" stroke="#17140F" stroke-width="2.8" stroke-linejoin="round"/>' },
    currents: { name: "Currents", color: "#6E9BFF",
      state: function () { return fromStats("currents_stats", dayFrom(2026, 5, 14)); },
      mark: '<path d="M14 14H38V38H14" fill="none" stroke="#17140F" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/><path d="M14 14H38V38H14" fill="none" stroke="#FFC83D" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/><rect x="7.5" y="7.5" width="13" height="13" rx="3" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/><rect x="31.5" y="7.5" width="13" height="13" rx="3" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/><rect x="31.5" y="31.5" width="13" height="13" rx="3" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/><rect x="7.5" y="31.5" width="13" height="13" rx="3" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/>' },
    tether: { name: "Tether", color: "#FF9A52",
      state: function () { return fromStats("tether_stats", dayUTC(2026, 11, 17)); },
      mark: '<path d="M14 15.5H38M14 20.5H38" stroke="#17140F" stroke-width="2.6" stroke-linecap="round"/><path d="M12 18V38" stroke="#17140F" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="18" r="7" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/><rect x="33" y="11" width="13" height="13" rx="3" fill="#17140F"/><circle cx="12" cy="39" r="6" fill="#FFFDF8" stroke="#17140F" stroke-width="2.6"/>' },
    glaze: { name: "Glaze", color: "#59C6E8",
      state: function () { return fromStats("glaze_stats", dayUTC(2027, 0, 2)); },
      mark: '<path d="M6 17q1-10 11-11" stroke="#fff" stroke-width="3.4" stroke-linecap="round" fill="none"/><g stroke="#17140F" stroke-width="3"><circle cx="26" cy="26" r="17" fill="#FFFDF8"/><circle cx="26" cy="26" r="12" fill="#EE7B62"/><rect x="23" y="18" width="6" height="16" rx="3" fill="#FFFDF8" stroke-width="2.4"/></g>' },
    tumbler: { name: "Tumbler", color: "#FF7AB6",
      state: function () {
        var t = read("tumblerGame_" + ymd(new Date()));
        return { num: dayFrom(2025, 10, 26) + 1, solved: !!(t && (t.cashWon > 0 || t.won)) };
      },
      mark: '<path d="M16.5 24V17.5a9.5 9.5 0 0 1 19 0V24" fill="none" stroke="#17140F" stroke-width="4.4" stroke-linecap="round"/><rect x="9" y="22.5" width="34" height="24" rx="4.5" fill="#FFFDF8" stroke="#17140F" stroke-width="3"/><circle cx="26" cy="32" r="3.6" fill="#17140F"/><path d="M24.4 33.5h3.2l.9 7.3h-5z" fill="#17140F"/>' }
  };

  var find = function (href) {
    var m = /akashramsankar\.github\.io\/([^/?#]+)/i.exec(href || "");
    return m ? GAMES[m[1].toLowerCase()] : null;
  };
  var state = function (g) { try { return g.state(); } catch (e) { return { num: 0, solved: false }; } };
  var tile = function (g, cls) {
    return '<span class="wk-tile ' + cls + '" aria-hidden="true"><svg viewBox="0 0 52 52">' + g.mark + "</svg></span>";
  };
  var badge = function (s) {
    return s.solved ? '<span class="wk-st done" aria-hidden="true">✓</span>'
         : s.num > 0 ? '<span class="wk-st" aria-hidden="true">#' + s.num + "</span>" : "";
  };
  var label = function (g, s) { return g.name + (s.solved ? ", solved today" : s.num > 0 ? ", puzzle " + s.num : ""); };

  /* ---------- Today's report card ----------
     One letter grade per game, so eight different scoring systems add up.
     The first result of the day stands, as on each game's own board. */
  var ORDER = ["typeset", "pathword", "cascade", "fulcrum", "currents", "tether", "glaze", "tumbler"];
  var HOME = "https://akashramsankar.github.io/";
  var URLS = { typeset: HOME + "TypeSet/", pathword: HOME + "pathword/", cascade: HOME + "Cascade/",
               fulcrum: HOME + "fulcrum/", currents: HOME + "currents/", tether: HOME + "tether/",
               glaze: HOME + "glaze/",
               tumbler: HOME + "Tumbler/" };
  var QUALIFY = 3;   // games today to make the overall leaderboard
  // "✓": solved, but before this card existed (or the result wasn't recorded).
  var PTS = { "A+": 100, "A": 90, "B": 80, "C": 70, "D": 60, "✓": 75 };
  var GRADE = {
    // Currents, Cascade, Fulcrum, Tether, Glaze: score (with hints) against par
    golf: function (d) { return d <= -1 ? "A+" : d === 0 ? "A" : d === 1 ? "B" : d === 2 ? "C" : "D"; },
    // Typeset: 3 gold, 2 silver, 1 bronze, 0 proof
    medal: function (m) { return m >= 3 ? "A+" : m === 2 ? "A" : m === 1 ? "B" : "C"; },
    // Tumbler (attempts) and Pathword (marbles used), 1 to 6
    tries: function (n) { return n <= 2 ? "A+" : n === 3 ? "A" : n === 4 ? "B" : n === 5 ? "C" : "D"; }
  };
  var letter = function (avg) { return avg >= 97 ? "A+" : avg >= 88 ? "A" : avg >= 78 ? "B" : avg >= 68 ? "C" : "D"; };
  var CARD_KEY = "workshop_card", PID_KEY = "workshop_pid", NAME_KEY = "workshop_name", POSTED_KEY = "workshop_posted";
  var raw = function (k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
  var store = function (k, v) { try { localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); } catch (e) { /* storage blocked */ } };
  var todayKey = function () { return ymd(new Date()); };

  function loadCard() {
    var c = read(CARD_KEY);
    return c && c.d === todayKey() && c.g ? c : { d: todayKey(), g: {} };
  }
  // result: {golf: score - par} | {medal: 0-3} | {tries: 1-6}, plus label: the game's own word for it.
  function record(id, result) {
    if (!GAMES[id] || !result) return;
    var c = loadCard(), before = card().done;
    if (!c.g[id]) {
      var gr = typeof result.golf === "number" ? GRADE.golf(result.golf)
             : typeof result.medal === "number" ? GRADE.medal(result.medal)
             : typeof result.tries === "number" ? GRADE.tries(result.tries) : "✓";
      c.g[id] = { gr: gr, l: String(result.label || "").slice(0, 24) };
      store(CARD_KEY, c);
    }
    // the win that makes the board gets its own moment on this win screen
    if (before < QUALIFY && card().done >= QUALIFY) justQualified = true;
    dress();
    // after the game's own leaderboard post, so the two don't race to load Firebase
    setTimeout(function () { sync().catch(function () { /* retried on the next visit */ }); }, 2500);
  }
  function card() {
    var c = loadCard(), rows = [], total = 0, done = 0;
    ORDER.forEach(function (id) {
      var g = GAMES[id], s = state(g), e = c.g[id];
      if (!e && s.solved) e = { gr: "✓", l: "Solved" };
      if (e) { done++; total += PTS[e.gr] || PTS["✓"]; }
      rows.push({ id: id, name: g.name, color: g.color, mark: g.mark, url: URLS[id], num: s.num,
                  done: !!e, grade: e ? e.gr : "", label: e ? e.l : "" });
    });
    return { date: c.d, rows: rows, done: done, total: total, need: Math.max(0, QUALIFY - done),
             qualified: done >= QUALIFY, grade: done ? letter(total / done) : "" };
  }

  /* ---------- The overall leaderboard ----------
     workshop/daily/{YYYY-MM-DD}/{playerId}: {n, t: points, k: games, g: {game: grade}, at}.
     Unlike the per-game boards the entry grows through the day, as more games are played. */
  var FIREBASE_CONFIG = {
    apiKey: "AIzaSyD5C8uPGGb_jMuA0ceP5VlWChMV-Ggfles",
    authDomain: "tumbler-51e42.firebaseapp.com",
    databaseURL: "https://tumbler-51e42-default-rtdb.asia-southeast1.firebasedatabase.app/",
    projectId: "tumbler-51e42",
    appId: "1:907072959576:web:641facf27c204c7bb8862d"
  };
  var SDK = "https://www.gstatic.com/firebasejs/10.7.1/", TIMEOUT = 8000;
  var cleanName = function (s) { return String(s || "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16); };
  function pid() {
    var id = raw(PID_KEY);
    if (!/^[a-z0-9]{12,}$/.test(id)) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (b) { return (b % 36).toString(36); }).join("");
      store(PID_KEY, id);
    }
    return id;
  }
  // The name the player already gave one of the games, until they pick one here.
  function getName() {
    var keys = [NAME_KEY, "typeset_name", "currents_name", "cascade_name", "fulcrum_name", "pathword_name", "tether_name", "glaze_name", "tumblerNick"];
    for (var i = 0; i < keys.length; i++) { var n = cleanName(raw(keys[i])); if (n) return n; }
    return "";
  }
  function setName(n) { n = cleanName(n); if (n) store(NAME_KEY, n); return n; }

  var withTimeout = function (p, ms) { return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error("timeout")); }, ms); })]); };
  var addScript = function (src) {
    return new Promise(function (res, rej) { var el = document.createElement("script"); el.src = src; el.onload = res; el.onerror = rej; document.head.appendChild(el); });
  };
  var waitFor = function (test) {
    return new Promise(function (res, rej) {
      var t0 = Date.now();
      (function poll() { if (test()) return res(); if (Date.now() - t0 > TIMEOUT) return rej(new Error("timeout")); setTimeout(poll, 100); })();
    });
  };
  // Reuse the game's Firebase when it has one (or is loading one); otherwise load it.
  var dbPromise = null;
  function db() {
    if (!dbPromise) {
      var appReady = function () { return !!(window.firebase && firebase.initializeApp); };
      var dbReady = function () { return !!(window.firebase && typeof firebase.database === "function"); };
      var loading = function (part) { return !!document.querySelector('script[src*="firebase-' + part + '-compat"]'); };
      dbPromise = (appReady() ? Promise.resolve() : loading("app") ? waitFor(appReady) : addScript(SDK + "firebase-app-compat.js"))
        .then(function () { return dbReady() ? null : loading("database") ? waitFor(dbReady) : addScript(SDK + "firebase-database-compat.js"); })
        .then(function () { return (firebase.apps.length ? firebase.app() : firebase.initializeApp(FIREBASE_CONFIG)).database(); })
        .catch(function (e) { dbPromise = null; throw e; });
    }
    return withTimeout(dbPromise, TIMEOUT);
  }
  // Post (or grow) today's entry once the player qualifies and has a name. Resolves true when on the board.
  function sync() {
    var c = card(), n = getName();
    if (!c.qualified || !n) return Promise.resolve(false);
    var g = {};
    c.rows.forEach(function (r) { if (r.done) g[r.id] = r.grade; });
    var entry = { n: n, t: c.total, k: c.done, g: g };
    var sig = c.date + "|" + pid() + "|" + JSON.stringify(entry);
    if (raw(POSTED_KEY) === sig) return Promise.resolve(true);
    return db().then(function (d) {
      var ref = d.ref("workshop/daily/" + c.date + "/" + pid());
      // `at` is when they first made the board: it settles ties, so it never moves
      return withTimeout(ref.transaction(function (cur) { entry.at = (cur && cur.at) || Date.now(); return entry; }), TIMEOUT);
    }).then(function () { store(POSTED_KEY, sig); dress(); return true; });
  }
  function fetchBoard(date) {
    return db().then(function (d) {
      return withTimeout(d.ref("workshop/daily/" + (date || todayKey())).once("value"), TIMEOUT);
    }).then(function (snap) {
      var rows = [];
      snap.forEach(function (ch) {
        var v = ch.val() || {}, g = {}, t = 0, k = 0;
        // recount from the grades, so a hand-edited total can't jump the queue
        ORDER.forEach(function (id) { var gr = v.g && v.g[id]; if (PTS[gr]) { g[id] = gr; t += PTS[gr]; k++; } });
        if (k < QUALIFY) return;
        rows.push({ pid: ch.key, n: cleanName(v.n) || "Anonymous", t: t, k: k, g: g, at: +v.at || 0,
                    grade: letter(t / k) });
      });
      rows.sort(function (a, b) { return b.t - a.t || b.k - a.k || a.at - b.at; });
      // equal points and games share a rank (1, 2, 2, 4); `at` only orders the display
      rows.forEach(function (r, i) { var q = rows[i - 1]; r.rank = q && q.t === r.t && q.k === r.k ? q.rank : i + 1; });
      return rows;
    });
  }

  /* ---------- Nudges toward more games and the overall leaderboard ---------- */
  var justQualified = false;
  // The game this page is (from its address), so "play next" never suggests it.
  var HERE = (function () { var m = /^\/([^/]+)/.exec(location.pathname); var k = m && m[1].toLowerCase(); return GAMES[k] ? k : ""; })();
  var CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  function nextUp(c) { return c.rows.filter(function (r) { return !r.done && r.id !== HERE; })[0] || null; }
  function pipsHTML(c) {
    var done = c.rows.filter(function (r) { return r.done; }), slots = Math.max(QUALIFY, done.length), h = "";
    for (var i = 0; i < slots; i++) h += done[i] ? '<i class="on" style="--m:' + done[i].color + '"></i>' : "<i></i>";
    return '<span class="wk-pips" aria-hidden="true">' + h + "</span>";
  }
  // Head and line for where today's card stands.
  function standing(c, where) {
    if (!c.qualified) {
      if (!c.done) return ["Play " + QUALIFY + " puzzles today", "Get a report card grade and a spot on the overall leaderboard."];
      return [c.done + " of " + QUALIFY + " today", "Play " + c.need + " more to make today’s overall leaderboard."];
    }
    if (where === "win" && justQualified) {
      return ["You made today’s overall leaderboard! 🎉",
              getName() ? "Grade " + c.grade + " · " + c.total + " pts" + (c.done < ORDER.length ? ". Every puzzle you add raises it." : ". All eight done!") : "Add your name on your report card to take your spot."];
    }
    if (!getName()) return ["You made today’s overall leaderboard", "Add your name on your report card to take your spot."];
    return ["You’re on today’s overall leaderboard",
            c.done + " puzzles · grade " + c.grade + " · " + c.total + " pts" + (c.done < ORDER.length ? ". Each one adds points." : ". All eight done!")];
  }
  function statusLink(c, where) {
    var s = standing(c, where);
    return '<a class="wk-nudge-main" href="' + HOME + '#report" target="_blank" rel="noopener">' + pipsHTML(c) +
      '<span class="wk-nudge-text"><b>' + s[0] + "</b>" + s[1] + '</span><span class="wk-nudge-go">Report card' + CHEV + "</span></a>";
  }
  // Win screen: where the card stands, plus one tap to the next game to play.
  function nudgeHTML() {
    var c = card(), nx = nextUp(c), h = statusLink(c, "win");
    if (nx) {
      var more = !c.qualified ? (c.need === 1 ? " · it gets you on the board" : "") : " · up to +" + PTS["A+"] + " pts";
      h += '<a class="wk-next-btn" href="' + nx.url + '" target="_blank" rel="noopener" style="--m:' + nx.color + '">' +
        tile(GAMES[nx.id], "wk-mini") + '<span class="wk-next-text"><b>Play next: ' + nx.name + "</b>" + more + "</span>" + CHEV + "</a>";
    }
    return h;
  }

  /* The game's own leaderboard sheet: a card for the overall one, with the
     player's rank (or how many are on it) once the board has loaded. */
  var lbBoard = null, lbLoading = false;
  function lbCardHTML() {
    var c = card(), n = getName(), mine = -1, rows = lbBoard;
    if (rows) for (var i = 0; i < rows.length; i++) if (rows[i].pid === pid()) { mine = i; break; }
    var head, sub;
    if (c.qualified && n && mine >= 0) {
      head = "You’re #" + rows[mine].rank + " of " + rows.length + " overall today";
      sub = c.done + " puzzles · " + c.total + " pts" + (c.done < ORDER.length ? ". Play another to climb." : "");
    } else if (c.qualified && !n) {
      head = "You made today’s overall leaderboard"; sub = "Add your name on your report card to take your spot.";
    } else if (c.qualified) {
      head = "You’re on today’s overall leaderboard"; sub = c.total + " pts across " + c.done + " puzzles.";
    } else {
      head = "Overall leaderboard" + (rows && rows.length ? " · " + rows.length + " player" + (rows.length === 1 ? "" : "s") + " today" : "");
      sub = c.done ? "You’ve played " + c.done + " of " + QUALIFY + ". Play " + c.need + " more to join." : "Play any " + QUALIFY + " puzzles today to join.";
    }
    return pipsHTML(c) + '<span class="wk-nudge-text"><b>' + head + "</b>" + sub + '</span><span class="wk-nudge-go">See it' + CHEV + "</span>";
  }
  function dressLeaderboard() {
    var modal = document.getElementById("lbModal"), you = document.getElementById("lbYou");
    if (!modal || !you) return;
    var el = modal.querySelector(".wk-lbcard");
    if (!el) {
      el = document.createElement("a");
      el.className = "wk-nudge wk-lbcard"; el.href = HOME + "#board"; el.target = "_blank"; el.rel = "noopener";
      you.parentNode.insertBefore(el, you.nextSibling);
    }
    el.innerHTML = lbCardHTML();
  }
  function onLeaderboardOpen() {
    dressLeaderboard();
    if (lbLoading) return;
    lbLoading = true;
    fetchBoard().then(function (rows) { lbBoard = rows; dressLeaderboard(); }, function () { /* the card still works without numbers */ })
      .then(function () { lbLoading = false; });
  }
  function watchLeaderboard() {
    var modal = document.getElementById("lbModal");
    if (!modal || modal.wkWatched || !window.MutationObserver) return;
    modal.wkWatched = true;
    var open = false;
    new MutationObserver(function () {
      var now = modal.classList.contains("show");
      if (now && !open) onLeaderboardOpen();
      open = now;
    }).observe(modal, { attributes: true, attributeFilter: ["class"] });
  }

  function dress() {
    // Win screen: the report-card nudge and "play next" above the links to the other games.
    document.querySelectorAll(".win-more-games").forEach(function (box) {
      var el = box.querySelector(".wk-nudge");
      if (!el) {
        el = document.createElement("div");
        el.className = "wk-nudge wk-win";
        box.insertBefore(el, box.querySelector(".week-card, .win-more-games-row"));
      }
      el.classList.toggle("wk-hot", justQualified);
      el.innerHTML = nudgeHTML();
    });
    // Today page: where today's card stands, above "More from the workshop".
    var tc = card(), nx = nextUp(tc);
    document.querySelectorAll(".today-more").forEach(function (box) {
      var el = box.querySelector(".wk-today");
      if (!el) {
        el = document.createElement("div");
        el.className = "wk-nudge wk-today";
        box.insertBefore(el, box.firstChild);
      }
      el.innerHTML = statusLink(tc, "today");
    });
    if (document.getElementById("lbModal")) { watchLeaderboard(); dressLeaderboard(); }
    // Today page: one small card per game, in the space the letter marks had.
    document.querySelectorAll("a.more-game").forEach(function (a) {
      var g = find(a.href); if (!g) return;
      var s = state(g);
      a.classList.add("wk-card");
      a.style.setProperty("--m", g.color);
      // the game to play next for today's card wears "Next" in place of its number
      var isNext = !!nx && GAMES[nx.id] === g;
      a.classList.toggle("wk-next", isNext);
      a.innerHTML = tile(g, "more-mark") + '<span class="wk-name">' + g.name + "</span>" +
        (isNext ? '<span class="wk-st wk-st-next" aria-hidden="true">Next</span>' : badge(s));
      a.setAttribute("aria-label", label(g, s) + (isNext ? ", play next" : ""));
    });
    // More games sheet: the icon tile in place of the line icon, status by the title.
    document.querySelectorAll("a.game-card").forEach(function (a) {
      var g = find(a.href); if (!g) return;
      var s = state(g);
      a.style.setProperty("--m", g.color);
      var mark = a.querySelector(".game-card-mark");
      if (mark && !mark.classList.contains("wk-tile")) mark.outerHTML = tile(g, "game-card-mark");
      var title = a.querySelector(".game-card-title");
      if (title) {
        var old = title.querySelector(".wk-st"); if (old) old.remove();
        title.insertAdjacentHTML("beforeend", badge(s));
      }
    });
    // Win screen: a pill with the icon, the name and the status.
    document.querySelectorAll("a.win-game-link").forEach(function (a) {
      var g = find(a.href); if (!g) return;
      var s = state(g);
      a.classList.add("wk-link");
      a.style.setProperty("--m", g.color);
      a.innerHTML = tile(g, "wk-mini") + '<span class="wk-name">' + g.name + "</span>" + badge(s);
      a.setAttribute("aria-label", label(g, s));
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", dress); else dress();
  // Back from another game's tab: show what was solved there.
  document.addEventListener("visibilitychange", function () { if (!document.hidden) dress(); });
  window.addEventListener("pageshow", dress);
  window.WorkshopGames = {
    refresh: dress, record: record, card: card, sync: sync, fetchBoard: fetchBoard,
    getName: getName, setName: setName, pid: pid, games: GAMES, order: ORDER, urls: URLS,
    qualify: QUALIFY, points: PTS, today: todayKey, ymd: ymd
  };
})();
