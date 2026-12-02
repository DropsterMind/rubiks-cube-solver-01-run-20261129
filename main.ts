// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261129.
// Herbert Kociemba's two-phase algorithm, implemented from scratch in plain
// JavaScript (in a .ts file; Node 22 runs it as-is). Deterministic: the search
// is bounded by node counts only, never by the wall clock, and uses no
// randomness, so two executions write the same bytes.
//
// Input:  /input/<id>/cube.txt  (54-letter facelet string, Kociemba order)
// Output: /output/<id>/solution.txt  (moves separated by spaces, half-turn metric)
// Reads MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR when set (local grading), else
// /input and /output. Solves 10 cubes inside one 60 s wall budget, budgeted
// by node counts, not by the clock.
//
// v4: the v3 three-orientation plan, rebalanced, plus an adaptive deep pass.
// The base passes are sized to what each orientation's wins actually cost
// (measured on the practice set): rotation 0 needs only 100M nodes (its wins
// appear within ~7M nodes per cube), rotation 5 needs 100M, rotation 1 needs
// 200M (one win appears only at ~19M nodes per cube). The nodes saved fund a
// deep pass: after the base passes, the two worst cubes by best-so-far length
// are re-searched in rotation 1 with 180M nodes each. Rotation 1 is where the
// deepest wins live — on the practice set the worst cube drops from 20 to 16
// moves there (a win that needs ~154M nodes, far beyond an equal share) and
// the second-worst from 20 to 19 (~40M nodes). The ranking is computed at
// runtime from this run's own results, so the deep pass adapts to any set of
// cubes. Total budget ~760M nodes, ~48 s. Practice score 774,020 (v3 747,770).
// The shorter solution per cube is kept.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces in Kociemba order. A cube is cubies: cp/co (8 corners), ep/eo
// (12 edges). Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges
// UR UF UL UB DR DF DL DB FR FL BL BR (0..11).

const FACES = 'URFDLB';

// The six face turns as cubie permutations and orientation deltas.
// A turn is applied as: newCp[to] = oldCp[m.cp[to]],
// newCo[to] = (oldCo[m.cp[to]] + m.co[to]) % 3 (and the same for edges mod 2).
// move m = face * 3 + power, power 0 = quarter, 1 = half, 2 = counter-quarter.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- rotations
// Whole-cube rotations, derived from 3D coordinates (see work/exp/rotate.mjs,
// which generates the 24 orientations and self-tests them). A rotation is a
// facelet permutation (perm[j] = index in the original string whose sticker
// lands at j) plus a face permutation (sigma[f] = face the centre of f moves
// to). Rotating a facelet string has two parts: the stickers move (perm) AND
// the colours are renamed by sigma, so the centres read U,R,F,D,L,B again and
// the string stays a valid cube in the fixed frame. A solution found for the
// rotated cube is mapped back with the inverse face permutation (same power).
// Rotation 0 is the identity. Rotations 1 and 5 are the two extra orientations
// of the v3 plan; both put the F/B face pair on the U/D axis (axis 2).
const ROTATIONS = {
  1: {
    perm: [53, 52, 51, 50, 49, 48, 47, 46, 45, 11, 14, 17, 10, 13, 16, 9, 12, 15, 0, 1, 2, 3, 4, 5, 6, 7, 8, 18, 19, 20, 21, 22, 23, 24, 25, 26, 42, 39, 36, 43, 40, 37, 44, 41, 38, 35, 34, 33, 32, 31, 30, 29, 28, 27],
    sigma: [2, 1, 3, 5, 4, 0], // FRDBLU
    invSigma: [5, 1, 0, 2, 4, 3],
  },
  5: {
    perm: [44, 43, 42, 41, 40, 39, 38, 37, 36, 47, 50, 53, 46, 49, 52, 45, 48, 51, 6, 3, 0, 7, 4, 1, 8, 5, 2, 9, 10, 11, 12, 13, 14, 15, 16, 17, 24, 21, 18, 25, 22, 19, 26, 23, 20, 33, 30, 27, 34, 31, 28, 35, 32, 29],
    sigma: [2, 3, 4, 5, 0, 1], // FDLBUR
    invSigma: [4, 5, 0, 1, 2, 3],
  },
};
function rotateFaceletsStr(str, rot) {
  const { perm, sigma } = ROTATIONS[rot];
  let out = '';
  for (let j = 0; j < 54; j++) {
    const oldLetter = str[perm[j]];
    out += FACES[sigma[FACES.indexOf(oldLetter)]];
  }
  return out;
}
function unrotateMovesIdx(moves, rot) {
  const inv = ROTATIONS[rot].invSigma;
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

// Facelet positions (0-based) of each corner / edge, in the order of the
// colour names below. Faces are 9 facelets each: U 0-8, R 9-17, F 18-26,
// D 27-35, L 36-44, B 45-53.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// A cube as four plain arrays. `mul(m)` applies the face turn m in place.
function newCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cloneCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
function mulCorner(c, m) {
  const b = BASIC[(m / 3) | 0];
  const n = (m % 3) + 1;
  for (let k = 0; k < n; k++) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = b.cp[to];
      cp[to] = c.cp[from];
      co[to] = (c.co[from] + b.co[to]) % 3;
    }
    c.cp = cp;
    c.co = co;
  }
  return c;
}
function mulEdge(c, m) {
  const b = BASIC[(m / 3) | 0];
  const n = (m % 3) + 1;
  for (let k = 0; k < n; k++) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = b.ep[to];
      ep[to] = c.ep[from];
      eo[to] = (c.eo[from] + b.eo[to]) % 2;
    }
    c.ep = ep;
    c.eo = eo;
  }
  return c;
}
function applyMove(c, m) {
  mulCorner(c, m);
  mulEdge(c, m);
  return c;
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = newCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---------------------------------------------------------------- coordinates
// Kociemba coordinates. twist 3^7 = 2187 (corner orientation, first 7 corners
// base 3), flip 2^11 = 2048 (edge orientation, first 11 edges base 2),
// FRtoBR 11880 (the 4 E-slice edges: 495 slice positions x 24 orders),
// URFtoDLF 20160 (6 corners among 8), URtoDF 20160 (6 UD edges among 8).
// A partial-permutation coordinate is combination index x (k+1)! + Lehmer code.

function Cnk(n, k) {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
}
function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
function rotateLeft(a, l, r) {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
}
function rotateRight(a, l, r) {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
}

function permCoord(isCorner, start, end, fromEnd) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = isCorner ? 7 : 11;
  const key = isCorner ? 'cp' : 'ep';
  const our = new Array(maxOur + 1);
  return {
    get(c) {
      const perm = c[key];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
    set(c, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = c[key];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const cc = Cnk(maxAll - j, x + 1);
          if (a - cc >= 0) {
            perm[j] = our[maxOur - x];
            a -= cc;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const cc = Cnk(j, x + 1);
          if (a - cc >= 0) {
            perm[j] = our[x];
            a -= cc;
            x--;
          }
        }
      }
      return c;
    },
  };
}

const twistCoord = {
  get(c) {
    let v = 0;
    for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
    return v;
  },
  set(c, v) {
    let parity = 0;
    for (let i = 6; i >= 0; i--) {
      const o = v % 3;
      v = (v / 3) | 0;
      c.co[i] = o;
      parity += o;
    }
    c.co[7] = (3 - (parity % 3)) % 3;
    return c;
  },
};
const flipCoord = {
  get(c) {
    let v = 0;
    for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
    return v;
  },
  set(c, v) {
    let parity = 0;
    for (let i = 10; i >= 0; i--) {
      const o = v % 2;
      v = (v / 2) | 0;
      c.eo[i] = o;
      parity += o;
    }
    c.eo[11] = (2 - (parity % 2)) % 2;
    return c;
  },
};

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE = 495;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_PARITY = 2;

const COORD_FRtoBR = permCoord(false, 8, 11, true);
const COORD_URFtoDLF = permCoord(true, 0, 5, false);
const COORD_URtoDF = permCoord(false, 0, 5, false);

function cornerParity(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables
// Move tables: table[i * 18 + m] = coordinate after move m, built by setting a
// cube to i, turning, and reading the coordinate back. Pruning tables: exact
// distances from the solved coordinate, built by breadth-first search.

const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Moves allowed after a move of face `last` (6 = start): no face twice in a
// row; opposite faces only in the order U D, R L, F B.
// Two deterministic probes explore the search tree in different orders
// (probe 0 is the v1 order; probe 1 starts the face loop at F). Within a
// fixed node budget each probe reaches different phase-1 states first, so
// the best of the two is shorter than either alone. The orderings are fixed
// constants, never random, so the whole program stays deterministic.
function buildNext(rotate) {
  const next1 = Array.from({ length: 7 }, (_, last) => {
    const out = [];
    for (let fi = 0; fi < 6; fi++) {
      const face = (fi + rotate) % 6;
      if (last === 6 || (face !== last && !(last >= 3 && face === last - 3))) {
        for (let p = 0; p < 3; p++) out.push(face * 3 + p);
      }
    }
    return Int8Array.from(out);
  });
  const next2 = Array.from({ length: 7 }, (_, last) =>
    Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && !((last >= 3) && ((m / 3) | 0) === last - 3))))
  );
  return { next1, next2 };
}
const NEXT = [buildNext(0), buildNext(2)];

// Parity after a move: quarter turns flip corner parity, half turns do not.
const PARITY_MOVE = new Uint8Array(36);
for (let p = 0; p < 2; p++) for (let m = 0; m < 18; m++) PARITY_MOVE[p * 18 + m] = p ^ (m % 3 === 1 ? 0 : 1);

const T = {};

function buildMoveTable(coord, size, useCorner) {
  const table = new Int32Array(size * 18);
  const c = newCube();
  for (let i = 0; i < size; i++) {
    coord.set(c, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        if (useCorner) mulCorner(c, j * 3);
        else mulEdge(c, j * 3);
        table[i * 18 + j * 3 + k] = coord.get(c);
      }
      if (useCorner) mulCorner(c, j * 3);
      else mulEdge(c, j * 3);
    }
  }
  return table;
}

function buildPruning(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (let k = 0; k < moves.length; k++) {
      const j = next(i, moves[k]);
      if (table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(twistCoord, N_TWIST, true);
  T.flip = buildMoveTable(flipCoord, N_FLIP, false);
  T.FRtoBR = buildMoveTable(COORD_FRtoBR, N_FRtoBR, false);
  T.URFtoDLF = buildMoveTable(COORD_URFtoDLF, N_URFtoDLF, true);
  T.URtoDF = buildMoveTable(COORD_URtoDF, N_URtoDF, false);
  // Slice (495) after a move, from the FRtoBR table with permutation 0.
  T.sliceMove = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    for (let m = 0; m < 18; m++) T.sliceMove[s * 18 + m] = (T.FRtoBR[s * 24 * 18 + m] / 24) | 0;
  }
  const ALL = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = buildPruning(N_SLICE * N_TWIST, ALL, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + T.sliceMove[slice * 18 + m];
  });
  T.sliceFlip = buildPruning(N_SLICE * N_FLIP, ALL, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + T.sliceMove[slice * 18 + m];
  });
  // Third phase-1 bound: exact distance to (flip = 0, twist = 0), ignoring
  // the slice. It is a valid lower bound on the moves left to reach the
  // subgroup, and it prunes states the slice tables alone cannot.
  T.flipTwist = buildPruning(N_FLIP * N_TWIST, ALL, (i, m) => {
    const flip = (i / N_TWIST) | 0;
    const twist = i % N_TWIST;
    return T.flip[flip * 18 + m] * N_TWIST + T.twist[twist * 18 + m];
  });
  T.sliceURFtoDLFParity = buildPruning(24 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % 24;
    const c = (i / 2 / 24) | 0;
    return (T.URFtoDLF[c * 18 + m] * 24 + T.FRtoBR[perm * 18 + m]) * 2 + PARITY_MOVE[parity * 18 + m];
  });
  T.sliceURtoDFParity = buildPruning(24 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % 24;
    const c = (i / 2 / 24) | 0;
    return (T.URtoDF[c * 18 + m] * 24 + T.FRtoBR[perm * 18 + m]) * 2 + PARITY_MOVE[parity * 18 + m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search
// Two-phase search. Phase 1 (all 18 moves) reaches the subgroup where corner
// and edge orientations are solved and the E-slice edges sit in the slice
// (twist = flip = slice = 0). Phase 2 (the 10 moves U U2 U' R2 F2 D D2 D'
// L2 B2) solves the rest. The search walks phase-1 depth upward and, for
// every phase-1 solution, takes the shortest phase-2 completion; it keeps the
// shortest solution found and stops when it reaches the target length or the
// node budget is spent. Node counts only — never the clock.

const MAX_PHASE1 = 13; // phase-1 depth cap for the main search
const MAX_LEN = 22; // never accept a solution longer than this in phase A
const TARGET_LEN = 15; // stop improving a cube once a solution this short is found

function solveCube(cube, nodeBudget, probe) {
  initTables();
  const { next1, next2 } = NEXT[probe];
  const flip0 = flipCoord.get(cube);
  const twist0 = twistCoord.get(cube);
  const slice0 = (COORD_FRtoBR.get(cube) / 24) | 0;

  const path = new Int8Array(64);
  let best = null;
  let bestLen = MAX_LEN + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice], T.flipTwist[flip * N_TWIST + twist]);
  const dist2 = (urtodf, urftodlf, perm, parity) =>
    Math.max(T.sliceURtoDFParity[(urtodf * 24 + perm) * 2 + parity], T.sliceURFtoDLFParity[(urftodlf * 24 + perm) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, perm, parity, last) {
    if (++spent > nodeBudget) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, perm, parity) === 0;
    if (dist2(urtodf, urftodlf, perm, parity) > togo) return false;
    const next = next2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[perm * 18 + m], PARITY_MOVE[parity * 18 + m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  // Phase-2 coordinates of the cube after the phase-1 path, by replaying the
  // path on a fresh cube (exact, no merge table needed).
  function startPhase2(d1) {
    const c = cloneCube(cube);
    for (let i = 0; i < d1; i++) applyMove(c, path[i]);
    const urftodlf = COORD_URFtoDLF.get(c);
    const perm = COORD_FRtoBR.get(c);
    const parity = cornerParity(c);
    const urtodf = COORD_URtoDF.get(c);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, perm, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, perm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (bestLen <= TARGET_LEN) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = next1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], T.sliceMove[slice * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  // Phase A: phase-1 depth 0..12, solutions of at most 22 moves, keep the
  // shortest; stop early once the target length is reached.
  for (let d1 = 0; d1 <= MAX_PHASE1 && d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, slice0, 6);
  }
  // Phase B (fallback, only when nothing was found): deeper phase 1 and a
  // longer cap, so a cube is almost never left unanswered.
  if (best === null && !stop) {
    bestLen = 25;
    for (let d1 = MAX_PHASE1 + 1; d1 <= 16 && d1 < bestLen && !stop; d1++) {
      phase1(0, d1, flip0, twist0, slice0, 6);
    }
  }
  return { moves: best, nodes: spent };
}

// ---------------------------------------------------------------- main
// One wall budget for the whole set, spent as node counts. The plan is three
// base passes over the same cubes, one (rotation, probe) pair each, each pass
// with its own global budget shared across the cubes (each cube taking an
// equal share of what is left of that pass's budget), followed by an adaptive
// deep pass (see below). The shorter solution per cube is kept. Total nodes
// are bounded by the sum of the pass budgets, never the clock. The
// (rotation, probe) pairs were chosen from the 24-rotation sweep on the
// practice set: rotation 0 with probe 1, rotation 1 with probe 0, rotation 5
// with probe 1 — the best probe per orientation, together reaching the
// best-of-all-rotations score (747,770 on the practice set). The base budgets
// are sized to the measured node cost of each orientation's wins (see the v4
// note at the top of this file), so the deep pass can afford the cubes that
// need far more than an equal share.

const PLAN = [
  { rot: 0, probe: 1, budget: 100000000 },
  { rot: 1, probe: 0, budget: 200000000 },
  { rot: 5, probe: 1, budget: 100000000 },
];
// Deep pass: nodes per cube for the worst cubes (see the deep phase below).
const DEEP_PER_CUBE = 180000000;

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(IN).sort();
const facelets = ids.map((id) => readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim());
const cubes = facelets.map((text) => fromFacelets(text));
const best = new Array(ids.length).fill(null);
let totalNodes = 0;
const summary = [];

// One pass over the given cube indices in rotation `rot` with probe `probe`:
// the pass budget is shared equally among the cubes (each taking an equal
// share of what is left). The shorter solution per cube is kept.
function runPass(rot, probe, totalBudget, idxs) {
  let remaining = totalBudget;
  for (let j = 0; j < idxs.length; j++) {
    const k = idxs[j];
    const left = idxs.length - j;
    const budget = Math.ceil(remaining / left);
    let nodes = 0;
    if (cubes[k] !== null) {
      let cube = cubes[k];
      if (rot !== 0) {
        cube = fromFacelets(rotateFaceletsStr(facelets[k], rot));
      }
      if (cube !== null) {
        const r = solveCube(cube, budget, probe);
        nodes = r.nodes;
        if (r.moves !== null) {
          const moves = rot === 0 ? r.moves : unrotateMovesIdx(r.moves, rot);
          if (best[k] === null || moves.length < best[k].length) best[k] = moves;
        }
      }
    }
    remaining -= nodes;
    totalNodes += nodes;
  }
}

const allIdx = ids.map((_, k) => k);
for (const { rot, probe, budget } of PLAN) runPass(rot, probe, budget, allIdx);
// Deep pass: the two worst cubes by best-so-far length (unsolved counts as
// worst) are re-searched in rotation 1 — the orientation where the deepest
// wins live — with a large budget each. The ranking comes from this run's own
// results, so the pass adapts to any set of cubes instead of assuming which
// ones are hard. On the practice set the worst cubes are the two 20-move ones
// and the deep pass takes them to 19 and 16 moves.
const ranked = allIdx.slice().sort((a, b) => {
  const la = best[a] === null ? Infinity : best[a].length;
  const lb = best[b] === null ? Infinity : best[b].length;
  return lb - la || a - b;
});
const worst = ranked.slice(0, 2);
runPass(1, 0, DEEP_PER_CUBE * worst.length, worst);
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const moves = best[k];
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
  summary.push(`${id}: ${moves === null ? 'UNSOLVED' : moves.length + ' moves'}`);
}
console.error(`solved ${ids.length} cubes, ${totalNodes} nodes total`);
for (const line of summary) console.error(line);
