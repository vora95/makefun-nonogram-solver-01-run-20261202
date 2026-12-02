// Nonogram solver — written from scratch for make.fun bounty
// nonogram-solver-01-run-20261202. Plain JS in a .ts file (erasable syntax
// only). Deterministic: work budget is counted in line solves, never
// wall-clock; no Math.random, no Date.
//
// Method: exact line solving (forward/backward DP) + fixed-point
// propagation with incremental dirty sets (a trial only re-solves the
// lines its one changed cell touches), full-grid probing at every search
// node, and depth-first cell branching on the first unknown cell of the
// most-constrained line, filled first.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- puzzle ----------
function parsePuzzle(text) {
  const lines = text.split('\n').map((s) => s.trim()).filter((s, i) => i === 0 || s.length > 0);
  const parts = lines[0].split(/\s+/);
  const W = Number(parts[0]);
  const H = Number(parts[1]);
  const rowClues = [];
  for (let r = 0; r < H; r++) {
    const t = lines[1 + r] || '0';
    rowClues.push(t === '0' ? [] : t.split(/\s+/).map(Number));
  }
  const colClues = [];
  for (let c = 0; c < W; c++) {
    const t = lines[1 + H + c] || '0';
    colClues.push(t === '0' ? [] : t.split(/\s+/).map(Number));
  }
  return { W, H, rowClues, colClues };
}

function cluesOf(grid, W, H, isRow, idx) {
  const out = [];
  let run = 0;
  const n = isRow ? W : H;
  for (let i = 0; i < n; i++) {
    const v = isRow ? grid[idx * W + i] : grid[i * W + idx];
    if (v === 1) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

function verifyGrid(grid, pz) {
  for (let r = 0; r < pz.H; r++) {
    const got = cluesOf(grid, pz.W, pz.H, true, r);
    const want = pz.rowClues[r];
    if (got.length !== want.length) return false;
    for (let i = 0; i < got.length; i++) if (got[i] !== want[i]) return false;
  }
  for (let c = 0; c < pz.W; c++) {
    const got = cluesOf(grid, pz.W, pz.H, false, c);
    const want = pz.colClues[c];
    if (got.length !== want.length) return false;
    for (let i = 0; i < got.length; i++) if (got[i] !== want[i]) return false;
  }
  return true;
}

function countUnknown(grid) {
  let u = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === 0) u++;
  return u;
}

// ---------- line solver ----------
// line: Int8Array length n, values 0=unknown 1=filled 2=empty.
// Solves the line exactly: forces every cell whose value is the same in
// all placements consistent with clues + known cells.
// Returns -1 contradiction, 0 no change, 1 changed (writes into line).
const MAXN = 72;
const pre = new Uint8Array((MAXN + 1) * (MAXN + 1));
const suf = new Uint8Array((MAXN + 1) * (MAXN + 1));
const canF = new Uint8Array(MAXN);
const canE = new Uint8Array(MAXN);
const preF = new Int16Array(MAXN + 1); // prefix count of !canF
const fillPoss = new Uint8Array(MAXN);
const emptyPoss = new Uint8Array(MAXN);

function solveLine(line, n, clues) {
  let hasUnknown = false;
  for (let i = 0; i < n; i++) {
    canF[i] = line[i] !== 2 ? 1 : 0;
    canE[i] = line[i] !== 1 ? 1 : 0;
    if (line[i] === 0) hasUnknown = true;
  }
  if (!hasUnknown) {
    // Fully known line: verify it against its clues (cells were set by
    // perpendicular lines, which never checked this line as a whole).
    let run = 0, bi = 0;
    for (let i = 0; i < n; i++) {
      if (line[i] === 1) run++;
      else if (run > 0) {
        if (bi >= clues.length || clues[bi] !== run) return -1;
        bi++; run = 0;
      }
    }
    if (run > 0) {
      if (bi >= clues.length || clues[bi] !== run) return -1;
      bi++;
    }
    return bi === clues.length ? 0 : -1;
  }
  preF[0] = 0;
  for (let i = 0; i < n; i++) preF[i + 1] = preF[i] + (canF[i] ? 0 : 1);
  const fillOk = (a, b) => preF[b] - preF[a] === 0;
  const k = clues.length;
  const stride = MAXN + 1;
  // pre[i][j]: blocks 0..j-1 fit in cells [0,i)
  for (let j = 0; j <= k; j++) pre[j] = j === 0 ? 1 : 0;
  for (let i = 1; i <= n; i++) {
    pre[i * stride + 0] = (canE[i - 1] && pre[(i - 1) * stride + 0]) ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const L = clues[j - 1];
      let v = (canE[i - 1] && pre[(i - 1) * stride + j]) ? 1 : 0;
      if (!v && i >= L && fillOk(i - L, i)) {
        if (i - L === 0) v = j === 1 ? 1 : 0;
        else if (canE[i - L - 1] && pre[(i - L - 1) * stride + j - 1]) v = 1;
      }
      pre[i * stride + j] = v;
    }
  }
  if (!pre[n * stride + k]) return -1;
  // suf[i][j]: blocks j..k-1 fit in cells [i,n)
  for (let j = 0; j <= k; j++) suf[n * stride + j] = j === k ? 1 : 0;
  for (let i = n - 1; i >= 0; i--) {
    suf[i * stride + k] = (canE[i] && suf[(i + 1) * stride + k]) ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const L = clues[j];
      let v = (canE[i] && suf[(i + 1) * stride + j]) ? 1 : 0;
      if (!v && i + L <= n && fillOk(i, i + L)) {
        if (i + L === n) v = j === k - 1 ? 1 : 0;
        else if (canE[i + L] && suf[(i + L + 1) * stride + j + 1]) v = 1;
      }
      suf[i * stride + j] = v;
    }
  }
  for (let i = 0; i < n; i++) { fillPoss[i] = 0; emptyPoss[i] = 0; }
  // empty possible: exists j with pre[p][j] && suf[p+1][j]
  for (let p = 0; p < n; p++) {
    for (let j = 0; j <= k; j++) {
      if (pre[p * stride + j] && suf[(p + 1) * stride + j]) { emptyPoss[p] = 1; break; }
    }
  }
  // filled possible: exists block j starting at s covering p. The cell
  // before s (s-1) and after the block (e) are separators and must be
  // empty, so the prefix/suffix tables are read one cell further out:
  // blocks 0..j-1 fit in [0,s-1), blocks j+1.. fit in [e+1,n).
  for (let j = 0; j < k; j++) {
    const L = clues[j];
    for (let s = 0; s + L <= n; s++) {
      if (!fillOk(s, s + L)) continue;
      if (s === 0 ? j !== 0 : !(canE[s - 1] && pre[(s - 1) * stride + j])) continue;
      const e = s + L;
      if (e === n ? j !== k - 1 : !(canE[e] && suf[(e + 1) * stride + j + 1])) continue;
      for (let p = s; p < e; p++) fillPoss[p] = 1;
    }
  }
  let changed = 0;
  for (let p = 0; p < n; p++) {
    if (!fillPoss[p] && !emptyPoss[p]) return -1;
    if (fillPoss[p] && !emptyPoss[p] && line[p] !== 1) { line[p] = 1; changed = 1; }
    else if (emptyPoss[p] && !fillPoss[p] && line[p] !== 2) { line[p] = 2; changed = 1; }
  }
  return changed;
}

// ---------- propagation ----------
const lineBuf = new Int8Array(MAXN);
const lineBefore = new Int8Array(MAXN);
const changedBuf = new Int16Array(MAXN);

function solveGridLine(grid, pz, isRow, idx, work) {
  const n = isRow ? pz.W : pz.H;
  const clues = isRow ? pz.rowClues[idx] : pz.colClues[idx];
  if (isRow) { for (let i = 0; i < n; i++) lineBuf[i] = grid[idx * pz.W + i]; }
  else { for (let i = 0; i < n; i++) lineBuf[i] = grid[i * pz.W + idx]; }
  for (let i = 0; i < n; i++) lineBefore[i] = lineBuf[i];
  work.count++;
  const r = solveLine(lineBuf, n, clues);
  if (r < 0) return -1;
  if (r === 0) return 0;
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (lineBuf[i] !== lineBefore[i]) {
      if (isRow) grid[idx * pz.W + i] = lineBuf[i];
      else grid[i * pz.W + idx] = lineBuf[i];
      changedBuf[m++] = i;
    }
  }
  return m; // number of changed cells, positions in changedBuf
}

// Propagate to fixed point. dirtyRows/dirtyCols are arrays of line
// indices to start from, or null for all lines (root call).
// Returns 'ok' | 'contradiction' | 'solved'.
function propagate(grid, pz, work, dirtyRows, dirtyCols) {
  const W = pz.W, H = pz.H;
  const rowDirty = new Uint8Array(H);
  const colDirty = new Uint8Array(W);
  const queue = [];
  const pushR = (r) => { if (!rowDirty[r]) { rowDirty[r] = 1; queue.push(r); } };
  const pushC = (c) => { if (!colDirty[c]) { colDirty[c] = 1; queue.push(H + c); } };
  if (dirtyRows) { for (const r of dirtyRows) pushR(r); }
  else { for (let r = 0; r < H; r++) pushR(r); }
  if (dirtyCols) { for (const c of dirtyCols) pushC(c); }
  else { for (let c = 0; c < W; c++) pushC(c); }
  let head = 0;
  while (head < queue.length) {
    const id = queue[head++];
    if (id < H) {
      if (!rowDirty[id]) continue;
      rowDirty[id] = 0;
      const m = solveGridLine(grid, pz, true, id, work);
      if (m === -1) return 'contradiction';
      for (let t = 0; t < m; t++) pushC(changedBuf[t]);
    } else {
      const c = id - H;
      if (!colDirty[c]) continue;
      colDirty[c] = 0;
      const m = solveGridLine(grid, pz, false, c, work);
      if (m === -1) return 'contradiction';
      for (let t = 0; t < m; t++) pushR(changedBuf[t]);
    }
  }
  return countUnknown(grid) === 0 ? 'solved' : 'ok';
}

// ---------- probing ----------
let searchNodes = 0;
const trialBufA = new Uint8Array(MAXN * MAXN);
const trialBufB = new Uint8Array(MAXN * MAXN);

// Set one cell on a copy of grid (in buf) and propagate incrementally:
// only the cell's row and column start dirty, since grid is already at
// a fixed point. Returns 'ok' | 'contradiction' | 'solved'.
function trial(grid, pz, work, cell, value, buf) {
  buf.set(grid);
  buf[cell] = value;
  const r = (cell / pz.W) | 0;
  const c = cell % pz.W;
  return propagate(buf, pz, work, [r], [c]);
}

// Probe grid in place: full passes over every unknown cell; a value
// that contradicts rules out that value (take the other trial wholesale),
// cells both trials agree on are set. Repeats until a full pass moves
// nothing. Returns 'solved' | 'stuck' | 'contradiction' | 'budget'.
function probe(grid, pz, work, budget) {
  const N = grid.length;
  const setFrom = (buf) => grid.set(buf.subarray(0, N));
  for (let moved = true; moved;) {
    moved = false;
    for (let cell = 0; cell < N; cell++) {
      if (grid[cell] !== 0) continue;
      if (work.count > budget) return 'budget';
      const sa = trial(grid, pz, work, cell, 1, trialBufA);
      if (sa === 'solved') { setFrom(trialBufA); return 'solved'; }
      if (work.count > budget) return 'budget';
      const sb = trial(grid, pz, work, cell, 2, trialBufB);
      if (sb === 'solved') { setFrom(trialBufB); return 'solved'; }
      if (sa === 'contradiction' && sb === 'contradiction') return 'contradiction';
      if (sa === 'contradiction') { setFrom(trialBufB); moved = true; continue; }
      if (sb === 'contradiction') { setFrom(trialBufA); moved = true; continue; }
      // Cells with the same value in both propagated trials are forced.
      const changedRows = [];
      const changedCols = [];
      let changed = false;
      for (let i = 0; i < N; i++) {
        if (grid[i] === 0 && trialBufA[i] !== 0 && trialBufA[i] === trialBufB[i]) {
          grid[i] = trialBufA[i];
          changed = true;
          changedRows.push((i / pz.W) | 0);
          changedCols.push(i % pz.W);
        }
      }
      if (changed) {
        moved = true;
        const st = propagate(grid, pz, work, changedRows, changedCols);
        if (st === 'contradiction') return 'contradiction';
        if (st === 'solved') return 'solved';
      }
    }
  }
  return 'stuck';
}

// ---------- search ----------
// First unknown cell of the line (row or column) with the fewest
// unknown cells. Rows checked before columns, lowest index wins ties.
function branchCell(grid, pz) {
  const W = pz.W, H = pz.H;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === 0) { n++; if (first < 0) first = y * W + x; }
    }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === 0) { n++; if (first < 0) first = y * W + x; }
    }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  return best;
}

function search(grid, pz, work, budget) {
  // grid is already propagated to a fixed point. Returns solution or null.
  if (work.count > budget) return null;
  searchNodes++;
  if (countUnknown(grid) === 0) return verifyGrid(grid, pz) ? grid : null;
  const st = probe(grid, pz, work, budget);
  if (st === 'solved') return verifyGrid(grid, pz) ? grid : null;
  if (st !== 'stuck') return null; // contradiction or budget
  if (countUnknown(grid) === 0) return verifyGrid(grid, pz) ? grid : null;
  const cell = branchCell(grid, pz);
  if (cell < 0) return null;
  for (const v of [1, 2]) {
    if (work.count > budget) return null;
    const child = Uint8Array.from(grid);
    child[cell] = v;
    const r = (cell / pz.W) | 0;
    const c = cell % pz.W;
    const s = propagate(child, pz, work, [r], [c]);
    if (s === 'contradiction') continue;
    if (s === 'solved') {
      if (verifyGrid(child, pz)) return child;
      continue;
    }
    const found = search(child, pz, work, budget);
    if (found) return found;
  }
  return null;
}

// ---------- per-puzzle driver ----------
function solvePuzzle(pz, budget) {
  const work = { count: 0 };
  searchNodes = 0;
  const grid = new Uint8Array(pz.W * pz.H);
  const st = propagate(grid, pz, work, null, null);
  if (st === 'solved' && verifyGrid(grid, pz)) return { grid, work: work.count, solved: true, nodes: searchNodes };
  if (st === 'contradiction') return { grid, work: work.count, solved: false, nodes: searchNodes };
  const found = search(grid, pz, work, budget);
  if (found) return { grid: found, work: work.count, solved: true, nodes: searchNodes };
  return { grid, work: work.count, solved: false, nodes: searchNodes };
}

function gridToText(grid, pz) {
  const lines = [];
  for (let r = 0; r < pz.H; r++) {
    let s = '';
    for (let c = 0; c < pz.W; c++) s += grid[r * pz.W + c] === 1 ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

// ---------- main ----------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const TOTAL_WORK = Number(process.env.NONO_WORK_BUDGET ?? 700000);
const ids = readdirSync(I).sort();
const puzzles = [];
for (const id of ids) {
  try {
    const text = readFileSync(join(I, id, 'puzzle.txt'), 'utf8');
    puzzles.push({ id, pz: parsePuzzle(text) });
  } catch {
    puzzles.push({ id, pz: null });
  }
}
// Solve smallest first (deterministic order: cells, then id).
puzzles.sort((a, b) => {
  const ca = a.pz ? a.pz.W * a.pz.H : 0;
  const cb = b.pz ? b.pz.W * b.pz.H : 0;
  return ca - cb || (a.id < b.id ? -1 : 1);
});
let remaining = TOTAL_WORK;
let cellsLeft = puzzles.reduce((s, p) => s + (p.pz ? p.pz.W * p.pz.H : 0), 0);
let bigLeft = puzzles.filter((p) => p.pz && p.pz.W * p.pz.H > 2500).length;
for (const { id, pz } of puzzles) {
  if (!pz) {
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), '');
    continue;
  }
  const cells = pz.W * pz.H;
  // Small/medium puzzles get a fixed cap (they use only what they need;
  // the rest stays in `remaining`). Big puzzles split what is left
  // evenly — they cannot be solved within any affordable budget, so a
  // large cap for them only burns wall time.
  let budget;
  if (cells <= 2500) {
    budget = Math.max(20000, Math.min(150000, remaining));
  } else {
    budget = Math.max(20000, Math.floor(remaining / Math.max(1, bigLeft)));
    bigLeft--;
  }
  const res = solvePuzzle(pz, budget);
  remaining -= res.work;
  cellsLeft -= cells;
  if (process.env.NONO_DEBUG) {
    console.error(`[debug] ${id} ${pz.W}x${pz.H} solved=${res.solved} work=${res.work} budget=${budget} nodes=${res.nodes} remaining=${remaining}`);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridToText(res.grid, pz));
}
