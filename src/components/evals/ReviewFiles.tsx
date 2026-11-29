import { useRef, useState } from 'react';
import { exportEvals, importEvals, type EvalsState } from '../../evals/reviews';

export const NOT_AN_EXPORT = "That file isn't an AgentsDeck reviews export";
const FILE_NAME = 'agentsdeck-reviews.json';

/** The reviews in an export file, or the message to show when it is not one. */
export function readReviews(text: string): EvalsState | string {
  return importEvals(text) ?? NOT_AN_EXPORT;
}

/** Saves the reviews as a file on this computer. Nothing is uploaded: the file is made in the page. */
function download(s: EvalsState) {
  const url = URL.createObjectURL(new Blob([exportEvals(s)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = FILE_NAME;
  document.body.append(a);
  a.click();
  a.remove();
  // after the click has started the download
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** What to ask before an import replaces what is here, or null when there are no reviews or failure types to lose. */
export function replaceQuestion(here: EvalsState, incoming: EvalsState): string | null {
  const reviews = Object.keys(here.reviews).length;
  const types = here.types.length;
  if (!reviews && !types) return null;
  const mine = `${plural(reviews, 'review')}${types ? ` and ${plural(types, 'failure type')}` : ''}`;
  return `Replace your ${mine} with the ${plural(Object.keys(incoming.reviews).length, 'review')} in this file?`;
}

/** Export reviews to a file and import them back, to back them up or move them to another browser. */
export function ReviewFiles({ evals, onImport }: { evals: EvalsState; onImport(s: EvalsState): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const have = Object.keys(evals.reviews).length;

  const pick = async (file: File) => {
    const read = readReviews(await file.text().catch(() => ''));
    if (typeof read === 'string') return setMessage({ error: true, text: read });
    // an import replaces what is here, so ask before it overwrites reviews or failure types
    const ask = replaceQuestion(evals, read);
    if (ask && !confirm(ask)) return;
    onImport(read);
    setMessage({ error: false, text: `Imported ${plural(Object.keys(read.reviews).length, 'review')}.` });
  };

  return (
    <div className="evals-files">
      <div className="evals-connect-row">
        <button type="button" className="evals-quiet" disabled={!have} onClick={() => download(evals)}>
          Export reviews
        </button>
        <button type="button" className="evals-quiet" onClick={() => input.current?.click()}>
          Import reviews
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void pick(file);
            // cleared so picking the same file again still counts as a change
            e.target.value = '';
          }}
        />
      </div>
      <div aria-live="polite">
        {message && (
          <p className={message.error ? 'evals-error' : 'evals-note'} role={message.error ? 'alert' : undefined}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  );
}
