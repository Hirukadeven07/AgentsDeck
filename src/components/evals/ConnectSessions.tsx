import { useRef } from 'react';
import type { Progress } from '../../evals/sources/load';
import { MAX_BYTES, MAX_SESSIONS, type Skipped } from '../../evals/sources/pick';

interface Props {
  demo: boolean;
  progress: Progress | null;
  skipped: Skipped | null;
  error: string | null;
  onFiles(files: FileList): void;
  onForget(): void;
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/**
 * "1 file over 50 MB and 2 older sessions were skipped.", then a line on sessions that could not be read,
 * or nothing when nothing was skipped.
 */
export function skippedText({ tooBig, overCap, unreadable }: Skipped): string {
  const parts = [tooBig && `${plural(tooBig, 'file')} over ${MAX_BYTES / 2 ** 20} MB`, overCap && `${plural(overCap, 'older session')}`].filter(Boolean);
  const was = tooBig + overCap === 1 ? 'was' : 'were';
  const left = parts.length ? `${parts.join(' and ')} ${was} skipped.${overCap ? ` Only the newest ${MAX_SESSIONS} are read.` : ''}` : '';
  const one = unreadable === 1;
  const unread = unreadable
    ? `${plural(unreadable, 'session')} couldn't be read (${one ? 'it' : 'they'} may still be in use). Pick the folder again to try ${one ? 'it' : 'them'}.`
    : '';
  return [left, unread].filter(Boolean).join(' ');
}

/** Connect sessions: a folder picker for Claude Code's session logs, with where to find them. */
export function ConnectSessions({ demo, progress, skipped, error, onFiles, onForget }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const skip = skipped && skippedText(skipped);
  return (
    <section className="evals-connect" aria-label="Connect sessions">
      <div className="evals-connect-row">
        <button type="button" className="evals-go" disabled={!!progress} onClick={() => input.current?.click()}>
          {demo ? 'Connect sessions' : 'Add sessions'}
        </button>
        {!demo && (
          <button type="button" className="evals-quiet" disabled={!!progress} onClick={onForget}>
            Forget sessions
          </button>
        )}
        <input
          ref={(el) => {
            input.current = el;
            // not in React's types: pick a whole folder rather than files
            el?.setAttribute('webkitdirectory', '');
          }}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            // onFiles must copy the list straight away: clearing the value below empties this same FileList
            if (e.target.files?.length) onFiles(e.target.files);
            // cleared so picking the same folder again still counts as a change
            e.target.value = '';
          }}
        />
      </div>
      <p className="evals-note">
        Pick the <code>projects</code> folder inside <code>.claude</code>: <code>C:\Users\&lt;you&gt;\.claude\projects</code> on Windows,{' '}
        <code>~/.claude/projects</code> on macOS and Linux. On macOS, press <kbd>Cmd+Shift+.</kbd> in the picker to show hidden folders. Sessions are read here and
        never uploaded.
      </p>
      <p className="evals-note evals-phone">Session logs are on your computer, so connect them from there.</p>
      {progress && <p className="evals-busy">{progress.total ? `Reading ${progress.done} of ${plural(progress.total, 'session')}…` : 'Finding sessions…'}</p>}
      {/* screen readers hear progress in steps of a tenth, not once per file */}
      <p className="evals-sr" aria-live="polite">
        {progress && (progress.total ? `Reading sessions, ${Math.floor((progress.done / progress.total) * 10) * 10}% done` : 'Finding sessions')}
      </p>
      <div aria-live="polite">{skip && <p className="evals-note">{skip}</p>}</div>
      {error && (
        <p className="evals-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
