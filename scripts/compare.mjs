// Compares rule sets on generated 7×7 boards: how often a board has exactly one
// answer, whether a careful player can reach it without guessing, how much
// "suppose" reasoning it takes, and whether the colours matter (the board would
// have more than one answer with them ignored).
//
// Usage: node scripts/compare.mjs [boards=300] [nodes=12]
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const E = require(join(root, 'js', 'engine.js'));

const boards = Number(process.argv[2] || 300);
const target = Number(process.argv[3] || 12);

for (const rules of ['fixed', 'choice']) {
  const t0 = Date.now();
  let unique = 0, logical = 0, colours = 0;
  const trials = [];
  const firstPass = []; // share of tethers settled before any "suppose" step
  const opening = [], waves = [], l2 = [], nodeCount = [];
  for (let i = 0; i < boards; i++) {
    const rng = E.mulberry32(E.hashString(`cmp:${i}`));
    const nodes = E.grow(rng, target, rules);
    const a = E.assess(nodes, rules);
    if (!a.unique) continue;
    unique++;
    if (!a.logical) continue;
    logical++;
    trials.push(a.stats.trials);
    opening.push(a.stats.opening / a.trace.filter((t) => t.v > 0).length);
    waves.push(a.stats.waves); l2.push(a.stats.l2); nodeCount.push(nodes.length);
    const early = a.trace.filter((t) => t.level < 3).length;
    firstPass.push(early / a.trace.length);
    if (E.countSolutions(E.buildGraph(nodes, 'plain'), 2).count > 1) colours++;
  }
  const pct = (x, of) => `${((100 * x) / Math.max(1, of)).toFixed(0)}%`;
  const bucket = (lo, hi) => trials.filter((t) => t >= lo && t <= hi).length;
  const avg = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
  console.log(`\n${rules.toUpperCase()}  (${boards} boards, ~${target} nodes, ${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  console.log(`  exactly one answer      ${pct(unique, boards)}`);
  console.log(`  solvable without guess  ${pct(logical, boards)}`);
  console.log(`  colours matter          ${pct(colours, logical)} of solvable boards`);
  console.log(`  settled by plain logic  ${pct(avg(firstPass), 1)} of tethers on average, before any "suppose" step`);
  console.log(`  nodes                   ${avg(nodeCount).toFixed(1)} on average`);
  console.log(`  obvious from the start  ${pct(avg(opening), 1)} of tethers`);
  console.log(`  scan rounds (waves)     ${avg(waves).toFixed(1)} on average, ${pct(waves.filter((w) => w >= 5).length, logical)} need 5+`);
  console.log(`  one-network steps       ${avg(l2).toFixed(1)} on average, ${pct(l2.filter((x) => x > 0).length, logical)} of boards need one`);
  console.log(`  suppose steps needed    0: ${pct(bucket(0, 0), logical)}   1-2: ${pct(bucket(1, 2), logical)}   3-5: ${pct(bucket(3, 5), logical)}   6+: ${pct(bucket(6, 999), logical)}`);
}
