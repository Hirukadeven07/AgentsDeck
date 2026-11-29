/** Marks the heading a screen of the AI evals tab moves focus to when it opens. */
export const SCREEN_HEAD = 'data-screen-head';
/** Spread onto that heading: focusable from script only, not a tab stop. */
export const screenHead = { tabIndex: -1, [SCREEN_HEAD]: '' } as const;

/**
 * Brings a new screen into view (instantly, so reduced motion is respected) and moves focus to its heading,
 * so keyboard and screen reader users land on the new screen rather than on the page body. The focus does
 * not scroll: the scroll above already put things where they belong.
 */
export function enterScreen(scrollTo: HTMLElement | null, screen: HTMLElement | null): void {
  scrollTo?.scrollIntoView({ block: 'start' });
  screen?.querySelector<HTMLElement>(`[${SCREEN_HEAD}]`)?.focus({ preventScroll: true });
}
