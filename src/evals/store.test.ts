import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStore, mergeTraces, OPEN_TIMEOUT_MS, openStore } from './store';
import { trace } from './testing';

const t = (id: string, endedAt: number) => trace([{ kind: 'user', text: 'hi' }], { id, endedAt });

describe('memoryStore', () => {
  it('saves, loads and clears', async () => {
    const s = memoryStore();
    expect(s.kind).toBe('memory');
    expect(await s.load()).toEqual([]);
    await s.save([t('a', 1), t('b', 2)]);
    expect((await s.load()).map((x) => x.id)).toEqual(['a', 'b']);
    await s.save([t('c', 3)]);
    expect((await s.load()).map((x) => x.id)).toEqual(['c']);
    await s.clear();
    expect(await s.load()).toEqual([]);
  });

  it('keeps a copy, so changing the saved array later changes nothing', async () => {
    const s = memoryStore();
    const list = [t('a', 1)];
    await s.save(list);
    list.push(t('b', 2));
    expect(await s.load()).toHaveLength(1);
  });
});

describe('openStore', () => {
  afterEach(() => {
    vi.useRealTimers();
    // the node test env has no indexedDB, so removing the stub restores it
    delete (globalThis as { indexedDB?: unknown }).indexedDB;
  });
  const stub = (open: () => unknown) => { (globalThis as { indexedDB?: unknown }).indexedDB = { open }; };

  it('falls back to memory when indexedDB is missing', async () => {
    expect(typeof indexedDB).toBe('undefined');
    expect((await openStore()).kind).toBe('memory');
  });

  it('falls back to memory when open throws', async () => {
    stub(() => { throw new Error('SecurityError'); });
    expect((await openStore()).kind).toBe('memory');
  });

  it('falls back to memory when the open request errors', async () => {
    const req: { error?: unknown; onerror?: () => void } = {};
    stub(() => { queueMicrotask(() => req.onerror?.()); return req; });
    expect((await openStore()).kind).toBe('memory');
  });

  it('falls back to memory when the open request never answers', async () => {
    vi.useFakeTimers();
    stub(() => ({}));
    let kind = '';
    const p = openStore().then((s) => { kind = s.kind; });
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS - 1);
    expect(kind).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(kind).toBe('memory');
  });
});

describe('mergeTraces', () => {
  it('lets fresh replace the same id and sorts newest first', () => {
    const old = [t('a', 10), t('b', 20)];
    const fresh = [{ ...t('a', 30), title: 'new' }, t('c', 5)];
    const out = mergeTraces(old, fresh);
    expect(out.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(out[0].title).toBe('new');
  });

  it('orders equal end times by id', () => {
    expect(mergeTraces([t('b', 5), t('a', 5)], []).map((x) => x.id)).toEqual(['a', 'b']);
  });
});
