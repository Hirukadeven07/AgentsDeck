import { describe, expect, it, vi } from 'vitest';
import type { KeyValueStore } from '../connect/remember';
import { MAX_SESSIONS, type PickedLog } from './sources/pick';
import { memoryStore, type TraceStore } from './store';
import { trace } from './testing';
import { apiOf, createEvals, NONE_FOUND, type EvalsDeps, type Loader } from './useEvals';

function memoryKv(): KeyValueStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

const browserLike = (store: TraceStore): TraceStore => ({ ...store, kind: 'browser' });
const file = (name: string): PickedLog => ({ webkitRelativePath: `projects/x/${name}`, size: 1, lastModified: 1, text: async () => '' });
const done = (ts = [trace([{ kind: 'user' }, { kind: 'assistant' }], { id: 'real-1' })]): Loader => async () => ({ traces: ts, skipped: { tooBig: 0, overCap: 0, unreadable: 0 } });

function model(over: Partial<EvalsDeps> = {}) {
  return createEvals({ kv: memoryKv(), openStore: async () => browserLike(memoryStore()), load: done(), demo: async () => [], now: () => 1, ...over });
}

describe('createEvals', () => {
  it('reads the picked files before the input is cleared', async () => {
    // a FileList is emptied in place when its input's value is reset, which the page does right after the call
    const list: PickedLog[] = [file('a.jsonl'), file('b.jsonl')];
    const load = vi.fn(done());
    const m = model({ load });
    const connecting = m.connect(list);
    list.length = 0;
    await connecting;
    expect(load.mock.calls[0][0]).toHaveLength(2);
    expect(m.get().stored.map((t) => t.id)).toEqual(['real-1']);
  });

  it('builds a review queue from the connected sessions', async () => {
    const m = model();
    await m.connect([file('a.jsonl')]);
    expect(m.get().evals.queue).toEqual(['real-1']);
  });

  it('stops remembering when saving the sessions fails', async () => {
    const failing: TraceStore = { ...browserLike(memoryStore()), save: () => Promise.reject(new Error('quota')) };
    const m = model({ openStore: async () => failing });
    await m.start();
    expect(m.get().remembered).toBe(true);
    await m.connect([file('a.jsonl')]);
    expect(m.get().remembered).toBe(false);
    expect(m.get().error).toBeNull();
  });

  it('stops remembering on a memory store or without localStorage', async () => {
    const mem = model({ openStore: async () => memoryStore() });
    await mem.start();
    expect(mem.get().remembered).toBe(false);
    expect(model({ kv: null }).get().remembered).toBe(false);
  });

  it('says so when the folder has no sessions', async () => {
    const m = model({ load: done([]) });
    await m.connect([file('notes.txt')]);
    expect(m.get().error).toBe(NONE_FOUND);
    expect(m.get().progress).toBeNull();
    expect(m.get().stored).toEqual([]);
  });

  it('does not say none were found when the sessions there could not be read', async () => {
    const m = model({ load: async () => ({ traces: [], skipped: { tooBig: 0, overCap: 0, unreadable: 2 } }) });
    await m.connect([file('a.jsonl')]);
    expect(m.get().error).toBeNull();
    expect(m.get().skipped?.unreadable).toBe(2);
  });

  it('keeps at most the newest MAX_SESSIONS sessions when more are added', async () => {
    const old = Array.from({ length: MAX_SESSIONS }, (_, n) => trace([{ kind: 'user' }], { id: `old-${n}`, endedAt: n }));
    const fresh = Array.from({ length: 10 }, (_, n) => trace([{ kind: 'user' }], { id: `new-${n}`, endedAt: 10_000 + n }));
    const stored = browserLike(memoryStore());
    await stored.save(old);
    const m = model({ openStore: async () => stored, load: done(fresh) });
    await m.connect([file('a.jsonl')]);
    expect(m.get().stored).toHaveLength(MAX_SESSIONS);
    expect(m.get().stored[0].id).toBe('new-9');
    expect(m.get().stored.some((t) => t.id === 'old-0')).toBe(false);
    expect(await stored.load()).toHaveLength(MAX_SESSIONS);
  });

  it('counts added sessions that are too old to keep, so the skipped line mentions them', async () => {
    const recent = Array.from({ length: MAX_SESSIONS }, (_, n) => trace([{ kind: 'user' }], { id: `recent-${n}`, endedAt: 10_000 + n }));
    const older = Array.from({ length: 3 }, (_, n) => trace([{ kind: 'user' }], { id: `older-${n}`, endedAt: n }));
    const stored = browserLike(memoryStore());
    await stored.save(recent);
    const m = model({ openStore: async () => stored, load: done(older) });
    await m.connect([file('a.jsonl')]);
    expect(m.get().stored.some((t) => t.id.startsWith('older'))).toBe(false);
    expect(m.get().skipped?.overCap).toBe(3);
  });

  it('forgets the sessions but keeps the reviews', async () => {
    const kv = memoryKv();
    const m = model({ kv });
    await m.connect([file('a.jsonl')]);
    m.review('real-1', { verdict: 'fail', note: 'wrong file', types: [], at: 1 });
    await m.forget();
    expect(m.get().stored).toEqual([]);
    expect(m.get().evals.reviews['real-1']?.verdict).toBe('fail');
    // and they come back after a reload
    expect(model({ kv }).get().evals.reviews['real-1']?.note).toBe('wrong file');
  });

  it('replaces the reviews with imported ones and keeps them after a reload', () => {
    const kv = memoryKv();
    const m = model({ kv });
    m.review('old', { verdict: 'pass', note: '', types: [], at: 1 });
    const imported = { reviews: { a: { verdict: 'fail' as const, note: 'gave up', types: ['gave-up'], at: 2 } }, types: [{ id: 'gave-up', name: 'Gave up' }], queue: ['a'] };
    m.importReviews(imported);
    expect(m.get().evals).toEqual(imported);
    expect(model({ kv }).get().evals).toEqual(imported);
  });

  it('opens no store, reads no sessions and computes no checks before start()', async () => {
    const openStore = vi.fn(async () => browserLike(memoryStore()));
    const demo = vi.fn(async () => [trace([{ kind: 'user' }], { id: 'demo' })]);
    const m = model({ openStore, demo });
    const results = vi.spyOn(m, 'results');
    const api = apiOf(m, m.get());
    expect(api.traces).toEqual([]);
    expect(openStore).not.toHaveBeenCalled();
    expect(demo).not.toHaveBeenCalled();
    expect(results).not.toHaveBeenCalled();

    api.start();
    api.start();
    await m.start();
    await Promise.resolve();
    expect(openStore).toHaveBeenCalledTimes(1);
    expect(demo).toHaveBeenCalledTimes(1);
    // checks run only once something reads them
    const after = apiOf(m, m.get());
    expect(results).not.toHaveBeenCalled();
    expect(after.results.get('demo')).toBeDefined();
    expect(results).toHaveBeenCalledTimes(1);
  });

  it('shows the demo sessions only after the stored ones loaded', async () => {
    const stored = browserLike(memoryStore());
    await stored.save([trace([], { id: 'kept' })]);
    const m = model({ openStore: async () => stored, demo: async () => [trace([], { id: 'demo' })] });
    await m.start();
    await Promise.resolve();
    expect(m.traces().map((t) => t.id)).toEqual(['kept']);
  });
});
