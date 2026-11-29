import type { KeyValueStore } from '../connect/remember';

/**
 * Reviews: a person's verdict, note and failure-type tags on session traces.
 * Kept in localStorage (never sent anywhere), and exportable as a file so they can be moved or backed up.
 */

export type Verdict = 'pass' | 'fail' | 'defer';
export interface Review { verdict: Verdict; note: string; types: string[]; at: number }
export interface FailureType { id: string; name: string; description?: string }
export interface EvalsState { reviews: Record<string, Review>; types: FailureType[]; queue: string[] }

const KEY = 'agentsdeck:evals';
const VERSION = 1;

export const emptyEvals: EvalsState = { reviews: {}, types: [], queue: [] };

/** True for the saved shape; anything else (older app, hand-edited file) is not trusted. */
function isState(x: unknown): x is EvalsState {
  const s = x as EvalsState | null;
  return !!s && typeof s === 'object' && !!s.reviews && typeof s.reviews === 'object' && Array.isArray(s.types) && Array.isArray(s.queue);
}

function parse(text: string): EvalsState | null {
  try {
    const saved = JSON.parse(text) as { v?: number; state?: unknown };
    return saved.v === VERSION && isState(saved.state) ? saved.state : null;
  } catch {
    return null;
  }
}

export function loadEvals(store: KeyValueStore): EvalsState {
  try {
    const raw = store.getItem(KEY);
    return (raw && parse(raw)) || emptyEvals;
  } catch {
    return emptyEvals;
  }
}

/** False when the browser refuses, such as when storage is full or turned off. */
export function saveEvals(state: EvalsState, store: KeyValueStore): boolean {
  try {
    store.setItem(KEY, JSON.stringify({ v: VERSION, state }));
    return true;
  } catch {
    return false;
  }
}

export function setReview(s: EvalsState, traceId: string, r: Review): EvalsState {
  return { ...s, reviews: { ...s.reviews, [traceId]: r } };
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'type';

export function addType(s: EvalsState, name: string): { state: EvalsState; id: string } {
  const clean = name.trim();
  const same = s.types.find((t) => t.name.trim().toLowerCase() === clean.toLowerCase());
  if (same) return { state: s, id: same.id };
  // two different names can slug alike ("Bad!" and "bad?"), so count up until the id is free
  const base = slug(clean);
  let id = base;
  for (let n = 2; s.types.some((t) => t.id === id); n++) id = `${base}-${n}`;
  return { state: { ...s, types: [...s.types, { id, name: clean }] }, id };
}

export function exportEvals(s: EvalsState): string {
  return JSON.stringify({ v: VERSION, state: s }, null, 2);
}

export function importEvals(text: string): EvalsState | null {
  return parse(text);
}

/**
 * How many of the latest fail reviews turned up no new failure type.
 * A long streak means more reviewing is finding nothing new: the list of types is probably complete.
 */
export function quietStreak(s: EvalsState): number {
  const fails = Object.values(s.reviews).filter((r) => r.verdict === 'fail').sort((a, b) => a.at - b.at);
  const seen = new Set<string>();
  const introduced = fails.map((r) => {
    const fresh = r.types.some((t) => !seen.has(t));
    r.types.forEach((t) => seen.add(t));
    return fresh;
  });
  let n = 0;
  while (n < introduced.length && !introduced[introduced.length - 1 - n]) n++;
  return n;
}
