import { parseGroups } from './load';
import type { SessionGroup } from './pick';

/** Runs `parseGroups` off the main thread. Gets `{ groups }`, posts progress and then the traces. */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<{ groups: SessionGroup[] }>) => void) | null;
  postMessage(msg: unknown): void;
};

scope.onmessage = async (e) => {
  try {
    const traces = await parseGroups(e.data.groups, (p) => scope.postMessage({ type: 'progress', ...p }));
    scope.postMessage({ type: 'done', traces });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
