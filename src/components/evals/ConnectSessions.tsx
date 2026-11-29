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

/** "1 file over 50 MB and 2 older sessions were skipped.", or nothing when nothing was. */
export function skippedText({ tooBig, overCap }: Skipped): string {
  const parts = [tooBig && `${plural(tooBig, 'file')} over ${MAX_BYTES / 2 ** 20} MB`, overCap && `${plural(overCap, 'older session')}`].filter(Boolean);
  if (!parts.length) return '';
  const was = tooBig + overCap === 1 ? 'was' : 'were';
  return `${parts.join(' and ')} ${was} skipped.${overCap ? ` Only the newest ${MAX_SESSIONS} are read.` : ''}`;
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
            if (e.target.files?.length) onFiles(e.target.files);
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
      <div aria-live="polite">
        {progress && <p className="evals-busy">{progress.total ? `Reading ${progress.done} of ${plural(progress.total, 'session')}…` : 'Finding sessions…'}</p>}
        {skip && <p className="evals-note">{skip}</p>}
      </div>
      {error && (
        <p className="evals-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
