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
// a copy per load, so one caller changing its state never changes the shared empty one
const fresh = (): EvalsState => ({ reviews: {}, types: [], queue: [] });

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isString = (x: unknown): x is string => typeof x === 'string';

function cleanReview(x: unknown): Review | null {
  if (!isObject(x)) return null;
  const { verdict, note, types, at } = x;
  const ok = (verdict === 'pass' || verdict === 'fail' || verdict === 'defer') && isString(note) && Array.isArray(types) && types.every(isString) && typeof at === 'number' && Number.isFinite(at);
  return ok ? { verdict, note, types: [...(types as string[])], at } : null;
}

function cleanType(x: unknown): FailureType | null {
  if (!isObject(x) || !isString(x.id) || !isString(x.name) || !x.name.trim()) return null;
  return isString(x.description) ? { id: x.id, name: x.name, description: x.description } : { id: x.id, name: x.name };
}

/** The saved state with bad entries dropped (a hand-edited file must not crash the report), or null when the top level is wrong. */
function sanitize(x: unknown): EvalsState | null {
  if (!isObject(x) || !isObject(x.reviews) || !Array.isArray(x.types) || !Array.isArray(x.queue)) return null;
  const reviews: Record<string, Review> = {};
  for (const [id, r] of Object.entries(x.reviews)) {
    const clean = cleanReview(r);
    if (clean) reviews[id] = clean;
  }
  return {
    reviews,
    types: x.types.map(cleanType).filter((t): t is FailureType => t !== null),
    queue: x.queue.filter(isString),
  };
}

function parse(text: string): EvalsState | null {
  try {
    const saved = JSON.parse(text) as { v?: number; state?: unknown } | null;
    return saved?.v === VERSION ? sanitize(saved.state) : null;
  } catch {
    return null;
  }
}

export function loadEvals(store: KeyValueStore): EvalsState {
  try {
    const raw = store.getItem(KEY);
    return (raw && parse(raw)) || fresh();
  } catch {
    return fresh();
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

/** A review with this verdict. Only a new verdict stamps the time: pressing the same one again keeps when it was first judged. */
export function verdictReview(prev: Review | undefined, verdict: Verdict, note: string, types: string[], now: number): Review {
  return { verdict, note, types, at: prev?.verdict === verdict ? prev.at : now };
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'type';

/** A blank name adds nothing: the state comes back unchanged with id ''. */
export function addType(s: EvalsState, name: string): { state: EvalsState; id: string } {
  const clean = name.trim();
  if (!clean) return { state: s, id: '' };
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
