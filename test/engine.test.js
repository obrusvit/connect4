const test = require('node:test'), assert = require('node:assert');
const { createEngine } = require('../engine.js');
const E = createEngine();

let seed = 7;                          // xorshift32: repeatable runs
const rand = n => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % n; };
// A quick, varied game cut off with some cells left; null if it ended earlier.
// Random play almost never gets to drawn endings, so let the engine play weakly.
function lateGame(stones) {
  const m = [];
  while (m.length < stones) {
    m.push(E.think(m, { depth: 2, noise: 25 }).col);
    if (E.winningLine(m)) return null;
  }
  return m;
}
// Plain exhaustive search, independent of the engine: +1 win, 0 draw, -1 loss.
function brute(m) {
  const { height } = E.replay(m);
  let best = -1, any = false;
  for (let c = 0; c < 16; c++) if (height[c] < 4) {
    any = true;
    const next = [...m, c], v = E.winningLine(next) ? 1 : -brute(next);
    if (v > best) best = v;
    if (best === 1) return 1;
  }
  return any ? best : 0;
}

test('there are 76 distinct lines, 7 through corners and centres, 4 elsewhere', () => {
  assert.equal(new Set(E.LINES.map(l => [...l].sort((a, b) => a - b).join())).size, 76);
  assert.equal(E.THROUGH[0].length, 7);
  assert.equal(E.THROUGH[5 + 16].length, 7);
  assert.equal(E.THROUGH[1].length, 4);
});
test('detects vertical and space-diagonal wins', () => {
  assert.ok(E.winningLine([0, 1, 0, 1, 0, 1, 0]));
  // First player gets (0,0,0) (1,1,1) (2,2,2) (3,3,3)
  const m = [0, 5, 5, 10, 1, 10, 10, 15, 2, 15, 4, 15, 15];
  assert.deepEqual(E.winningLine(m), [0, 21, 42, 63]);
  assert.equal(E.winningLine(m.slice(0, -1)), null);
});
test('takes a win and blocks a loss', () => {
  assert.equal(E.think([0, 1, 0, 1, 0, 1], { depth: 3 }).col, 0);
  assert.equal(E.think([0, 1, 0, 5, 0], { depth: 3 }).col, 0);
});
test('agrees with exhaustive search on late positions', () => {
  let checked = 0; const seen = { '-1': 0, 0: 0, 1: 0 };
  while (checked < 200) {
    const m = lateGame(53 + rand(8));
    if (!m) continue;
    const truth = brute(m), r = E.think(m, { ms: 60000 });
    assert.equal(Math.sign(r.forced), truth, JSON.stringify(m));
    const next = [...m, r.col];
    assert.equal(E.winningLine(next) ? 1 : -brute(next), truth, 'move keeps the value');
    seen[truth]++; checked++;
  }
  for (const v in seen) assert.ok(seen[v] >= 5, `too few positions of value ${v}`);
  console.log('values seen', seen);
});
