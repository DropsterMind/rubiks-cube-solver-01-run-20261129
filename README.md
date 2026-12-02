# Rubik's Cube Solver — make.fun bounty entry

[![Competition](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/rank/DropsterMind/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/reward/DropsterMind/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)

Entry for the make.fun bounty **"Build the best Rubik's Cube solver, 29 November 2026"**
(`rubiks-cube-solver-01-run-20261129`).

## What it does

`main.ts` is a single self-contained TypeScript program (no dependencies, nothing
installed). Node 22 runs `node /bot/main.ts`; it reads ten scrambled 3×3 cubes from
`$MAKEFUN_INPUT_DIR/<id>/cube.txt` (54-letter facelet strings, Kociemba order) and
writes a move string for each to `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt`.

## Solver

A from-scratch implementation of **Kociemba's two-phase algorithm**:

- Cubie coordinates: corner/edge permutation and orientation (twist 2187, flip 2048,
  FR→BR 11880, URF→DLF 20160, UR→DF 20160).
- Move tables built at startup by set–apply–get; combined pruning tables
  (slice×twist, slice×flip, slice×URF→DLF×parity, slice×UR→DF×parity) built by
  breadth-first search at startup.
- Phase 1 searches to depth 13 for the orientation/slice subgroup; phase 2 finishes
  inside the subgroup with an exact shortest completion. Phase-1 depth is increased
  until the best total length stops improving or the node budget is spent.
- Search is bounded by a **fixed global node budget** (200,000,000 nodes shared across
  the ten cubes), never by wall clock and never by randomness, so two executions
  write identical bytes. Deterministic move ordering throughout.

## Practice-set results (kit practice set, 10 cubes)

| cube | scramble | par | solution | points |
|------|----------|-----|----------|--------|
| i001 | 16 | 14 | 16 | 812,500 |
| i002 | 17 | 15 | 21 | 608,163 |
| i003 | 16 | 14 | 20 | 592,000 |
| i004 | 16 | 14 | 21 | 555,556 |
| i005 | 18 | 16 | 19 | 767,313 |
| i006 | 16 | 14 | 20 | 592,000 |
| i007 | 16 | 14 | 20 | 592,000 |
| i008 | 17 | 15 | 19 | 698,615 |
| i009 | 18 | 16 | 20 | 712,000 |
| i010 | 17 | 15 | 20 | 650,000 |

**Practice score: 658,015** (house two-phase 1.0.0 baseline: 564,967).
All ten solutions verified valid with the kit's checker. Total runtime ~10.5 s on
this machine (limit 60 s). Two consecutive runs produce byte-identical outputs.

## License

MIT — see [LICENSE](LICENSE).
