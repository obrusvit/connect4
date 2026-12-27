/*
 * Rules and search for 4x4x4 Connect Four with gravity.
 *
 * Everything lives inside one self-contained function so the page can turn it
 * into a Web Worker with createEngine.toString(), which also works when
 * index.html is opened straight from disk.
 *
 * Coordinates: column = x + 4*z (0..15), cell = column + 16*level (0..63).
 * Players: 0 moves first, 1 moves second. A position is a list of columns.
 */
function createEngine() {
  const WIN = 100000;          // score of a win at the root; minus plies to get there
  const PROVEN = WIN - 100;    // |score| above this is a forced win, not an estimate

  // The 76 winning lines: walk 4 steps in each of 13 directions.
  const LINES = [];
  for (let z = 0; z < 4; z++) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++)
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const first = dx || dy || dz;       // first non-zero step positive: each line once
      if (first <= 0) continue;
      const ex = x + 3 * dx, ey = y + 3 * dy, ez = z + 3 * dz;
      if (Math.min(ex, ey, ez) < 0 || Math.max(ex, ey, ez) > 3) continue;
      LINES.push([0, 1, 2, 3].map(i => (x + i * dx) + 4 * (z + i * dz) + 16 * (y + i * dy)));
    }
  const THROUGH = Array.from({ length: 64 }, (_, c) =>
    LINES.map((l, i) => l.includes(c) ? i : -1).filter(i => i >= 0));

  const winningLine = moves => {
    const { owner } = replay(moves);
    return LINES.find(l => owner[l[0]] >= 0 && l.every(c => owner[c] === owner[l[0]])) || null;
  };
  function replay(moves) {
    const owner = new Int8Array(64).fill(-1), height = new Int8Array(16);
    moves.forEach((col, i) => { owner[col + 16 * height[col]++] = i & 1; });
    return { owner, height };
  }

  // ---- search state ----
  const count = [new Int8Array(76), new Int8Array(76)];   // stones per line, per player
  const owner = new Int8Array(64), height = new Int8Array(16);
  let n = 0, keyA = 0, keyB = 0;
  let nodes = 0, deadline = Infinity;
  const TIMEOUT = { timeout: true };

  let seed = 0x9e3779b9;
  const rnd32 = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
  const ZA = Int32Array.from({ length: 128 }, rnd32), ZB = Int32Array.from({ length: 128 }, rnd32);

  const TT = 1 << 20;
  const ttA = new Int32Array(TT), ttB = new Int32Array(TT), ttScore = new Int32Array(TT);
  const ttDepth = new Int8Array(TT), ttFlag = new Int8Array(TT), ttMove = new Int8Array(TT);
  const history = [new Int32Array(64), new Int32Array(64)];

  function play(col) {
    const p = n & 1, cell = col + 16 * height[col]++;
    owner[cell] = p; n++;
    const t = THROUGH[cell], k = count[p];
    for (let i = 0; i < t.length; i++) k[t[i]]++;
    keyA ^= ZA[cell + 64 * p]; keyB ^= ZB[cell + 64 * p];
  }
  function undo(col) {
    n--;
    const p = n & 1, cell = col + 16 * --height[col];
    owner[cell] = -1;
    const t = THROUGH[cell], k = count[p];
    for (let i = 0; i < t.length; i++) k[t[i]]--;
    keyA ^= ZA[cell + 64 * p]; keyB ^= ZB[cell + 64 * p];
  }
  // Would player p complete a line by occupying the empty cell?
  function completes(p, cell) {
    const t = THROUGH[cell], k = count[p];
    for (let i = 0; i < t.length; i++) if (k[t[i]] === 3) return true;
    return false;
  }
  function load(moves) {
    count[0].fill(0); count[1].fill(0); owner.fill(-1); height.fill(0);
    n = keyA = keyB = 0;
    moves.forEach(play);
  }

  // Estimate from player 0's side. Open lines count a little; a line missing one
  // stone counts a lot, more so on the levels that player gets when the board
  // fills up (first player: level 3, second player: levels 2 and 4).
  function evaluate() {
    const a = count[0], b = count[1];
    let s = 0;
    for (let i = 0; i < 76; i++) {
      if (b[i] === 0) { const v = a[i]; s += v === 1 ? 1 : v === 2 ? 5 : v === 3 ? 8 : 0; }
      else if (a[i] === 0) { const v = b[i]; s -= v === 1 ? 1 : v === 2 ? 5 : v === 3 ? 8 : 0; }
    }
    for (let col = 0; col < 16; col++) {
      let scale = 1, below0 = false, below1 = false;
      for (let level = height[col]; level < 4; level++) {
        const cell = col + 16 * level, w0 = completes(0, cell), w1 = completes(1, cell);
        if (w0) s += scale * (below0 ? 300 : level === 2 ? 60 : 22);
        if (w1) s -= scale * (below1 ? 300 : level & 1 ? 45 : 22);
        if (w0 || w1) scale *= 0.5;
        below0 = w0; below1 = w1;
      }
    }
    return s | 0;
  }

  // Negamax with alpha-beta. Score is for the player to move.
  function search(depth, alpha, beta, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) throw TIMEOUT;
    if (n === 64) return 0;
    const me = n & 1, foe = me ^ 1;

    let forced = -1;
    for (let c = 0; c < 16; c++) if (height[c] < 4 && completes(me, c + 16 * height[c])) return WIN - ply - 1;
    for (let c = 0; c < 16; c++) if (height[c] < 4 && completes(foe, c + 16 * height[c])) {
      if (forced >= 0) return -(WIN - ply - 2);       // two threats, one block
      forced = c;
    }
    if (depth <= 0 && forced < 0) return me ? -evaluate() : evaluate();

    const slot = keyA & (TT - 1);
    let hashMove = -1;
    if (ttFlag[slot] && ttA[slot] === keyA && ttB[slot] === keyB) {
      hashMove = ttMove[slot];
      let v = ttScore[slot];
      const proven = Math.abs(v) > PROVEN;
      if (v > PROVEN) v -= ply; else if (v < -PROVEN) v += ply;
      if (ttDepth[slot] >= depth || proven) {
        const f = ttFlag[slot];
        if (f === 1 || (f === 2 && v >= beta) || (f === 3 && v <= alpha)) return v;
      }
    }

    const list = [], rank = [];
    for (let c = 0; c < 16; c++) {
      if (height[c] > 3 || (forced >= 0 && c !== forced)) continue;
      const cell = c + 16 * height[c];
      if (height[c] < 3 && completes(foe, cell + 16)) continue;   // hands over the cell above
      const r = c === hashMove ? 1e9 : history[me][cell] + THROUGH[cell].length;
      let i = list.length;
      while (i > 0 && rank[i - 1] < r) { list[i] = list[i - 1]; rank[i] = rank[i - 1]; i--; }
      list[i] = c; rank[i] = r;
    }
    if (!list.length) return -(WIN - ply - 2);

    const alpha0 = alpha;
    const next = forced >= 0 ? depth : depth - 1;     // blocks are free: follow threats to the end
    let best = -Infinity, bestMove = list[0];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      play(c);
      let v;
      try { v = -search(next, -beta, -alpha, ply + 1); } finally { undo(c); }
      if (v > best) { best = v; bestMove = c; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) {
        const cell = c + 16 * height[c];
        if ((history[me][cell] += depth * depth + 1) > 1e8) for (const h of history) for (let j = 0; j < 64; j++) h[j] >>= 4;
        break;
      }
    }
    ttA[slot] = keyA; ttB[slot] = keyB; ttMove[slot] = bestMove;
    ttDepth[slot] = Math.max(0, depth);
    ttFlag[slot] = best >= beta ? 2 : best <= alpha0 ? 3 : 1;
    ttScore[slot] = best > PROVEN ? best + ply : best < -PROVEN ? best - ply : best;
    return best;
  }

  /*
   * Pick a move. Options: ms (time budget), depth (limit in plies), noise
   * (random amount added per move, for weaker or more varied play).
   * Returns { col, score, depth, nodes, forced } where score is for the player
   * to move, and forced is +plies / -plies when a win / loss is proven.
   */
  function think(moves, { ms = 2000, depth: maxDepth = 60, noise = 0 } = {}) {
    load(moves);
    nodes = 0; deadline = Date.now() + ms;
    history[0].fill(0); history[1].fill(0);
    let order = [];
    for (let c = 0; c < 16; c++) if (height[c] < 4) order.push(c);
    if (!order.length || winningLine(moves)) return null;
    for (let i = order.length - 1; i > 0; i--) {        // vary equal choices
      const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]];
    }
    const jitter = Array.from({ length: 16 }, () => Math.round(Math.random() * noise));
    const me = n & 1;
    let result = { col: order[0], score: 0, depth: 0 };
    maxDepth = Math.min(maxDepth, 64 - n);

    for (let d = 1; d <= maxDepth; d++) {
      let best = -Infinity, bestCol = -1;
      try {
        for (const c of order) {
          const cell = c + 16 * height[c];
          let v;
          if (completes(me, cell)) v = WIN - 1;
          else {
            play(c);
            try { v = -search(d - 1, -Infinity, noise ? Infinity : -best, 1); } finally { undo(c); }
          }
          if (Math.abs(v) <= PROVEN) v += jitter[c];
          if (v > best) { best = v; bestCol = c; }
          if (best === WIN - 1) break;
        }
      } catch (e) {
        if (e !== TIMEOUT) throw e;
        // The previous best is searched first, so a partial pass is still usable.
        if (bestCol >= 0 && best > -PROVEN) result = { col: bestCol, score: best, depth: d };
        break;
      }
      result = { col: bestCol, score: best, depth: d };
      order = [bestCol, ...order.filter(c => c !== bestCol)];
      if (Math.abs(best) > PROVEN) break;
    }
    const s = result.score;
    result.forced = s > PROVEN ? WIN - s : s < -PROVEN ? -(WIN + s) : 0;
    result.nodes = nodes;
    return result;
  }

  return { LINES, THROUGH, WIN, PROVEN, replay, winningLine, think };
}
if (typeof module !== 'undefined') module.exports = { createEngine };
