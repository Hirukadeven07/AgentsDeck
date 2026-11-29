import type { CheckResults } from './checks';
import type { Trace } from './types';

/**
 * Picks the sessions a person reviews: failing ones, unusually long ones, and always a
 * random share, so failures the checks don't describe still turn up.
 */

export const QUEUE_SIZE = 100;
const FAILING_SLOTS = 50;
const OUTLIER_SLOTS = 20;

/** Small seeded PRNG: same seed, same sequence, floats in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates, in place. */
function shuffle<T>(xs: T[], rand: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j]!, xs[i]!];
  }
  return xs;
}

export function buildQueue(traces: Trace[], results: Map<string, CheckResults>, seed: number): string[] {
  const rand = mulberry32(seed);
  const fails = (t: Trace) => Object.values(results.get(t.id) ?? {}).some((r) => !r.pass);
  const newestFirst = (a: Trace, b: Trace) => b.endedAt - a.endedAt;

  const failing = traces.filter(fails).sort(newestFirst);
  const passing = traces.filter((t) => !fails(t));

  const picked: Trace[] = failing.slice(0, FAILING_SLOTS);
  // Outliers and the random fill come only from passing traces, so the random share stays real.
  const outliers = [...passing].sort((a, b) => b.steps.length - a.steps.length).slice(0, OUTLIER_SLOTS);
  picked.push(...outliers);

  const chosen = new Set(picked);
  const rest = shuffle(passing.filter((t) => !chosen.has(t)), rand);
  picked.push(...rest.slice(0, Math.max(0, QUEUE_SIZE - picked.length)));

  // If passing traces ran out, top up with the remaining failing ones, newest first.
  if (picked.length < QUEUE_SIZE) picked.push(...failing.slice(FAILING_SLOTS, FAILING_SLOTS + QUEUE_SIZE - picked.length));

  return shuffle(picked.map((t) => t.id), rand);
}
