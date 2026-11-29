import { insideDialog, shortcutBlocked } from '../lib/keys';

/** The single-key shortcuts for reviewing sessions. */

export type ReviewKey = 'next' | 'prev' | 'pass' | 'fail' | 'defer' | 'help';

/** In the order the help lists them; `key` is how the help shows it. */
export const REVIEW_KEYS: { key: string; does: ReviewKey; label: string }[] = [
  { key: 'N', does: 'next', label: 'Next session' },
  { key: 'P', does: 'prev', label: 'Previous session' },
  { key: '1', does: 'pass', label: 'Pass' },
  { key: '2', does: 'fail', label: 'Fail' },
  { key: 'D', does: 'defer', label: 'Defer' },
  { key: '?', does: 'help', label: 'Show these shortcuts' },
];

const BY_KEY = new Map(REVIEW_KEYS.map((k) => [k.key.toLowerCase(), k.does]));

/** What a key press does while reviewing, or null when it is not a review key. Letters work in either case. */
export function reviewKey(key: string): ReviewKey | null {
  return BY_KEY.get(key.toLowerCase()) ?? null;
}

type Press = Parameters<typeof shortcutBlocked>[0] & Pick<KeyboardEvent, 'key' | 'repeat'>;

/**
 * What a key press does on the review screen, or null to leave it alone: a held key repeating,
 * a press with a modifier, while typing, already handled, or meant for an open dialog (`dialog` is true when one is).
 */
export function reviewPress(e: Press, dialog = false): ReviewKey | null {
  if (e.repeat || dialog || insideDialog(e.target) || shortcutBlocked(e)) return null;
  return reviewKey(e.key);
}
