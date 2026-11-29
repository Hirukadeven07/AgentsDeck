import { parseGroups } from './load';
import type { SessionGroup } from './pick';

/** Runs `parseGroups` off the main thread. Gets `{ groups }`, posts progress and then the traces with the unreadable count. */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<{ groups: SessionGroup[] }>) => void) | null;
  postMessage(msg: unknown): void;
};

scope.onmessage = async (e) => {
  try {
    const parsed = await parseGroups(e.data.groups, (p) => scope.postMessage({ type: 'progress', ...p }));
    scope.postMessage({ type: 'done', ...parsed });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
