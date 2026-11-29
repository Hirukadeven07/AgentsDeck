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
