/* Tether — UI: the board, tap and drag input, persistence, archive, stats,
   sharing, leaderboard and the Today page. Game rules live in engine.js;
   shared conventions (modals, stats, leaderboard, Today page) follow Fulcrum,
   Cascade and Typeset so the workshop's games behave alike. */
(() => {
  'use strict';

  const E = self.TetherEngine;
  const $ = (id) => document.getElementById(id);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- Puzzle selection (by local date) ----------------
     A new board at the player's local midnight. Day 0 = puzzle #1. Day numbers count
     calendar dates, so the local date is mapped onto a UTC timestamp before dividing.
     Keep EPOCH in step with scripts/generate.mjs and the tether entry in js/workshop-games.js. */
  const EPOCH = Date.UTC(2026, 11, 17); // months are 0-based -> 11 = December
  const DAY = 86400000;
  const pad = (n) => String(n).padStart(2, '0');
  const dayNumber = () => {
    const now = new Date();
    return Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - EPOCH) / DAY);
  };
  const dateForDay = (day) => new Date(EPOCH + day * DAY);
  const keyForDay = (day) => dateForDay(day).toISOString().slice(0, 10);
  const dayForKey = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / DAY);
  };
  const fmtDate = (day, opts) => dateForDay(day).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });

  /* ---------------- Storage ---------------- */
  const SAVE_KEY = 'tether_progress_v1';
  const STATS_KEY = 'tether_stats';
  const DAILY_KEY = 'tether_daily_v1';
  const SEEN_KEY = 'tether_seen';
  const readJSON = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch (e) { return fallback; }
  };
  const writeJSON = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage blocked — progress just won't persist */ }
  };

  /* ---------------- State ---------------- */
  let activeDay = 0;
  // Par allows one slip: tapping away a wrong tether costs up to 3 moves. The bank's own par is the exact minimum.
  const PAR_SLACK = 3;
  let puzzle = null; // { day, dateKey, difficulty, stars, n, nodes, g, sol, par, trace }
  let game = null; // { vals, moves, hints, history, won, time }
  let selected = -1; // node picked by a tap, waiting for its partner
  let hint = null; // { kind: 'wrong' | 'next', e }
  let flash = []; // edges to flash red (a refused crossing)
  let lastEdge = -1; // edge to animate in

  const sigOf = (p) => `${E.fingerprint()}:${p.n}`;
  const freshGame = () => ({ vals: new Array(puzzle.g.edges.length).fill(0), moves: 0, hints: 0, history: [], won: false, time: 0 });

  function saveState() {
    if (!game) return;
    const all = readJSON(SAVE_KEY, {});
    all[activeDay] = { sig: sigOf(puzzle), ...game, time: elapsedNow() };
    writeJSON(SAVE_KEY, all);
  }
  function loadState(day) {
    const s = readJSON(SAVE_KEY, {})[day];
    return s && s.sig === sigOf(puzzle) && Array.isArray(s.vals) && s.vals.length === puzzle.g.edges.length ? s : null;
  }

  /** A day's board: from the pre-built bank, then the local cache, else built here (same result). */
  function puzzleForDay(day) {
    const dateKey = keyForDay(day);
    const fp = E.fingerprint();
    const bank = self.TETHER_BANK;
    let p = bank && bank.v === fp ? bank.days[dateKey] : null;
    if (!p) {
      const cache = readJSON(DAILY_KEY, {});
      if (cache[dateKey] && cache[dateKey].v === fp) p = cache[dateKey].p;
      else {
        p = E.buildDaily(dateKey);
        cache[dateKey] = { v: fp, p };
        writeJSON(DAILY_KEY, cache);
      }
    }
    const nodes = E.decodeNodes(p.n);
    const g = E.buildGraph(nodes);
    return { day, dateKey, difficulty: p.difficulty, stars: E.DIFFICULTY[p.difficulty].stars, n: p.n, nodes, g,
      sol: [...p.s].map(Number), par: p.par + PAR_SLACK, trace: null };
  }
  // The hint order comes from the logical solve; worked out the first time a hint is asked for.
  const traceOf = () => puzzle.trace || (puzzle.trace = E.logicSolve(puzzle.g).trace);

  /* ---------------- Derived state ---------------- */
  const sums = () => E.sums(puzzle.g, game.vals);
  const over = () => game.moves + game.hints - puzzle.par; // 0 = on par, -PAR_SLACK = the minimum
  const perfect = (d) => d <= -PAR_SLACK;

  /* ---------------- Stats & streaks ----------------
     Fulcrum's schema: win % and Miss (played − solved) come for free.
     A day counts as played once a tether goes down on today's board. */
  const GRADE_KEYS = [['gold', 'Gold'], ['silver', 'Silver'], ['solved', 'Solved'], ['miss', 'Miss']];
  function loadStats() {
    const s = readJSON(STATS_KEY, {});
    for (const k of ['played', 'solved', 'currentStreak', 'maxStreak']) if (typeof s[k] !== 'number') s[k] = 0;
    if (typeof s.lastWonDay !== 'number') s.lastWonDay = -999;
    if (typeof s.lastPlayedDay !== 'number') s.lastPlayedDay = -999;
    if (!s.dist || typeof s.dist !== 'object') s.dist = {};
    GRADE_KEYS.forEach(([k]) => { if (typeof s.dist[k] !== 'number') s.dist[k] = 0; });
    return s;
  }
  const streakNow = (s) => (s.lastWonDay >= dayNumber() - 1 ? s.currentStreak : 0);
  // Gold is par or better, Silver up to 2 over.
  const gradeKey = (d) => (d <= 0 ? 'gold' : d <= 2 ? 'silver' : 'solved');
  const gradeName = (d) => ({ gold: 'GOLD', silver: 'SILVER', solved: 'SOLVED' })[gradeKey(d)];
  function markPlayed() {
    if (activeDay !== dayNumber()) return;
    const s = loadStats();
    if (s.lastPlayedDay === activeDay) return;
    s.played++;
    s.lastPlayedDay = activeDay;
    writeJSON(STATS_KEY, s);
  }
  // Only today's first solve counts; replays and archive solves are just for fun.
  function recordWin(d) {
    const day = dayNumber();
    if (activeDay !== day) return;
    const s = loadStats();
    if (s.lastWonDay === day) return;
    if (s.lastPlayedDay !== day) { s.played++; s.lastPlayedDay = day; }
    s.solved++;
    s.currentStreak = s.lastWonDay === day - 1 ? s.currentStreak + 1 : 1;
    s.maxStreak = Math.max(s.maxStreak, s.currentStreak);
    s.dist[gradeKey(d)]++;
    s.lastWonDay = day;
    writeJSON(STATS_KEY, s);
  }
  function renderStats(prefix, s, curKey) {
    $(prefix + 'Played').textContent = s.played;
    $(prefix + 'Streak').textContent = streakNow(s);
    $(prefix + 'Max').textContent = s.maxStreak;
    if ($(prefix + 'Win')) $(prefix + 'Win').textContent = s.played ? Math.round((s.solved / s.played) * 100) : 0;
    const dist = { ...s.dist, miss: Math.max(0, s.played - s.solved - (s.lastPlayedDay === dayNumber() && s.lastWonDay !== dayNumber() ? 1 : 0)) };
    const max = Math.max(1, ...GRADE_KEYS.map(([k]) => dist[k] || 0));
    $(prefix + 'Dist').innerHTML = s.played === 0
      ? '<div class="sempty">Connect today\'s network to start your distribution.</div>'
      : GRADE_KEYS.map(([k, l]) => {
        const n = dist[k] || 0;
        const w = Math.max(10, (n / max) * 100);
        return `<div class="gd${k === curKey ? ' cur' : ''}"><span class="gl">${l}</span><div class="gb" style="width:${w}%">${n}</div></div>`;
      }).join('');
  }

  /* ---------------- Clock (as in Typeset) ----------------
     Runs while the board is on screen and unsolved; pauses while the tab is hidden.
     Undo and reset never rewind it, so the time a solve took is the leaderboard's tiebreak. */
  let runningSince = 0;
  const elapsedNow = () => (game ? game.time || 0 : 0) + (runningSince ? Date.now() - runningSince : 0);
  const onToday = () => $('readyModal').classList.contains('show');
  function startClock() { if (game && !game.won && !runningSince && !document.hidden && !onToday()) runningSince = Date.now(); }
  function pauseClock() { if (runningSince) { game.time = (game.time || 0) + Date.now() - runningSince; runningSince = 0; } }
  const fmtTime = (sec) => `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
  function renderClock() {
    const txt = fmtTime(Math.floor(elapsedNow() / 1000));
    if ($('clock').textContent !== txt) $('clock').textContent = txt;
  }
  setInterval(() => { if (runningSince) renderClock(); }, 250);
  let resumeOnReturn = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { resumeOnReturn = !!runningSince; if (runningSince) { pauseClock(); saveState(); } }
    else if (resumeOnReturn) { resumeOnReturn = false; startClock(); }
  });
  window.addEventListener('pagehide', () => { if (runningSince) { pauseClock(); saveState(); } });

  /* ---------------- Board ----------------
     An SVG on a 700-unit square: cell (r, c) is centred at (c·100 + 50, r·100 + 50).
     Warm nodes are circles, cool nodes rounded squares, so polarity never rests on
     colour alone. Redrawn whole on every change: a board is at most ~30 pieces. */
  const CELL = 100, R = 36;
  const cx = (n) => n.c * CELL + CELL / 2;
  const cy = (n) => n.r * CELL + CELL / 2;
  const svgEl = (tag, attrs, cls) => `<${tag}${cls ? ` class="${cls}"` : ''} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`;

  function tetherSVG(e, v, cls) {
    const A = puzzle.nodes[e.a], B = puzzle.nodes[e.b];
    const [x1, y1, x2, y2] = [cx(A), cy(A), cx(B), cy(B)];
    const ox = e.dir === 'v' ? 8 : 0, oy = e.dir === 'h' ? 8 : 0;
    const lines = v === 2
      ? svgEl('line', { x1: x1 - ox, y1: y1 - oy, x2: x2 - ox, y2: y2 - oy }) + svgEl('line', { x1: x1 + ox, y1: y1 + oy, x2: x2 + ox, y2: y2 + oy })
      : svgEl('line', { x1, y1, x2, y2 });
    return `<g class="teth${v === 2 ? ' dbl' : ''}${cls}">${lines}</g>`;
  }

  function nodeSVG(n, i, s) {
    const x = cx(n), y = cy(n);
    const d = s - n.q;
    const cls = ['node', n.w ? 'warm' : 'cool'];
    if (d === 0) cls.push('met');
    if (d > 0) cls.push('over');
    if (i === selected) cls.push('sel');
    if (hint && hint.kind === 'next' && (puzzle.g.edges[hint.e].a === i || puzzle.g.edges[hint.e].b === i)) cls.push('hint');
    const body = n.w ? svgEl('circle', { cx: x, cy: y, r: R }, 'body') : svgEl('rect', { x: x - R + 3, y: y - R + 3, width: 2 * R - 6, height: 2 * R - 6, rx: 12 }, 'body');
    const ring = n.w ? svgEl('circle', { cx: x, cy: y, r: R + 9 }, 'ring') : svgEl('rect', { x: x - R - 6, y: y - R - 6, width: 2 * R + 12, height: 2 * R + 12, rx: 18 }, 'ring');
    let badge = '';
    if (d === 0) badge = `<g class="badge ok">${svgEl('circle', { cx: x + 30, cy: y - 30, r: 13 })}<path d="M${x + 24} ${y - 30}l4.5 4.5 8-8.5"/></g>`;
    else if (d > 0) badge = `<g class="badge over">${svgEl('rect', { x: x + 12, y: y - 46, width: 38, height: 26, rx: 13 })}<text x="${x + 31}" y="${y - 33}">+${d}</text></g>`;
    const label = `${n.w ? 'Warm' : 'Cool'} node, needs ${n.q}, has ${s}`;
    return `<g class="${cls.join(' ')}" data-node="${i}" role="img" aria-label="${label}">${ring}${body}<text x="${x}" y="${y}">${n.q}</text>${badge}</g>`;
  }

  function renderBoard() {
    const g = puzzle.g;
    const s = sums();
    const parts = [];
    for (let r = 0; r < E.SIZE; r++) for (let c = 0; c < E.SIZE; c++) {
      if (g.at[r * E.SIZE + c] < 0) parts.push(svgEl('circle', { cx: c * CELL + 50, cy: r * CELL + 50, r: 4 }, 'dot'));
    }
    // lanes: the pairs you could tether, shown for the picked node; hints and slips draw here too
    g.edges.forEach((e) => {
      const A = puzzle.nodes[e.a], B = puzzle.nodes[e.b];
      let cls = 'lane';
      if (hint && hint.e === e.id) cls += hint.kind === 'wrong' ? ' wrong' : ' hint';
      else if (flash.includes(e.id)) cls += ' wrong';
      else if (selected >= 0 && (e.a === selected || e.b === selected) && !game.vals[e.id]) cls += ' on';
      parts.push(svgEl('line', { x1: cx(A), y1: cy(A), x2: cx(B), y2: cy(B) }, cls));
    });
    g.edges.forEach((e) => {
      const v = game.vals[e.id];
      if (v) parts.push(tetherSVG(e, v, (e.id === lastEdge && !reduceMotion ? ' new' : '') + (game.won ? ' won' : '')));
    });
    parts.push('<g id="ghost" class="ghost"></g>');
    puzzle.nodes.forEach((n, i) => parts.push(nodeSVG(n, i, s[i])));
    $('board').innerHTML = parts.join('');
    lastEdge = -1;
  }

  /* ---------------- Status card & stats row ---------------- */
  function renderStatus() {
    const line = $('statusLine');
    const s = sums();
    const total = puzzle.nodes.length;
    const met = s.filter((v, i) => v === puzzle.nodes[i].q).length;
    const overN = s.filter((v, i) => v > puzzle.nodes[i].q).length;
    const anyTether = game.vals.some((v) => v > 0);
    if (game.won) { line.innerHTML = '<span class="ok">Connected. See you tomorrow.</span>'; return; }
    if (statusMsg) { line.innerHTML = statusMsg; return; }
    if (!anyTether) { line.innerHTML = '<span class="ph">Drag from a node to its neighbour to lay a tether</span>'; return; }
    if (met === total) {
      const k = E.pieces(puzzle.g, game.vals);
      line.innerHTML = `<span class="bad">Every number is met, but the network is in ${k} pieces.</span>`;
      return;
    }
    if (overN) { line.innerHTML = `<span class="bad">${overN} node${overN > 1 ? 's are' : ' is'} over ${overN > 1 ? 'their numbers' : 'its number'}.</span>`; return; }
    line.innerHTML = `${met} of ${total} nodes met`;
  }
  let statusMsg = '';
  function say(html) { statusMsg = html; renderStatus(); }

  function renderHud() {
    const s = sums();
    const met = s.filter((v, i) => v === puzzle.nodes[i].q).length;
    $('moves').textContent = game.moves;
    $('par').textContent = puzzle.par;
    $('metCount').textContent = `${met}/${puzzle.nodes.length}`;
    $('metCount').parentElement.classList.toggle('ok', game.won);
    $('moves').parentElement.classList.toggle('over', game.moves > puzzle.par);
    const done = game.won;
    $('undoBtn').disabled = done || !game.history.length;
    $('resetBtn').disabled = done || !canReset();
    $('hintBtn').disabled = done;
    $('hintBtn').title = game.hints ? `Hints used: ${game.hints} (each adds 1 to your score)` : 'Each hint adds 1 to your score';
    renderClock();
  }

  const DIFF_LABELS = ['', 'Easy', 'Medium', 'Hard'];
  const starsHTML = (n) => `<span class="stars">${'★'.repeat(n)}${'☆'.repeat(3 - n)}</span>`;
  function renderHeader() {
    const today = dayNumber();
    $('dateLabel').textContent = `#${activeDay + 1}${activeDay !== today ? ' · Archive' : ''}`;
    $('difficulty').innerHTML = `${starsHTML(puzzle.stars)} ${DIFF_LABELS[puzzle.stars]}`;
  }

  function renderAll() {
    renderBoard();
    renderStatus();
    renderHud();
  }

  /* ---------------- Toast ---------------- */
  let toastTimer;
  function toast(msg, bad) {
    const t = $('toast');
    t.textContent = msg;
    t.className = `toast show${bad ? ' bad' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast'; }, 1800);
  }

  /* ---------------- Moves ----------------
     A tap cycles a pair through the counts its colours allow (single, double, none;
     or double, none for warm + cool). Every tap is a move; Undo takes the last one
     back, move and all, as in the other workshop games. Reset clears the board
     and the move count (Undo brings both back); hints and the clock stay. A tether that would cross another is refused and
     costs nothing. */
  function shake() {
    const w = $('boardWrap');
    w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake');
    if (navigator.vibrate) navigator.vibrate(30);
  }
  function tap(id) {
    if (game.won || id < 0) return;
    const e = puzzle.g.edges[id];
    const from = game.vals[id];
    const to = E.nextValue(e, from);
    if (from === 0 && to > 0) {
      const block = E.blockers(puzzle.g, game.vals, id);
      if (block.length) {
        flash = block;
        shake();
        say('<span class="bad">Tethers can\'t cross.</span>');
        renderBoard();
        setTimeout(() => { flash = []; statusMsg = ''; if (game) renderAll(); }, 900);
        return;
      }
    }
    apply(id, to, { e: id, from });
  }
  function apply(id, to, record) {
    game.vals[id] = to;
    game.moves++;
    game.history.push({ ...record, m: 1 });
    lastEdge = to > 0 ? id : -1;
    afterMove();
  }
  function afterMove() {
    hint = null;
    statusMsg = '';
    selected = -1;
    markPlayed();
    if (E.isSolved(puzzle.g, game.vals)) win();
    saveState();
    renderAll();
  }
  function undoMove() {
    if (game.won || !game.history.length) return;
    const h = game.history.pop();
    if (h.reset) game.vals = h.reset.slice();
    else game.vals[h.e] = h.from;
    // takes back what the move cost (a reset's is negative: it gives back the moves it cleared; saves from before `m` counted every tap)
    game.moves = Math.max(0, game.moves - (h.m !== undefined ? h.m : h.reset ? 0 : 1));
    afterMove();
  }
  const canReset = () => game.moves > 0 || game.vals.some((v) => v > 0);
  function resetBoard() {
    if (game.won || !canReset()) return;
    game.history.push({ reset: game.vals.slice(), m: -game.moves }); // Undo brings back the board and its moves
    game.vals = game.vals.map(() => 0);
    game.moves = 0;
    afterMove();
    toast('Back to the start. Undo brings it back.');
  }

  function win() {
    game.won = true;
    pauseClock();
    recordWin(over());
    lbRecordFirstWin();
    setTimeout(showWin, reduceMotion ? 200 : 900);
  }

  /* ---------------- Input ----------------
     Drag from a node toward a neighbour; or tap a node, then its partner; or tap
     the gap between two nodes. Pointer events cover mouse, touch and pen. */
  function toBoard(ev) {
    const svg = $('board');
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const m = svg.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 0, y: 0 };
  }
  function nodeAt(p) {
    let best = -1, bd = 48 * 48;
    puzzle.nodes.forEach((n, i) => {
      const d = (cx(n) - p.x) ** 2 + (cy(n) - p.y) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  /** The pair whose gap the point sits in (between the two nodes, close to the line). */
  function edgeAt(p) {
    let best = -1, bd = 34;
    puzzle.g.edges.forEach((e) => {
      const A = puzzle.nodes[e.a], B = puzzle.nodes[e.b];
      const [along, across, lo, hi] = e.dir === 'h' ? [p.x, Math.abs(p.y - cy(A)), cx(A), cx(B)] : [p.y, Math.abs(p.x - cx(A)), cy(A), cy(B)];
      if (along > lo + R * 0.6 && along < hi - R * 0.6 && across < bd) { bd = across; best = e.id; }
    });
    return best;
  }
  /** The pair leaving node i in the direction of (dx, dy), if any. */
  function edgeToward(i, dx, dy) {
    const horiz = Math.abs(dx) > Math.abs(dy);
    for (const id of puzzle.g.inc[i]) {
      const e = puzzle.g.edges[id];
      const j = e.a === i ? e.b : e.a;
      const A = puzzle.nodes[i], B = puzzle.nodes[j];
      if (horiz && A.r === B.r && Math.sign(B.c - A.c) === Math.sign(dx)) return { id, j };
      if (!horiz && A.c === B.c && Math.sign(B.r - A.r) === Math.sign(dy)) return { id, j };
    }
    return null;
  }
  let drag = null;
  const DRAG_MIN = 26;
  $('board').addEventListener('pointerdown', (ev) => {
    if (!game || game.won) return;
    const p = toBoard(ev);
    drag = { node: nodeAt(p), x: p.x, y: p.y, moved: false, target: null };
    try { $('board').setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  });
  $('board').addEventListener('pointermove', (ev) => {
    if (!drag || drag.node < 0) return;
    const p = toBoard(ev);
    const dx = p.x - drag.x, dy = p.y - drag.y;
    if (Math.hypot(dx, dy) < DRAG_MIN) return;
    drag.moved = true;
    drag.target = edgeToward(drag.node, dx, dy);
    const A = puzzle.nodes[drag.node];
    const ghost = $('ghost');
    if (!ghost) return;
    if (drag.target) {
      const B = puzzle.nodes[drag.target.j];
      ghost.innerHTML = svgEl('line', { x1: cx(A), y1: cy(A), x2: cx(B), y2: cy(B) });
    } else {
      const horiz = Math.abs(dx) > Math.abs(dy);
      ghost.innerHTML = svgEl('line', { x1: cx(A), y1: cy(A), x2: horiz ? p.x : cx(A), y2: horiz ? cy(A) : p.y });
    }
  });
  function endDrag(ev, cancelled) {
    if (!drag) return;
    const d = drag;
    drag = null;
    const ghost = $('ghost');
    if (ghost) ghost.innerHTML = '';
    if (cancelled || !game || game.won) return;
    if (d.moved) {
      if (d.target) tap(d.target.id);
      return;
    }
    const p = toBoard(ev);
    const i = nodeAt(p);
    if (i >= 0) {
      if (selected >= 0 && selected !== i) {
        const id = puzzle.g.edgeOf(selected, i);
        if (id >= 0) { selected = -1; tap(id); return; }
      }
      selected = selected === i ? -1 : i;
      renderBoard();
      return;
    }
    const id = edgeAt(p);
    selected = -1;
    if (id >= 0) tap(id);
    else renderBoard();
  }
  $('board').addEventListener('pointerup', (ev) => endDrag(ev, false));
  $('board').addEventListener('pointercancel', (ev) => endDrag(ev, true));

  /* ---------------- Hint ----------------
     First a tether that can't be right (a pair that should be empty, or one with too
     many); otherwise the next tether a careful solver would be sure of. Each one adds 1. */
  function showHint() {
    if (game.won) return;
    if (hint) { toast('Your hint is on the board.'); return; }
    const g = puzzle.g, sol = puzzle.sol, vals = game.vals;
    const wrong = g.edges.find((e) => vals[e.id] > 0 && (sol[e.id] === 0 || vals[e.id] > sol[e.id]));
    if (wrong) {
      hint = { kind: 'wrong', e: wrong.id };
      statusMsg = sol[wrong.id] === 0 ? '<span class="gd">This pair stays empty.</span>' : '<span class="gd">This pair has one tether too many.</span>';
    } else {
      const step = traceOf().find((t) => t.v > 0 && vals[t.e] !== sol[t.e]);
      if (!step) return;
      hint = { kind: 'next', e: step.e };
      statusMsg = `<span class="gd">${step.v === 2 ? 'A double tether' : 'A single tether'} joins these two.</span>`;
    }
    game.hints++;
    saveState();
    renderAll();
  }

  /* ---------------- Win modal ---------------- */
  function shareText() {
    const d = over();
    const g = gradeName(d);
    const label = g.charAt(0) + g.slice(1).toLowerCase();
    const hints = game.hints > 0 ? ` · 💡${game.hints}` : '';
    // the layout only, never the tethers: 🟠 warm, 🟦 cool
    const rows = [];
    for (let r = 0; r < E.SIZE; r++) {
      let row = '';
      for (let c = 0; c < E.SIZE; c++) {
        const i = puzzle.g.at[r * E.SIZE + c];
        row += i < 0 ? '⬜' : puzzle.nodes[i].w ? '🟠' : '🟦';
      }
      rows.push(row);
    }
    return `TETHER #${String(activeDay + 1).padStart(3, '0')}\n🔗 ${label} · ${game.moves} moves (par ${puzzle.par})${hints}\n${rows.join('\n')}`;
  }

  let countdownTimer;
  function nextBoardIn() {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const s = Math.max(0, Math.floor((nextMidnight - now) / 1000));
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }

  function showWin() {
    const d = over();
    $('grade').textContent = gradeName(d);
    $('winTitle').textContent = perfect(d) ? 'Perfect network' : 'Connected';
    $('winMoves').textContent = `${game.moves} move${game.moves === 1 ? '' : 's'}`;
    const tethers = game.vals.reduce((s, v) => s + v, 0);
    $('breakdown').innerHTML =
      `Par ${puzzle.par} · ${tethers} tethers · ${puzzle.nodes.length} nodes${game.hints ? ` · ${game.hints} hint${game.hints > 1 ? 's' : ''}` : ''}<br>` +
      (perfect(d) ? 'Not a single wasted move.' : d < 0 ? `${-d} under par.` : d === 0 ? 'Right on par.' : d <= 2 ? `Just ${d} over par.` : 'Every node met, one network.');
    renderStats('st', loadStats(), activeDay === dayNumber() ? gradeKey(d) : null);
    $('share').textContent = shareText();
    $('retryBtn').hidden = perfect(d);
    $('retryBtn').textContent = d <= 0 ? 'Try for perfect' : 'Try for par';
    lbAfterWin();
    $('countdown').textContent = nextBoardIn();
    clearInterval(countdownTimer);
    countdownTimer = setInterval(() => { $('countdown').textContent = nextBoardIn(); }, 1000);
    openModal($('winModal'));
  }
  // Replay from an empty board. Only the first win counts, so this is just for the satisfaction.
  function retry() {
    closeModal($('winModal'));
    game = freshGame();
    hint = null; selected = -1; statusMsg = '';
    saveState();
    renderAll();
    startClock();
  }

  async function shareResult() {
    const text = $('share').textContent;
    if (navigator.share && navigator.canShare && navigator.canShare({ text })) {
      try { await navigator.share({ text }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
    }
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); toast('Result copied!'); return; } catch (e) { /* fall through */ }
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast('Result copied!');
    } catch (e) { toast('Copy failed', true); }
  }

  /* ---------------- Daily leaderboard (as in Fulcrum, Typeset and Cascade) ----------------
     One public board per day, stored in the workshop's Firebase under
     tether/daily/{day}/{playerId}. Only the first win on today's puzzle posts
     (replays and archive solves never do). Score = moves + hints, lower is
     better; ties go to the faster solve. */
  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyD5C8uPGGb_jMuA0ceP5VlWChMV-Ggfles',
    authDomain: 'tumbler-51e42.firebaseapp.com',
    databaseURL: 'https://tumbler-51e42-default-rtdb.asia-southeast1.firebasedatabase.app/',
    projectId: 'tumbler-51e42',
    appId: '1:907072959576:web:641facf27c204c7bb8862d',
  };
  const LB_ROOT = 'tether';
  const LB_PID_KEY = 'tether_pid';
  const LB_NAME_KEY = 'tether_name';
  const LB_POSTED_KEY = 'tether_lb_posted';
  const LB_ASKED_KEY = 'tether_lb_asked';
  const LB_ENTRY_KEY = 'tether_lb_entry'; // { day, entry }: today's first win, which is what posts
  const LB_SHOW = 50;
  const LB_TIMEOUT = 8000;
  const lbGet = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const lbSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } };
  const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  let lbName = cleanName(lbGet(LB_NAME_KEY));
  let lbPidCache = '';
  function lbPid() {
    if (lbPidCache) return lbPidCache;
    let id = lbGet(LB_PID_KEY);
    if (!/^[a-z0-9]{12,}$/.test(id)) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => (b % 36).toString(36)).join('');
      lbSet(LB_PID_KEY, id);
    }
    return (lbPidCache = id);
  }
  function lbSetName(n) { lbName = n; lbSet(LB_NAME_KEY, n); }
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  // Firebase reads never reject while offline — they just wait — so every call gets a deadline.
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  let lbDbPromise = null;
  function lbDb() {
    if (!lbDbPromise) {
      const base = 'https://www.gstatic.com/firebasejs/10.7.1/';
      lbDbPromise = loadScript(`${base}firebase-app-compat.js`)
        .then(() => loadScript(`${base}firebase-database-compat.js`))
        .then(() => (firebase.apps.length ? firebase.app() : firebase.initializeApp(FIREBASE_CONFIG)).database())
        .catch((e) => { lbDbPromise = null; throw e; });
    }
    return withTimeout(lbDbPromise, LB_TIMEOUT);
  }
  async function markVisit() {
    try {
      const db = await lbDb();
      const profile = { lastUpdated: firebase.database.ServerValue.TIMESTAMP };
      if (lbName) profile.name = lbName;
      await withTimeout(db.ref(`${LB_ROOT}/userProfile/${lbPid()}`).update(profile), LB_TIMEOUT);
    } catch (e) { /* Visit tracking is best effort and must not block the game. */ }
  }
  async function lbPost(day, entry) {
    const db = await lbDb();
    const ref = db.ref(`${LB_ROOT}/daily/${day}/${lbPid()}`);
    const row = { ...entry, at: firebase.database.ServerValue.TIMESTAMP };
    await withTimeout(ref.transaction((cur) => (cur === null ? row : undefined)), LB_TIMEOUT); // first result stands
    lbSet(LB_POSTED_KEY, String(day));
    void markVisit(); // a posted score always comes with a profile
  }
  async function lbFetch(day) {
    const db = await lbDb();
    const snap = await withTimeout(db.ref(`${LB_ROOT}/daily/${day}`).once('value'), LB_TIMEOUT);
    const rows = [];
    snap.forEach((c) => {
      const v = c.val() || {};
      if (typeof v.s === 'number') rows.push({ pid: c.key, n: cleanName(v.n) || 'Anonymous', s: v.s | 0, h: v.h | 0, t: v.t | 0, at: +v.at || 0 });
    });
    rows.sort((a, b) => a.s - b.s || a.t - b.t || a.at - b.at);
    return rows;
  }
  const hintTag = (h) => (h > 0 ? `💡${h}` : '');
  function lbRow(r, rank, me) {
    const el = document.createElement('div');
    el.className = `lb-row${r.pid === me ? ' you' : ''}`;
    el.innerHTML = `<span class="lr">${rank}</span><span class="ln"></span><span class="lm">${hintTag(r.h)}</span>` +
      `<span class="ls">${r.s}</span><span class="lt">${fmtTime(r.t)}</span>`;
    el.querySelector('.ln').textContent = r.n;
    if (r.pid === me) el.querySelector('.ln').insertAdjacentHTML('beforeend', '<small>You</small>');
    return el;
  }
  function renderLbYou(day) {
    const you = $('lbYou');
    const isToday = day === dayNumber();
    if (!lbName) { you.textContent = isToday ? "Connect today's network to put your name on the leaderboard." : ''; return; }
    you.innerHTML = 'Playing as <b></b> · <button class="lnk" type="button" id="lbRename">Change name</button>' +
      (!isToday || lbGet(LB_POSTED_KEY) === String(day) ? '' : "<br>Connect today's network to post your score.");
    you.querySelector('b').textContent = lbName;
    $('lbRename').onclick = () => openNameCard('rename', dayNumber(), null); // a rename only touches today's entry
  }
  // ago: 0 = today's board, 1 = yesterday's (read-only — only today's live result ever posts).
  let lbReq = 0;
  let lbAgo = 0;
  async function openLeaderboard(ago = 0) {
    const today = Math.max(0, dayNumber());
    if (today < 1) ago = 0;
    lbAgo = ago;
    const day = today - ago;
    const list = $('lbList');
    const req = ++lbReq;
    document.querySelector('.lb-tabs').hidden = today < 1; // launch day: nothing to look back on
    document.querySelectorAll('.lb-tab').forEach((t) => {
      const on = Number(t.dataset.ago) === ago;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', on);
    });
    const p = day === activeDay ? puzzle : puzzleForDay(day);
    $('lbSub').innerHTML = `Network #${day + 1} · ${fmtDate(day, { month: 'short', day: 'numeric' })} · <span class="stars">${'★'.repeat(p.stars)}</span> · Par ${p.par}<br>Ranked by score (moves + hints), then time`;
    list.innerHTML = '<div class="lb-empty">Loading…</div>';
    renderLbYou(day);
    openModal($('lbModal'));
    try {
      const rows = await lbFetch(day);
      const me = lbPid();
      if (req !== lbReq) return; // the player switched tabs while this was loading
      list.innerHTML = '';
      if (!rows.length) { list.innerHTML = `<div class="lb-empty">${ago ? "No one connected yesterday's network." : "No one's on the board yet. Connect today's network to be first."}</div>`; return; }
      rows.slice(0, LB_SHOW).forEach((r, i) => list.appendChild(lbRow(r, i + 1, me)));
      const mine = rows.findIndex((r) => r.pid === me);
      if (mine >= LB_SHOW) { const el = lbRow(rows[mine], mine + 1, me); el.classList.add('gap'); list.appendChild(el); }
    } catch (e) {
      if (req !== lbReq) return;
      list.innerHTML = '<div class="lb-empty">Couldn\'t reach the leaderboard. Check your connection and try again.</div>';
    }
  }
  // The first win on today's board is the one that counts, even if the player replays for par.
  function lbRecordFirstWin() {
    const day = dayNumber();
    if (activeDay !== day || lbEntryFor(day)) return;
    writeJSON(LB_ENTRY_KEY, { day, entry: { s: game.moves + game.hints, mv: game.moves, h: game.hints, t: Math.round(game.time / 1000) } });
    // today's report card: a wrong tether costs two moves, so the card counts slips, not moves
    const d = over();
    if (window.WorkshopGames) WorkshopGames.record('tether', { golf: Math.ceil(d / 2), label: gradeName(d) });
  }
  function lbEntryFor(day) {
    const e = readJSON(LB_ENTRY_KEY, null);
    return e && e.day === day && e.entry ? e.entry : null;
  }
  // Win card: today's first win posts itself once a name is known; archive replays never post.
  // With no name yet, the name card opens over the result once per day.
  function lbAfterWin() {
    const day = dayNumber();
    const box = $('lbJoin');
    const entry = activeDay === day ? lbEntryFor(day) : null;
    box.hidden = !entry;
    if (!entry) return;
    if (lbGet(LB_POSTED_KEY) === String(day)) { lbShowRank(day); return; }
    if (lbName) { lbSubmit(day, entry); return; }
    lbShowJoinLink(day, entry);
    if (lbGet(LB_ASKED_KEY) === String(day)) return;
    lbSet(LB_ASKED_KEY, String(day));
    // let the result land first, then ask
    setTimeout(() => {
      if (activeDay === day && $('winModal').classList.contains('show')) openNameCard('join', day, entry);
    }, 700);
  }
  function lbShowJoinLink(day, entry) {
    $('lbJoinMsg').innerHTML = 'You\'re not on today\'s leaderboard yet. <button class="lnk" type="button" id="lbAdd">Add your name</button>';
    $('lbAdd').onclick = () => openNameCard('join', day, entry);
  }
  async function lbSubmit(day, entry) {
    const msg = $('lbJoinMsg');
    msg.textContent = "Posting to today's leaderboard…";
    try { await lbPost(day, { n: lbName, ...entry }); await lbShowRank(day); } catch (e) {
      msg.innerHTML = 'Couldn\'t reach the leaderboard. <button class="lnk" type="button" id="lbRetry">Try again</button>';
      $('lbRetry').onclick = () => lbSubmit(day, entry);
    }
  }
  async function lbShowRank(day) {
    const msg = $('lbJoinMsg');
    msg.textContent = "Checking today's leaderboard…";
    try {
      const rows = await lbFetch(day);
      const i = rows.findIndex((r) => r.pid === lbPid());
      msg.innerHTML = i < 0 ? "You're on today's leaderboard." : `You're <b>#${i + 1}</b> of ${rows.length} on today's leaderboard.`;
    } catch (e) { msg.textContent = "You're on today's leaderboard."; }
  }

  /* Name card: one dedicated step for joining the board (mode "join", with the
     result about to be posted shown as a preview row) and for renaming later. */
  let nameCtx = null;
  function renderNamePreview() {
    const n = cleanName($('nameInput').value);
    const ln = $('namePreview').querySelector('.ln');
    ln.textContent = n || 'Your name';
    ln.classList.toggle('ph', !n);
  }
  function openNameCard(mode, day, entry) {
    const join = mode === 'join';
    $('nameTitle').textContent = join ? 'Sign your network' : 'Change your name';
    $('nameText').textContent = join
      ? "Pick a name to post today's result. Everyone who connects today's network is ranked by score (moves + hints), then time."
      : 'This is the name other players see next to your result.';
    $('nameSave').textContent = join ? 'Post to leaderboard' : 'Save name';
    $('nameSkip').textContent = join ? 'Not now' : 'Cancel';
    const pv = $('namePreview');
    pv.hidden = !entry;
    if (entry) {
      pv.querySelector('.lm').textContent = hintTag(entry.h);
      pv.querySelector('.ls').textContent = entry.s;
      pv.querySelector('.lt').textContent = fmtTime(entry.t);
    }
    $('nameInput').value = lbName;
    $('nameInput').classList.remove('shake');
    renderNamePreview();
    openModal($('nameModal'));
    nameCtx = { mode, day, entry };
    setTimeout(() => $('nameInput').focus(), 60);
  }
  $('nameInput').addEventListener('input', () => { $('nameInput').classList.remove('shake'); renderNamePreview(); });
  $('nameForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('nameInput');
    const n = cleanName(input.value);
    if (!n) { input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); input.focus(); return; }
    const ctx = nameCtx;
    if (!ctx) return;
    lbSetName(n);
    closeModal($('nameModal'));
    if (ctx.mode === 'join') {
      if (ctx.day === dayNumber()) lbSubmit(ctx.day, ctx.entry);
      return;
    }
    if (lbGet(LB_POSTED_KEY) === String(ctx.day)) {
      try { const db = await lbDb(); await withTimeout(db.ref(`${LB_ROOT}/daily/${ctx.day}/${lbPid()}/n`).set(n), LB_TIMEOUT); } catch (err) { toast("Couldn't update your name", true); }
    }
    openLeaderboard(lbAgo);
  });
  $('lbBtn').addEventListener('click', () => openLeaderboard());
  $('lbJoinOpen').addEventListener('click', () => openLeaderboard());
  document.querySelectorAll('.lb-tab').forEach((t) => t.addEventListener('click', () => openLeaderboard(Number(t.dataset.ago))));

  /* ---------------- Modals ---------------- */
  function openModal(m) { m.classList.add('show'); }
  function closeModal(m) {
    m.classList.remove('show');
    if (m.id === 'winModal') clearInterval(countdownTimer);
    if (m.id === 'rulesModal') { try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* ignore */ } startClock(); }
    if (m.id === 'nameModal') nameCtx = null;
  }
  document.querySelectorAll('.modal').forEach((m) => {
    m.addEventListener('click', (e) => {
      if (m.id === 'readyModal') return;
      if (e.target === m || e.target.closest('.x-close') || e.target.closest('[data-close]')) closeModal(m);
    });
  });
  // A card that scrolls grows a scrollbar under the pinned x; --sbw shifts the x
  // left of it so it never covers (or swallows clicks meant for) the bar.
  const sbObs = new ResizeObserver((es) => es.forEach(({ target: w }) =>
    w.parentElement.style.setProperty('--sbw', `${w.offsetWidth - w.clientWidth}px`)));
  document.querySelectorAll('.win-wrap > .win').forEach((w) => sbObs.observe(w));

  // How to play: Typeset-style deck
  const slides = [...document.querySelectorAll('#rulesModal .slide')];
  let slideAt = 0;
  function showSlide(n) {
    slideAt = n;
    slides.forEach((s, k) => s.classList.toggle('on', k === n));
    $('deckDots').innerHTML = slides.map((_, k) => `<button type="button" class="${k === n ? 'on' : ''}" aria-label="Slide ${k + 1}"></button>`).join('');
    $('deckDots').querySelectorAll('button').forEach((b, k) => b.addEventListener('click', () => showSlide(k)));
    $('deckNext').textContent = n === slides.length - 1 ? 'Got it — let’s play' : 'Next';
  }
  $('deckNext').addEventListener('click', () => {
    if (slideAt < slides.length - 1) showSlide(slideAt + 1);
    else closeModal($('rulesModal'));
  });
  $('helpBtn').addEventListener('click', () => { pauseClock(); openModal($('rulesModal')); showSlide(0); });
  $('statsBtn').addEventListener('click', () => { renderStats('sm', loadStats(), null); openModal($('statsModal')); });
  $('gamesBtn').addEventListener('click', () => openModal($('gamesModal')));

  function buildArchive() {
    const today = Math.max(0, dayNumber());
    const saves = readJSON(SAVE_KEY, {});
    const list = $('archList');
    list.innerHTML = '';
    for (let day = today; day >= 0; day--) {
      const s = saves[day];
      const solved = s && s.won;
      const started = s && !s.won && s.moves > 0;
      const row = document.createElement('button');
      row.className = `arch-row${day === activeDay ? ' current' : ''}`;
      const badge = day === today ? '<span class="atoday">Today</span>' : '';
      const status = solved ? '<span class="as done">✓</span>' : started ? '<span class="as">▶</span>' : '<span class="as"></span>';
      row.innerHTML = `<span class="an">#${day + 1}</span><span class="ad">${fmtDate(day, { weekday: 'short', month: 'short', day: 'numeric' })}</span>${badge}${status}`;
      row.addEventListener('click', () => { closeModal($('archiveModal')); loadDay(day); });
      list.appendChild(row);
    }
  }
  $('calBtn').addEventListener('click', () => { buildArchive(); openModal($('archiveModal')); });

  $('hintBtn').addEventListener('click', showHint);
  $('undoBtn').addEventListener('click', undoMove);
  $('resetBtn').addEventListener('click', resetBoard);
  $('retryBtn').addEventListener('click', retry);
  $('copyBtn').addEventListener('click', shareResult);

  /* ---------------- Boot ---------------- */
  function loadDay(day) {
    if (game) { pauseClock(); saveState(); }
    activeDay = day;
    puzzle = puzzleForDay(day);
    if (new URLSearchParams(location.search).has('debug')) {
      console.info(`Tether #${day + 1} (${puzzle.dateKey}, ${puzzle.difficulty}) par ${puzzle.par}, answer:`,
        puzzle.g.edges.filter((e) => puzzle.sol[e.id]).map((e) => `${puzzle.nodes[e.a].r}${puzzle.nodes[e.a].c}${puzzle.sol[e.id] === 2 ? '=' : '-'}${puzzle.nodes[e.b].r}${puzzle.nodes[e.b].c}`).join(' '));
    }
    const saved = loadState(day);
    game = saved ? { ...freshGame(), ...saved } : freshGame();
    selected = -1; hint = null; statusMsg = '';
    showBoard();
    if (game.won) setTimeout(showWin, 600);
    else showReady(); // the clock starts from the Today page, not on load
  }

  /* ---------------- Today page ----------------
     The front page: today's network, the streak, the last five days and the other
     games. The board waits behind it and the clock starts from Play. */
  const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
  const ICON_FLAME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5.5 1 1 1.5 2 1.5 3 1-1.5 1.5-4.5 1.5-7.5z"/></svg>';
  const DAY_GRADE = { gold: 'Gold', silver: 'Silver', solved: 'Solved' };
  function dayGrade(day, save) {
    try { return DAY_GRADE[gradeKey(save.moves + save.hints - puzzleForDay(day).par)]; } catch (e) { return 'Solved'; }
  }
  function renderDays() {
    const today = dayNumber();
    const saves = readJSON(SAVE_KEY, {});
    const cells = [];
    for (let day = today; day > today - 5; day--) {
      if (day < 0) { cells.push('<span class="day none" aria-hidden="true"></span>'); continue; }
      const sv = saves[day];
      const name = day === today ? 'Today' : fmtDate(day, { weekday: 'short' });
      let cls = 'day', dot = '', txt;
      if (sv && sv.won) { dot = ICON_CHECK; txt = dayGrade(day, sv); }
      else if (day === today) { cls += ' today'; txt = sv && sv.moves ? 'Resume' : 'Play'; }
      else if (sv && sv.moves) { cls += ' miss'; txt = 'Open'; }
      else { cls += ' miss'; dot = ICON_X; txt = 'Miss'; }
      if (day === today && sv && sv.won) cls += ' today won';
      cells.push(`<button class="${cls}" type="button" data-day="${day}" aria-label="${name}: ${txt}"><span class="dl">${name}</span><span class="dd">${dot}</span><span class="dt">${txt}</span></button>`);
    }
    $('tdDays').innerHTML = cells.join('');
  }
  $('tdDays').addEventListener('click', (e) => {
    const b = e.target.closest('[data-day]');
    if (!b) return;
    const day = Number(b.dataset.day);
    if (day === activeDay) $('readyStart').click();
    else loadDay(day);
  });

  function showReady() {
    const today = dayNumber();
    const isToday = activeDay === today;
    const s = loadStats();
    const resuming = !game.won && (game.time > 0 || game.moves > 0);
    $('readyChip').textContent = `#${activeDay + 1} · ${fmtDate(activeDay, { weekday: 'short', day: 'numeric', month: 'short' })}`;
    $('readyTitle').textContent = isToday ? 'Today\'s network' : `Network #${activeDay + 1}`;
    $('readySub').innerHTML = `${starsHTML(puzzle.stars)} ${DIFF_LABELS[puzzle.stars]}`;
    $('readyFacts').innerHTML =
      `<span><b>Par ${puzzle.par}</b> · ${puzzle.nodes.length} nodes</span>` +
      '<span>Exact numbers, one network</span>' +
      '<span>Warm + cool tethers come in doubles</span>';
    $('readyText').textContent = game.won ? 'Solved. A new network lands at midnight.'
      : resuming ? 'The clock is paused. It picks up where you left off.'
        : isToday ? '' : 'Archive networks don\'t count toward your streak.';
    $('readyStart').textContent = game.won ? 'See result' : resuming ? 'Resume' : 'Play';
    const streak = streakNow(s);
    const pill = $('tdStreak');
    pill.classList.toggle('cold', !streak);
    pill.innerHTML = `${ICON_FLAME}${streak ? `${streak}-day streak` : 'Start a streak'}`;
    renderDays();
    openModal($('readyModal'));
    $('readyModal').scrollTop = 0;
  }
  $('readyStart').addEventListener('click', () => {
    closeModal($('readyModal'));
    if (game.won) { showWin(); return; }
    let seen = false;
    try { seen = !!localStorage.getItem(SEEN_KEY); } catch (e) { /* ignore */ }
    if (!seen) { openModal($('rulesModal')); showSlide(0); return; } // first visit: the rules, then the clock
    startClock();
  });
  $('backBtn').addEventListener('click', () => {
    pauseClock();
    saveState();
    showReady();
  });
  // Today's tool buttons stand in for the board's hidden corner buttons.
  document.querySelectorAll('[data-proxy]').forEach((b) =>
    b.addEventListener('click', () => $(b.dataset.proxy).click()));

  function showBoard() {
    renderHeader();
    renderAll();
  }

  function boot() {
    const asked = new URLSearchParams(location.search).get('date');
    const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? Math.max(0, dayForKey(asked)) : Math.max(0, dayNumber());
    showSlide(0);
    loadDay(day);
    void markVisit();
    $('loading').classList.add('gone');
    setTimeout(() => $('loading').remove(), 300);
  }

  requestAnimationFrame(() => setTimeout(boot, 30));
})();
