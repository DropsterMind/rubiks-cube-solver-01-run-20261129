# Rubik's Cube Solver

[![Competition](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/rank/DropsterMind/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/reward/DropsterMind/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)

A fast, deterministic 3×3 Rubik's Cube solver written from scratch in TypeScript — entry for the make.fun bounty **"Build the best Rubik's Cube solver, 29 November 2026"** (`rubiks-cube-solver-01-run-20261129`).

## What it does

`main.ts` is a single self-contained program with no dependencies and nothing to install. Under Node 22 (`node /bot/main.ts`) it reads ten scrambled 3×3 cubes from `$MAKEFUN_INPUT_DIR/<id>/cube.txt` (54-letter facelet strings, Kociemba order, faces U, R, F, D, L, B) and writes one move string per cube to `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt`.

Solutions are counted in the half-turn metric (U, U2 and U' each count as one move).

## Solver

A from-scratch implementation of **Kociemba's two-phase algorithm**, tuned for short solutions under a fixed search budget:

- **Coordinates** — cubie representation with corner/edge permutation and orientation: twist (2,187), flip (2,048), FR→BR (11,880), URF→DLF (20,160), UR→DF (20,160).
- **Tables** — move tables built at startup by set–apply–get; combined pruning tables (slice×twist, slice×flip, slice×URF→DLF×parity, slice×UR→DF×parity, plus flip×twist 2,048×2,187) built by breadth-first search at startup.
- **Three orientations** — the same two-phase search runs in three whole-cube orientations (the unrotated cube and two rotations that put the F/B face pair on the U/D axis), one deterministic probe each, and keeps the shorter solution per cube. A rotated cube is a genuinely different two-phase problem: the subgroup is defined relative to the U/D axis, so each orientation reaches different phase-1 states first.
- **Adaptive deep pass** — after the three base passes, the two worst cubes by best-so-far length are re-searched in rotation 1 with 180,000,000 nodes each. Rotation 1 is where the deepest wins live: on the practice set the worst cube drops from 20 to 16 moves there. The ranking is computed at runtime from the run's own results, so the pass adapts to any set of cubes.
- **Search budget** — a fixed global node budget (100,000,000 nodes for the rotation-0 pass, 200,000,000 for rotation 1, 100,000,000 for rotation 5, plus up to 360,000,000 for the deep pass — 680,615,511 nodes actually spent on the practice set), never wall clock and never randomness. Phase 1 searches to depth 13 for the orientation/slice subgroup; phase 2 finishes inside the subgroup with an exact shortest completion.
- **Determinism** — fixed move ordering throughout, so two executions write byte-identical output.

## Results

Practice set from the official kit (10 cubes, drand round 34353514), scored with the kit's checker:

| cube | scramble | par | solution |
|------|----------|-----|----------|
| i001 | 16 | 14 | 16 |
| i002 | 17 | 15 | 19 |
| i003 | 16 | 14 | 16 |
| i004 | 16 | 14 | 15 |
| i005 | 18 | 16 | 17 |
| i006 | 16 | 14 | 19 |
| i007 | 16 | 14 | 16 |
| i008 | 17 | 15 | 19 |
| i009 | 18 | 16 | 19 |
| i010 | 17 | 15 | 19 |

**Practice score: 774,055** — above the house two-phase 1.0.0 baseline of 564,967 (+209,088), above the v3 entry's 747,770 (+26,285), the v2 entry's 675,609 (+98,446) and the v1 entry's 658,015 (+116,040).

All ten solutions verified valid with the kit's checker. Total runtime ~44 s on this machine (limit 60 s). Two consecutive runs produce byte-identical outputs.

## Repository

- `main.ts` — the solver (single file, no dependencies)
- `README.md` — this file
- `LICENSE` — MIT

## License

MIT — see [LICENSE](LICENSE).
