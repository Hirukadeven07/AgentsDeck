/** True when a key press belongs to a text field, so shortcuts stay out of the way. False outside a browser. */
export const isTyping = (t: EventTarget | null) =>
  typeof HTMLElement !== 'undefined' && t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

type Press = Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'target' | 'defaultPrevented'>;

/**
 * True when a single-key shortcut should leave this press alone: it carries a modifier, it is typing,
 * or a shortcut nearer the focus (such as the review keys, which listen first) already handled it.
 */
export const shortcutBlocked = (e: Press) => e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target);
