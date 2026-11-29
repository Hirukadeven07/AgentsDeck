import { afterEach, describe, expect, it, vi } from 'vitest';
import { shortcutBlocked } from '../lib/keys';
import { REVIEW_KEYS, reviewKey } from './hotkeys';

const press = (over: Partial<Parameters<typeof shortcutBlocked>[0]> = {}) => ({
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
