export type Car = { id: number; x: number; y: number; len: number; h: boolean };
export type Move = { id: number; to: number };
export const N = 6;
export const RED = 0;

export function mulberry32(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const pos = (c: Car) => (c.h ? c.x : c.y);

export function occupancy(cars: Car[], skip = -1): Int8Array {
  const g = new Int8Array(N * N).fill(-1);
  for (const c of cars) {
    if (c.id === skip) continue;
    for (let i = 0; i < c.len; i++) g[(c.h ? c.y : c.y + i) * N + (c.h ? c.x + i : c.x)] = c.id;
  }
  return g;
}

/** Range [lo, hi] of positions car c can slide to given the rest of the board. */
export function range(cars: Car[], c: Car): [number, number] {
  const g = occupancy(cars, c.id);
  const p = pos(c);
  let lo = p, hi = p;
  const at = (q: number) => (c.h ? g[c.y * N + q] : g[q * N + c.x]);
  while (lo > 0 && at(lo - 1) === -1) lo--;
  while (hi + c.len < N && at(hi + c.len) === -1) hi++;
  return [lo, hi];
}

export function withMove(cars: Car[], m: Move): Car[] {
  return cars.map((c) => (c.id !== m.id ? c : c.h ? { ...c, x: m.to } : { ...c, y: m.to }));
}

export function isSolved(cars: Car[]): boolean {
  const r = cars[RED]!;
  return r.x + r.len === N;
}

export function validMove(cars: Car[], m: Move): boolean {
  const c = cars.find((k) => k.id === m.id);
  if (!c || !Number.isInteger(m.to) || m.to === pos(c)) return false;
  const [lo, hi] = range(cars, c);
  return m.to >= lo && m.to <= hi;
}

function encode(cars: Car[]): string {
  let s = '';
  for (const c of cars) s += String.fromCharCode(48 + pos(c));
  return s;
}
function decode(base: Car[], s: string): Car[] {
  return base.map((c, i) => {
    const p = s.charCodeAt(i) - 48;
    return c.h ? { ...c, x: p } : { ...c, y: p };
  });
}

/** Optimal solution by BFS. A move slides one car any distance. Returns null if unsolvable or capped. */
export function solve(start: Car[], cap = 120000): Move[] | null {
  if (isSolved(start)) return [];
  const startKey = encode(start);
  const parent = new Map<string, { from: string; m: Move }>();
  parent.set(startKey, { from: '', m: { id: -1, to: -1 } });
  let frontier = [startKey];
  while (frontier.length) {
    const next: string[] = [];
    for (const k of frontier) {
      const cars = decode(start, k);
      for (const c of cars) {
        const [lo, hi] = range(cars, c);
        const p = pos(c);
        for (let q = lo; q <= hi; q++) {
          if (q === p) continue;
          const nk = k.slice(0, c.id) + String.fromCharCode(48 + q) + k.slice(c.id + 1);
          if (parent.has(nk)) continue;
          parent.set(nk, { from: k, m: { id: c.id, to: q } });
          if (c.id === RED && c.h && q + c.len === N) {
            const out: Move[] = [];
            let cur = nk;
            while (cur !== startKey) { const e = parent.get(cur)!; out.push(e.m); cur = e.from; }
            return out.reverse();
          }
          next.push(nk);
        }
      }
      if (parent.size > cap) return null;
    }
    frontier = next;
  }
  return null;
}

export const DIFFICULTY = [
  { name: 'Sunday Gridlock', min: 14 },
  { name: 'Monday Crawl', min: 7 },
  { name: 'Tuesday Traffic', min: 9 },
  { name: 'Wednesday Snarl', min: 11 },
  { name: 'Thursday Jam', min: 12 },
  { name: 'Friday Rush Hour', min: 13 },
  { name: 'Saturday Pileup', min: 14 },
];

export function generate(day: string): { cars: Car[]; par: number } {
  const dow = new Date(day + 'T00:00:00Z').getUTCDay();
  const target = DIFFICULTY[dow]!.min;
  const rng = mulberry32(hashStr('jammed:' + day));
  let best: { cars: Car[]; par: number } | null = null;
  const t0 = Date.now();
  for (let attempt = 0; attempt < 20000; attempt++) {
    const cars: Car[] = [{ id: 0, x: Math.floor(rng() * 2), y: 2, len: 2, h: true }];
    const want = 9 + Math.floor(rng() * 5);
    let tries = 0;
    while (cars.length < want && tries++ < 80) {
      const h = rng() < 0.5;
      const len = rng() < 0.7 ? 2 : 3;
      const x = Math.floor(rng() * (h ? N - len + 1 : N));
      const y = Math.floor(rng() * (h ? N : N - len + 1));
      const cand: Car = { id: cars.length, x, y, len, h };
      // keep row 2 sane: horizontal cars on row 2 only to the right of red
      if (h && y === 2 && x < cars[0]!.x + 2) continue;
      const g = occupancy(cars);
      let ok = true;
      for (let i = 0; i < len; i++) if (g[(h ? y : y + i) * N + (h ? x + i : x)] !== -1) ok = false;
      if (ok) cars.push(cand);
    }
    const sol = solve(cars, 40000);
    if (!sol) continue;
    if (!best || sol.length > best.par) best = { cars, par: sol.length };
    if (sol.length >= target && sol.length <= target + 5) return { cars, par: sol.length };
    if (Date.now() - t0 > 2500 && best.par >= target - 2) break;
  }
  return best!;
}
