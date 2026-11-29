import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from '../connect/remember';
import { addType, emptyEvals, exportEvals, importEvals, loadEvals, quietStreak, saveEvals, setReview, type EvalsState, type Review } from './reviews';

function memory(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
const rev = (verdict: Review['verdict'], types: string[], at: number): Review => ({ verdict, note: '', types, at });

describe('loadEvals and saveEvals', () => {
  it('round-trips through a store', () => {
    const store = memory();
    const s = setReview(emptyEvals, 'a', rev('fail', ['x'], 1));
    expect(saveEvals(s, store)).toBe(true);
    expect(loadEvals(store)).toEqual(s);
  });

  it('loads empty on missing, broken or other-version data', () => {
    const store = memory();
    expect(loadEvals(store)).toEqual(emptyEvals);
    store.setItem('agentsdeck:evals', '{nope');
    expect(loadEvals(store)).toEqual(emptyEvals);
    store.setItem('agentsdeck:evals', JSON.stringify({ v: 2, state: emptyEvals }));
    expect(loadEvals(store)).toEqual(emptyEvals);
  });

  it('returns false when the store refuses', () => {
    const store: KeyValueStore = {
      ...memory(),
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(saveEvals(emptyEvals, store)).toBe(false);
  });
});

describe('addType', () => {
  it('returns the existing id for the same name, ignoring case and spaces', () => {
    const a = addType(emptyEvals, ' Wrong tool ');
    const b = addType(a.state, 'wrong tool');
    expect(b.id).toBe(a.id);
    expect(b.state.types).toHaveLength(1);
  });

  it('gives different names that slug alike different ids', () => {
    const a = addType(emptyEvals, 'Bad!');
    const b = addType(a.state, 'bad?');
    expect(b.id).not.toBe(a.id);
    expect(b.state.types).toHaveLength(2);
  });
});

describe('export and import', () => {
  it('round-trips', () => {
    const s = addType(setReview(emptyEvals, 'a', rev('pass', [], 5)), 'Oops').state;
    expect(importEvals(exportEvals(s))).toEqual(s);
    expect(JSON.parse(exportEvals(s)).v).toBe(1);
  });

  it('rejects junk', () => {
    expect(importEvals('nope')).toBeNull();
    expect(importEvals('{"v":2}')).toBeNull();
  });
});

describe('quietStreak', () => {
  const state = (reviews: Review[]): EvalsState => ({
    ...emptyEvals,
    reviews: Object.fromEntries(reviews.map((r, i) => [`t${i}`, r])),
  });

  it('counts trailing fails that reuse earlier types', () => {
    expect(quietStreak(state([rev('fail', ['a'], 1), rev('fail', ['b'], 2), rev('fail', ['a'], 3), rev('fail', ['b'], 4)]))).toBe(2);
  });

  it('is 0 when the latest fail adds a new type', () => {
    expect(quietStreak(state([rev('fail', ['a'], 1), rev('fail', ['a'], 2), rev('fail', ['c'], 3)]))).toBe(0);
  });
});
