// Engine checks: the rules on hand-made boards, then every board in the bank.
// Usage: node scripts/test-engine.mjs
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './generate.mjs';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const E = require(join(root, 'js', 'engine.js'));

let failed = 0;
const check = (name, ok) => { if (!ok) { failed++; console.log(`FAIL ${name}`); } else console.log(`ok   ${name}`); };
const N = (r, c, q, w) => ({ r, c, q, w });

// Pair options follow the colours
{
  const g = E.buildGraph([N(0, 0, 2, 1), N(0, 3, 2, 0)]);
  check('warm + cool pair holds 0 or 2', JSON.stringify(g.edges[0].opts) === '[0,2]');
  const h = E.buildGraph([N(0, 0, 1, 1), N(0, 3, 1, 1)]);
  check('same-colour pair holds 0, 1 or 2', JSON.stringify(h.edges[0].opts) === '[0,1,2]');
  check('tap cycles single, double, none', E.nextValue(h.edges[0], 0) === 1 && E.nextValue(h.edges[0], 1) === 2 && E.nextValue(h.edges[0], 2) === 0);
  check('warm + cool tap cycles double, none', E.nextValue(g.edges[0], 0) === 2 && E.nextValue(g.edges[0], 2) === 0);
}
// A warm 1 next to only a cool node can't be met
{
  const g = E.buildGraph([N(0, 0, 1, 1), N(0, 3, 1, 0)]);
  check('warm 1 beside a cool node has no answer', E.countSolutions(g, 2).count === 0);
}
// Line of sight stops at the first node
{
  const g = E.buildGraph([N(0, 0, 1, 1), N(0, 2, 2, 1), N(0, 5, 1, 1)]);
  check('no pair skips over a node', g.edgeOf(0, 2) === -1 && g.edgeOf(0, 1) >= 0 && g.edgeOf(1, 2) >= 0);
}
// Crossings are found and refused
{
  const nodes = [N(1, 0, 1, 1), N(1, 4, 1, 1), N(0, 2, 1, 0), N(3, 2, 1, 0)];
  const g = E.buildGraph(nodes);
  const h = g.edgeOf(0, 1), v = g.edgeOf(2, 3);
  check('horizontal and vertical pairs cross', g.edges[h].cross.includes(v));
  const vals = new Array(g.edges.length).fill(0); vals[h] = 1;
  check('a tether blocks the pair it crosses', E.blockers(g, vals, v).includes(h));
  check('two separate pairs are not one network', E.countSolutions(g, 2).count === 0);
}
// Connectivity: two finished pieces don't count as solved
{
  const nodes = [N(0, 0, 1, 1), N(0, 2, 1, 1), N(2, 0, 1, 1), N(2, 2, 1, 1)];
  const g = E.buildGraph(nodes);
  const vals = new Array(g.edges.length).fill(0);
  vals[g.edgeOf(0, 1)] = 1; vals[g.edgeOf(2, 3)] = 1;
  check('every number met but two pieces is not a win', !E.isSolved(g, vals) && E.pieces(g, vals) === 2);
}
// Par: a single costs one tap, a same-colour double two, a warm + cool double one
{
  const nodes = [N(0, 0, 1, 1), N(0, 2, 3, 1), N(0, 4, 2, 0)];
  const g = E.buildGraph(nodes);
  const sol = g.edges.map((e) => (e.a === 0 ? 1 : 2));
  check('par counts taps along each cycle', E.isSolved(g, sol) && E.parOf(g, sol) === 2);
}
// Determinism: the same date always builds the same board
check('buildDaily is deterministic', JSON.stringify(E.buildDaily('2027-03-01')) === JSON.stringify(E.buildDaily('2027-03-01')));

// Every banked board passes the independent check
globalThis.self = globalThis;
require(join(root, 'js', 'puzzles.js'));
let bad = 0;
const days = Object.entries(self.TETHER_BANK.days);
for (const [key, p] of days) {
  try { validate(p); if (p.difficulty !== E.difficultyFor(key)) throw new Error('wrong tier for the weekday'); } catch (e) { bad++; console.log(`FAIL ${key}: ${e.message}`); }
}
check(`all ${days.length} banked boards validate`, bad === 0);
check('bank matches the current rules', self.TETHER_BANK.v === E.fingerprint());

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
