import { randomInt } from 'node:crypto';

/** UNQ-RNG: every random choice of the uniqueizer goes through this interface. */
export interface Rng {
  /** Integer in [minInclusive, maxExclusive). */
  int(minInclusive: number, maxExclusive: number): number;
  pick<T>(items: readonly T[]): T;
  /** `n` decimal digits. */
  digits(n: number): string;
  /** `n` characters drawn from `alphabet`. */
  chars(n: number, alphabet: string): string;
}

function fromIntSource(int: (min: number, max: number) => number): Rng {
  const rng: Rng = {
    int,
    pick: (items) => {
      if (items.length === 0) throw new Error('pick() from an empty list');
      return items[int(0, items.length)]!;
    },
    digits: (n) => {
      let s = '';
      for (let i = 0; i < n; i++) s += String(int(0, 10));
      return s;
    },
    chars: (n, alphabet) => {
      let s = '';
      for (let i = 0; i < n; i++) s += alphabet[int(0, alphabet.length)];
      return s;
    },
  };
  return rng;
}

/** Production RNG backed by `crypto.randomInt`. */
export function cryptoRng(): Rng {
  return fromIntSource((min, max) => randomInt(min, max));
}

/** Deterministic RNG (mulberry32) for tests and golden files. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return fromIntSource((min, max) => min + Math.floor(next() * (max - min)));
}
