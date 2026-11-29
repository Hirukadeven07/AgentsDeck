import type { KeyValueStore } from '../connect/remember';

/** localStorage, or nothing when the browser blocks it (some private modes and embedded pages). */
export function browserStore(): KeyValueStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
