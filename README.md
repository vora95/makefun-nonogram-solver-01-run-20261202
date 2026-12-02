[![Nonogram Solver](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/vora95/makefun-nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/vora95/makefun-nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram Solver

A deterministic nonogram (paint-by-numbers) solver for the make.fun
bounty `nonogram-solver-01-run-20261202`. One program answers all 10
puzzles of a set in a single run: `node /bot/main.ts` reads
`puzzle.txt` files from the input directory and writes a
`solution.txt` grid for each one.

## Method

- **Exact line solving.** Each row/column is solved with a
  forward/backward dynamic program over its block clues: a cell is
  forced only when it has the same value in every placement consistent
  with the clues and the cells already known.
- **Fixed-point propagation with incremental dirty sets.** Lines are
  re-solved only when a cell they contain changes, so a one-cell trial
  costs a handful of line solves instead of a full sweep.
- **Full-grid probing at every search node.** Every unknown cell is
  tried both filled and empty on a copy; a value that contradicts is
  ruled out, and cells both trials agree on are forced. Passes repeat
  until nothing moves.
- **Depth-first cell branching.** When probing stalls, branch on the
  first unknown cell of the most-constrained line, filled first.

The work budget is counted in line solves — never wall-clock time —
so two runs on the same set write byte-identical output. No network,
no dependencies, Node standard library only.

## Practice set results

| Instance | Size | Result |
| --- | --- | --- |
| i001–i004 | 22×17 – 30×24 | solved |
| i005 | 44×43 | solved |
| i006 | 49×40 | solved |
| i007–i010 | 60×70 | fallback grid (format-valid) |

Practice score **600,000** (6/10, `passed=1`), above the house
baseline line-guess 1.0.0 (200,000). Run time for the whole practice
set is well inside the 60-second wall.

## Layout

- `main.ts` — the whole solver (entrypoint, run with `node main.ts`)
- `LICENSE` — MIT
