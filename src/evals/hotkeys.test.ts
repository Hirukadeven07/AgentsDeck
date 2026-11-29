import { afterEach, describe, expect, it, vi } from 'vitest';
import { dialogOpen, insideDialog, shortcutBlocked } from '../lib/keys';
import { REVIEW_KEYS, reviewKey, reviewPress } from './hotkeys';

const press = (over: Partial<Parameters<typeof shortcutBlocked>[0] & { key: string }> = {}) => ({
  key: '1',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: null,
  defaultPrevented: false,
  ...over,
});

describe('reviewKey', () => {
  it('maps the review keys', () => {
    expect(reviewKey('n')).toBe('next');
    expect(reviewKey('N')).toBe('next');
    expect(reviewKey('p')).toBe('prev');
    expect(reviewKey('P')).toBe('prev');
    expect(reviewKey('1')).toBe('pass');
    expect(reviewKey('2')).toBe('fail');
    expect(reviewKey('d')).toBe('defer');
    expect(reviewKey('?')).toBe('help');
  });

  it('ignores every other key', () => {
    expect(reviewKey('x')).toBeNull();
    expect(reviewKey('3')).toBeNull();
    expect(reviewKey('Escape')).toBeNull();
    expect(reviewKey(' ')).toBeNull();
  });

  it('lists each of the six keys once for the help', () => {
    expect(REVIEW_KEYS.map((k) => k.does).sort()).toEqual(['defer', 'fail', 'help', 'next', 'pass', 'prev']);
    for (const k of REVIEW_KEYS) expect(reviewKey(k.key)).toBe(k.does);
  });
});

describe('shortcutBlocked', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('steps aside once something else handled the press, so the review keys 1 and 2 never switch layers', () => {
    expect(shortcutBlocked(press({ defaultPrevented: true }))).toBe(true);
  });

  it('steps aside for modifiers and while typing', () => {
    class El {
      isContentEditable = false;
      constructor(public tagName: string) {}
    }
    vi.stubGlobal('HTMLElement', El);
    expect(shortcutBlocked(press())).toBe(false);
    expect(shortcutBlocked(press({ ctrlKey: true }))).toBe(true);
    expect(shortcutBlocked(press({ target: new El('TEXTAREA') as unknown as EventTarget }))).toBe(true);
    expect(shortcutBlocked(press({ target: new El('BUTTON') as unknown as EventTarget }))).toBe(false);
  });

  it('works outside a browser', () => {
    expect(shortcutBlocked(press())).toBe(false);
  });
});

/** A stand-in element: `closest` answers for the selector the dialog check uses. */
const el = (inDialog: boolean) => ({ closest: (sel: string) => (inDialog && sel.includes('aria-modal') ? {} : null) }) as unknown as EventTarget;

describe('insideDialog and dialogOpen', () => {
  it('finds a press inside an open dialog', () => {
    expect(insideDialog(el(true))).toBe(true);
    expect(insideDialog(el(false))).toBe(false);
    expect(insideDialog(null)).toBe(false);
    expect(insideDialog({} as EventTarget)).toBe(false);
  });

  it('finds an open dialog anywhere on the page', () => {
    expect(dialogOpen({ querySelector: (sel: string) => (sel.includes('dialog[open]') ? {} : null) })).toBe(true);
    expect(dialogOpen({ querySelector: () => null })).toBe(false);
    expect(dialogOpen(undefined)).toBe(false);
  });
});

describe('reviewPress', () => {
  const key = (k: string, over: Partial<Parameters<typeof reviewPress>[0]> = {}) => ({ ...press({ key: k }), repeat: false, ...over });

  it('reads a review key', () => {
    expect(reviewPress(key('2'))).toBe('fail');
    expect(reviewPress(key('n'))).toBe('next');
    expect(reviewPress(key('x'))).toBeNull();
  });

  it('ignores a held key, a handled press and presses meant for a dialog', () => {
    expect(reviewPress(key('2', { repeat: true }))).toBeNull();
    expect(reviewPress(key('2', { defaultPrevented: true }))).toBeNull();
    expect(reviewPress(key('1', { target: el(true) }))).toBeNull();
    expect(reviewPress(key('d'), true)).toBeNull();
  });
});
