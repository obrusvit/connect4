// Engine against itself from each kind of opening move.
// Usage: node tools/selfplay.js [gamesPerOpening=100] [msPerMove=300] [log.jsonl]
// The log gets one line per game: moves, result, and the ply at which a side first
// proved a win (provedAt, provedBy: 0 = first player), or null.
const { Worker, isMainThread, parentPort } = require('worker_threads');
const { createEngine } = require('../engine.js');
const OPENINGS = { corner: 0, edge: 1, centre: 5 };

if (isMainThread) {
  const games = +process.argv[2] || 100, ms = +process.argv[3] || 300;
  const log = process.argv[4], jobs = [], tally = {};
  for (let i = 0; i < games; i++) for (const name in OPENINGS) jobs.push({ name, ms });
  for (const name in OPENINGS) tally[name] = { first: 0, second: 0, draw: 0, plies: 0 };
  const cpus = Math.max(1, require('os').cpus().length - 2);
  for (let i = 0; i < Math.min(cpus, jobs.length); i++) {
    const w = new Worker(__filename);
    const next = () => jobs.length ? w.postMessage(jobs.pop()) : w.terminate();
    w.on('message', r => {
      if (log) require('fs').appendFileSync(log, JSON.stringify({ ms, ...r }) + '\n');
      tally[r.name][r.result]++; tally[r.name].plies += r.plies; next(); });
    next();
  }
  process.on('exit', () => { for (const k in tally) tally[k].plies = Math.round(tally[k].plies / games); console.table(tally); });
} else {
  const E = createEngine();
  parentPort.on('message', ({ name, ms }) => {
    const m = [OPENINGS[name]];
    let result = 'draw', provedAt = null, provedBy = null, depth = 0;
    while (m.length < 64) {
      const r = E.think(m, { ms, noise: m.length < 7 ? 12 : 0 });     // noise early on for variety
      if (r.forced && provedAt === null) { provedAt = m.length; provedBy = r.forced > 0 ? m.length & 1 : 1 - (m.length & 1); }
      if (m.length === 20) depth = r.depth;                           // typical search depth
      m.push(r.col);
      if (E.winningLine(m)) { result = m.length & 1 ? 'first' : 'second'; break; }
    }
    parentPort.postMessage({ name, result, plies: m.length, provedAt, provedBy, depth, moves: m });
  });
}
