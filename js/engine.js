/* Tether — game engine.
 * Pure logic, no DOM: the rules, an exact solver that counts solutions, a
 * step-by-step logical solver (difficulty and hint order), and the seeded daily
 * generator. Runs in the browser (self.TetherEngine) and in Node (module.exports).
 *
 * Board: a 7×7 grid of nodes. A node is { r, c, q, w }: row, column, quota and
 * polarity (w = 1 warm, 0 cool). Two nodes in the same row or column with
 * nothing between them form a pair (an "edge"); an edge holds 0, 1 or 2 tethers.
 * Which counts a pair may hold depends on the two polarities (RULESETS).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TetherEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = 1; // generator version: bump to change every future board
  const SIZE = 7;

  // The tether counts a pair may hold, in the order a tap cycles through them.
  const RULESETS = {
    choice: { same: [0, 1, 2], opp: [0, 2] }, // Tether: warm–cool pairs only take a double
    fixed: { same: [0, 1], opp: [0, 2] },     // first draft: polarity sets the weight outright
    plain: { same: [0, 1, 2], opp: [0, 1, 2] }, // classic bridges: colours ignored
  };
  const RULES = 'choice';

  // Node count and spacing per difficulty. Which tier a board lands in is read off its
  // logical solve (gradeOf), and the colours are tuned toward the day's tier (tune).
  //   crowd: how often a node may sit right next to another
  const DIFFICULTY = {
    easy: { name: 'Easy', stars: 1, nodes: [9, 11], crowd: 0.2 },
    medium: { name: 'Medium', stars: 2, nodes: [11, 14], crowd: 0.35 },
    hard: { name: 'Hard', stars: 3, nodes: [13, 16], crowd: 0.5 },
  };
  // Sun … Sat, as in Fulcrum: Mon/Tue easy, Wed/Thu/Sat medium, Fri/Sun hard.
  const WEEK = ['hard', 'easy', 'easy', 'medium', 'medium', 'hard', 'medium'];

  /* ---------------- Seeded randomness ---------------- */
  function hashString(s) {
    let h = 1779033703 ^ s.length;
    for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------- Encoding ----------------
     Nodes: 4 characters each, "r c q w|c", e.g. "034w" = row 0, col 3, quota 4, warm.
     A solution: one digit per edge, in buildGraph's edge order. */
  const encodeNodes = (nodes) => nodes.map((n) => `${n.r}${n.c}${n.q}${n.w ? 'w' : 'c'}`).join('');
  function decodeNodes(s) {
    const out = [];
    for (let i = 0; i < s.length; i += 4) out.push({ r: +s[i], c: +s[i + 1], q: +s[i + 2], w: s[i + 3] === 'w' ? 1 : 0 });
    return out;
  }

  /* ---------------- Graph ----------------
     Edges join each node to the first node to its right and below. `cells` are the
     grid cells strictly between the two; a horizontal and a vertical edge cross
     when they share a cell. */
  function buildGraph(nodes, rules = RULES) {
    const set = RULESETS[rules];
    const at = new Int16Array(SIZE * SIZE).fill(-1);
    nodes.forEach((n, i) => { at[n.r * SIZE + n.c] = i; });
    const edges = [];
    const inc = nodes.map(() => []);
    const pair = new Map();
    nodes.forEach((n, i) => {
      for (const [dr, dc, dir] of [[0, 1, 'h'], [1, 0, 'v']]) {
        let r = n.r + dr, c = n.c + dc;
        const cells = [];
        while (r < SIZE && c < SIZE) {
          const j = at[r * SIZE + c];
          if (j >= 0) {
            const opts = set[nodes[i].w === nodes[j].w ? 'same' : 'opp'];
            const e = { id: edges.length, a: i, b: j, dir, cells, opts, cross: [] };
            edges.push(e);
            inc[i].push(e.id); inc[j].push(e.id);
            pair.set(i * 64 + j, e.id); pair.set(j * 64 + i, e.id);
            break;
          }
          cells.push(r * SIZE + c);
          r += dr; c += dc;
        }
      }
    });
    const hByCell = new Map();
    edges.forEach((e) => { if (e.dir === 'h') e.cells.forEach((k) => hByCell.set(k, e.id)); });
    edges.forEach((e) => {
      if (e.dir !== 'v') return;
      e.cells.forEach((k) => {
        const h = hByCell.get(k);
        if (h !== undefined) { e.cross.push(h); edges[h].cross.push(e.id); }
      });
    });
    return { nodes, edges, inc, at, pair, rules, edgeOf: (i, j) => { const id = pair.get(i * 64 + j); return id === undefined ? -1 : id; } };
  }

  /* ---------------- Domains & propagation ----------------
     A domain is a 3-bit mask per edge: bit v set = v tethers still possible. */
  const maskOf = (opts) => opts.reduce((m, v) => m | (1 << v), 0);
  const single = (m) => m === 1 || m === 2 || m === 4;
  const valOf = (m) => (m === 1 ? 0 : m === 2 ? 1 : 2);
  const initDomains = (g) => Uint8Array.from(g.edges, (e) => maskOf(e.opts));

  /** Level 1, one node: keep only edge values that appear in some way to make its quota exactly. */
  function nodeFilter(g, dom, i) {
    const es = g.inc[i];
    const q = g.nodes[i].q;
    const seen = new Uint8Array(es.length);
    const vals = new Array(es.length);
    let any = false;
    (function rec(k, sum) {
      if (sum > q) return;
      if (k === es.length) {
        if (sum === q) { any = true; for (let t = 0; t < es.length; t++) seen[t] |= 1 << vals[t]; }
        return;
      }
      const m = dom[es[k]];
      for (let v = 0; v <= 2; v++) if ((m >> v) & 1) { vals[k] = v; rec(k + 1, sum + v); }
    })(0, 0);
    if (!any) return -1;
    let changed = 0;
    for (let t = 0; t < es.length; t++) {
      const nm = dom[es[t]] & seen[t];
      if (nm !== dom[es[t]]) { dom[es[t]] = nm; changed = 1; }
    }
    return changed;
  }

  /** Level 1, crossings: a tether that must exist rules out every pair it would cross. */
  function crossFilter(g, dom) {
    let changed = 0;
    for (const e of g.edges) {
      if (dom[e.id] & 1) continue;
      for (const x of e.cross) {
        if (dom[x] & 1) { if (dom[x] !== 1) { dom[x] = 1; changed = 1; } } else return -1;
      }
    }
    return changed;
  }

  function level1(g, dom) {
    let any = 0;
    for (;;) {
      let changed = 0;
      for (let i = 0; i < g.nodes.length; i++) {
        const r = nodeFilter(g, dom, i);
        if (r < 0) return -1;
        changed |= r;
      }
      const r = crossFilter(g, dom);
      if (r < 0) return -1;
      changed |= r;
      if (!changed) return any;
      any = 1;
    }
  }

  /** Union-find over the edges `keep` accepts; returns each node's root. */
  function components(g, keep) {
    const p = g.nodes.map((_, i) => i);
    const find = (x) => { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; };
    g.edges.forEach((e) => { if (keep(e)) { const a = find(e.a), b = find(e.b); if (a !== b) p[a] = b; } });
    return g.nodes.map((_, i) => find(i));
  }

  /** Bridges (cut edges) of the graph of edges `keep` accepts. */
  function cutEdges(g, keep) {
    const n = g.nodes.length;
    const disc = new Int16Array(n).fill(-1), low = new Int16Array(n);
    const out = [];
    let t = 0;
    const dfs = (u, viaEdge) => {
      disc[u] = low[u] = t++;
      for (const id of g.inc[u]) {
        if (id === viaEdge || !keep(g.edges[id])) continue;
        const e = g.edges[id];
        const v = e.a === u ? e.b : e.a;
        if (disc[v] < 0) {
          dfs(v, id);
          low[u] = Math.min(low[u], low[v]);
          if (low[v] > disc[u]) out.push(id);
        } else low[u] = Math.min(low[u], disc[v]);
      }
    };
    dfs(0, -1);
    return out;
  }

  /** Level 2: the network must end up as one piece.
   *  - the pairs that could still hold a tether must connect every node;
   *  - a pair that is the only link between two parts must hold a tether;
   *  - no tether may close off a finished island smaller than the whole board. */
  function level2(g, dom) {
    const n = g.nodes.length;
    if (n < 2) return 0;
    const possible = (e) => (dom[e.id] & 6) !== 0;
    const roots = components(g, possible);
    if (roots.some((r) => r !== roots[0])) return -1;
    let changed = 0;
    for (const id of cutEdges(g, possible)) {
      if (dom[id] & 1) { dom[id] &= 6; changed = 1; }
    }
    // closed islands: suppose edge e takes v; would every node in the joined piece be finished?
    const present = (e) => (dom[e.id] & 1) === 0;
    const proots = components(g, present);
    const members = new Map();
    proots.forEach((r, i) => { if (!members.has(r)) members.set(r, []); members.get(r).push(i); });
    for (const e of g.edges) {
      const m = dom[e.id];
      if (single(m) || !(m & 6)) continue;
      const ra = proots[e.a], rb = proots[e.b];
      const group = ra === rb ? members.get(ra) : members.get(ra).concat(members.get(rb));
      if (group.length >= n) continue;
      for (const v of [1, 2]) {
        if (!((dom[e.id] >> v) & 1)) continue;
        let closed = true;
        for (const i of group) {
          let sum = 0;
          for (const id of g.inc[i]) {
            if (id === e.id) { sum += v; continue; }
            if (!single(dom[id])) { closed = false; break; }
            sum += valOf(dom[id]);
          }
          if (!closed || sum !== g.nodes[i].q) { closed = false; break; }
        }
        if (closed) { dom[e.id] &= ~(1 << v); changed = 1; }
      }
      if (!dom[e.id]) return -1;
    }
    return changed;
  }

  /** Levels 1 and 2 to a fixed point. Returns -1 on contradiction, else the highest level that changed anything. */
  function propagate(g, dom) {
    let used = 0;
    for (;;) {
      const a = level1(g, dom);
      if (a < 0) return -1;
      if (a) used = Math.max(used, 1);
      const b = level2(g, dom);
      if (b < 0) return -1;
      if (!b) return used;
      used = 2;
    }
  }

  const solved = (dom) => dom.every(single);

  /* ---------------- Exact solution count ---------------- */
  function countSolutions(g, limit = 2) {
    let count = 0;
    let first = null;
    const search = (dom) => {
      if (propagate(g, dom) < 0) return;
      let pick = -1, best = 9;
      for (let k = 0; k < dom.length; k++) {
        if (single(dom[k])) continue;
        const pc = (dom[k] & 1) + ((dom[k] >> 1) & 1) + ((dom[k] >> 2) & 1);
        if (pc < best) { best = pc; pick = k; }
      }
      if (pick < 0) { count++; if (!first) first = Array.from(dom, valOf); return; }
      for (let v = 2; v >= 0; v--) {
        if (!((dom[pick] >> v) & 1)) continue;
        const d = dom.slice();
        d[pick] = 1 << v;
        search(d);
        if (count >= limit) return;
      }
    };
    search(initDomains(g));
    return { count, solution: first };
  }

  /* ---------------- Logical solve ----------------
     How a careful player would get there: levels 1 and 2, and when they stall,
     one "suppose" step (try a value, propagate, and drop it if the board breaks).
     The trace lists edges in the order they become certain: the hint order. */
  function logicSolve(g) {
    const dom = initDomains(g);
    const trace = [];
    const known = new Uint8Array(dom.length);
    // waves: rounds of "every node looks at the board as it stands", like a person scanning it
    // opening: tethers certain after the first scan of the empty board
    const stats = { waves: 0, l2: 0, trials: 0, opening: 0 };
    const note = (level) => {
      for (let k = 0; k < dom.length; k++) {
        if (!known[k] && single(dom[k])) { known[k] = 1; trace.push({ e: k, v: valOf(dom[k]), level }); }
      }
    };
    const wave = () => {
      const before = dom.slice();
      const snap = dom.slice();
      for (let i = 0; i < g.nodes.length; i++) {
        const d = snap.slice();
        if (nodeFilter(g, d, i) < 0) return -1;
        for (const id of g.inc[i]) dom[id] &= d[id];
      }
      if (crossFilter(g, dom) < 0 || dom.some((m) => m === 0)) return -1;
      return dom.some((m, k) => m !== before[k]) ? 1 : 0;
    };
    for (;;) {
      const w = wave();
      if (w < 0) return { ok: false, stats, trace };
      if (w) {
        stats.waves++;
        note(1);
        if (stats.waves === 1) stats.opening = trace.filter((t) => t.v > 0).length;
        if (solved(dom)) break;
        continue;
      }
      const l = level2(g, dom);
      if (l < 0) return { ok: false, stats, trace };
      if (l) { stats.l2++; note(2); if (solved(dom)) break; continue; }
      let progress = false;
      for (let k = 0; k < dom.length && !progress; k++) {
        if (single(dom[k])) continue;
        for (let v = 0; v <= 2; v++) {
          if (!((dom[k] >> v) & 1)) continue;
          const d = dom.slice();
          d[k] = 1 << v;
          if (propagate(g, d) < 0) { dom[k] &= ~(1 << v); stats.trials++; progress = true; break; }
        }
      }
      if (!progress) return { ok: false, stats, trace };
      note(3);
    }
    return { ok: true, stats, trace, solution: Array.from(dom, valOf) };
  }

  /* ---------------- Play helpers ---------------- */
  const tapsTo = (e, v) => e.opts.indexOf(v); // taps from empty to v along the cycle
  const parOf = (g, sol) => g.edges.reduce((s, e) => s + tapsTo(e, sol[e.id]), 0);
  const nextValue = (e, v) => e.opts[(e.opts.indexOf(v) + 1) % e.opts.length];
  function sums(g, vals) {
    const s = new Array(g.nodes.length).fill(0);
    g.edges.forEach((e) => { if (vals[e.id]) { s[e.a] += vals[e.id]; s[e.b] += vals[e.id]; } });
    return s;
  }
  /** Number of separate pieces in the network the player has drawn (every node counts). */
  function pieces(g, vals) {
    const roots = components(g, (e) => vals[e.id] > 0);
    return new Set(roots).size;
  }
  /** Edges that cross edge id and currently hold a tether. */
  const blockers = (g, vals, id) => g.edges[id].cross.filter((x) => vals[x] > 0);
  function isSolved(g, vals) {
    const s = sums(g, vals);
    return s.every((v, i) => v === g.nodes[i].q) && pieces(g, vals) === 1 && g.edges.every((e) => !vals[e.id] || blockers(g, vals, e.id).length === 0);
  }

  /* ---------------- Generator ----------------
     Grow a connected network from one node: pick a node and a direction, run a
     tether at least two cells to a new node, give it a random polarity and a legal
     weight. Then add a few extra tethers between nodes already in sight, and read
     the quotas off the result. Uniqueness is checked afterwards. */
  function grow(rng, target, rules = RULES, crowd = 0.25) {
    const set = RULESETS[rules];
    const occ = new Uint8Array(SIZE * SIZE); // 0 empty, 1 node, 2 tether
    const nodes = [];
    const links = [];
    const pick = (arr) => arr[Math.floor(rng() * arr.length)];
    const add = (r, c) => { occ[r * SIZE + c] = 1; nodes.push({ r, c, q: 0, w: rng() < 0.5 ? 1 : 0 }); return nodes.length - 1; };
    const crowded = (r, c) => [[0, 1], [1, 0], [0, -1], [-1, 0]].some(([dr, dc]) => {
      const rr = r + dr, cc = c + dc;
      return rr >= 0 && cc >= 0 && rr < SIZE && cc < SIZE && occ[rr * SIZE + cc] === 1;
    });
    const weight = (a, b) => pick(set[nodes[a].w === nodes[b].w ? 'same' : 'opp'].filter((v) => v > 0));
    // How many other nodes a new node at (r, c) would see in its row and column:
    // lined-up nodes make the tempting wrong pairs that give a board its depth.
    const sightlines = (r, c) => {
      let n = 0;
      for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        for (let rr = r + dr, cc = c + dc; rr >= 0 && cc >= 0 && rr < SIZE && cc < SIZE; rr += dr, cc += dc) {
          const o = occ[rr * SIZE + cc];
          if (o === 1) { n++; break; }
          if (o === 2) break;
        }
      }
      return n;
    };
    add(1 + Math.floor(rng() * (SIZE - 2)), 1 + Math.floor(rng() * (SIZE - 2)));
    let fails = 0;
    while (nodes.length < target && fails < 60) {
      // a handful of legal growth moves; keep the one that lines up with the most nodes
      let best = null;
      for (let tries = 0; tries < 24; tries++) {
        const i = Math.floor(rng() * nodes.length);
        const [dr, dc] = pick([[0, 1], [1, 0], [0, -1], [-1, 0]]);
        const len = rng() < crowd * 0.4 ? 1 : 2 + Math.floor(rng() * 3);
        const tr = nodes[i].r + dr * len, tc = nodes[i].c + dc * len;
        let ok = tr >= 0 && tc >= 0 && tr < SIZE && tc < SIZE && occ[tr * SIZE + tc] === 0 && (!crowded(tr, tc) || rng() < crowd);
        for (let k = 1; ok && k < len; k++) if (occ[(nodes[i].r + dr * k) * SIZE + nodes[i].c + dc * k] !== 0) ok = false;
        if (!ok) continue;
        const score = sightlines(tr, tc) + rng() * 1.5;
        if (!best || score > best.score) best = { i, dr, dc, len, tr, tc, score };
      }
      if (!best) { fails++; continue; }
      const { i, dr, dc, len, tr, tc } = best;
      for (let k = 1; k < len; k++) occ[(nodes[i].r + dr * k) * SIZE + nodes[i].c + dc * k] = 2;
      const j = add(tr, tc);
      links.push([i, j, weight(i, j)]);
    }
    // extra tethers between nodes already in sight, through empty cells only
    const g0 = buildGraph(nodes, rules);
    const linked = new Set(links.map(([a, b]) => Math.min(a, b) * 64 + Math.max(a, b)));
    for (const e of g0.edges) {
      if (linked.has(Math.min(e.a, e.b) * 64 + Math.max(e.a, e.b))) continue;
      if (rng() > 0.5 || e.cells.some((k) => occ[k] !== 0)) continue;
      e.cells.forEach((k) => { occ[k] = 2; });
      links.push([e.a, e.b, weight(e.a, e.b)]);
    }
    links.forEach(([a, b, v]) => { nodes[a].q += v; nodes[b].q += v; });
    return nodes;
  }

  /** Full assessment of a board under a rule set. */
  function assess(nodes, rules = RULES) {
    const g = buildGraph(nodes, rules);
    const { count, solution } = countSolutions(g, 2);
    if (count !== 1) return { unique: false, count };
    const logic = logicSolve(g);
    return { unique: true, count, g, solution, logical: logic.ok, stats: logic.stats, trace: logic.trace, par: parOf(g, solution) };
  }

  /* ---------------- Grading ----------------
     opening: share of tethers a first scan of the empty board settles (lower = harder start)
     waves:   rounds of scanning; l2: one-network steps; trials: "suppose" steps */
  function gradeOf(a) {
    const total = Math.max(1, a.trace.filter((t) => t.v > 0).length);
    const opening = a.stats.opening / total;
    const deep = a.stats.l2 + a.stats.trials;
    const score = (1 - opening) * 10 + a.stats.waves + 3 * a.stats.l2 + 5 * a.stats.trials;
    const tier = opening <= 0.4 && (a.stats.waves >= 5 || deep >= 1) ? 'hard'
      : opening <= 0.6 && a.stats.waves >= 3 ? 'medium' : 'easy';
    return { opening, score, tier };
  }

  /** Colour groups: nodes joined by single tethers in the solution must share a colour
   *  (a warm–cool pair can't hold a single). Any group can swap colour and the solution stays legal. */
  function colourGroups(g, solution) {
    const roots = components(g, (e) => solution[e.id] === 1);
    const groups = new Map();
    roots.forEach((r, i) => { if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
    return [...groups.values()];
  }

  /** Hill-climb the colours toward a harder board that still has exactly one answer. */
  function tune(rng, nodes, a, goal, rules = RULES, steps = 40) {
    let best = { nodes, a, grade: gradeOf(a) };
    const groups = colourGroups(a.g, a.solution);
    for (let k = 0; k < steps && best.grade.tier !== goal; k++) {
      const grp = groups[Math.floor(rng() * groups.length)];
      const next = best.nodes.map((n, i) => (grp.includes(i) ? { ...n, w: 1 - n.w } : n));
      const b = assess(next, rules);
      if (!b.unique || !b.logical) continue;
      const gr = gradeOf(b);
      const over = TIERS.indexOf(gr.tier) > TIERS.indexOf(goal);
      if (!over && gr.score >= best.grade.score) best = { nodes: next, a: b, grade: gr };
    }
    return best;
  }
  const TIERS = ['easy', 'medium', 'hard'];

  // Launch days ramp up gently whatever the weekday: three Easy, then a Medium.
  const LAUNCH = { '2026-12-17': 'easy', '2026-12-18': 'easy', '2026-12-19': 'easy', '2026-12-20': 'medium' };
  const difficultyFor = (dateKey) => {
    if (LAUNCH[dateKey]) return LAUNCH[dateKey];
    const [y, m, d] = dateKey.split('-').map(Number);
    return WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  };

  /** Today's board: seeded by the date, so every player (and the bank) gets the same one. */
  function buildDaily(dateKey, rules = RULES) {
    const difficulty = difficultyFor(dateKey);
    const D = DIFFICULTY[difficulty];
    const base = hashString(`tether:${VERSION}:${rules}:${dateKey}`);
    let fallback = null;
    for (let salt = 0; salt < 3000; salt++) {
      const rng = mulberry32(base + salt * 7919);
      const target = D.nodes[0] + Math.floor(rng() * (D.nodes[1] - D.nodes[0] + 1));
      const grown = grow(rng, target, rules, D.crowd);
      if (grown.length < D.nodes[0]) continue;
      const a0 = assess(grown, rules);
      if (!a0.unique || !a0.logical) continue;
      const { nodes, a, grade } = tune(rng, grown, a0, difficulty, rules);
      if (grade.tier !== difficulty) continue;
      // the colours have to matter: with them ignored, the board must have more than one answer
      const colours = rules === 'plain' || countSolutions(buildGraph(nodes, 'plain'), 2).count > 1;
      const p = { difficulty, salt, n: encodeNodes(nodes), s: a.solution.join(''), par: a.par,
        grade: { opening: +grade.opening.toFixed(2), waves: a.stats.waves, l2: a.stats.l2, trials: a.stats.trials }, colours };
      if (colours) return p;
      if (!fallback) fallback = p;
    }
    if (fallback) return fallback;
    throw new Error(`no board for ${dateKey}`);
  }

  /** Identifies the exact rule set: anything cached against an older fingerprint is stale. */
  const fingerprint = () => `${VERSION}:${RULES}:${JSON.stringify(DIFFICULTY)}:${WEEK.join(',')}:${JSON.stringify(LAUNCH)}`;

  return {
    VERSION, SIZE, RULESETS, RULES, DIFFICULTY, WEEK,
    hashString, mulberry32, encodeNodes, decodeNodes, buildGraph,
    initDomains, propagate, countSolutions, logicSolve,
    tapsTo, parOf, nextValue, sums, pieces, blockers, isSolved,
    grow, assess, gradeOf, colourGroups, tune, difficultyFor, buildDaily, fingerprint,
  };
});
