import { useEffect, useRef, useState, type KeyboardEvent as ReactKey } from 'react';
import { REVIEW_KEYS, reviewPress, type ReviewKey } from '../../evals/hotkeys';
import { verdictReview, type FailureType, type Review, type Verdict } from '../../evals/reviews';
import { dialogOpen } from '../../lib/keys';

const VERDICTS: [Verdict, string, string][] = [
  ['pass', 'Pass', '1'],
  ['fail', 'Fail', '2'],
  ['defer', 'Defer', 'D'],
];

export const NEEDS_VERDICT = 'Choose Pass, Fail or Defer to save this note.';

/** The hint for a note or tags written before any verdict, which only a verdict saves; null when nothing is waiting. */
export function unsavedHint(review: Review | undefined, note: string, tags: string[]): string | null {
  return !review && (note.trim() || tags.length) ? NEEDS_VERDICT : null;
}

interface Props {
  review?: Review;
  types: FailureType[];
  /** This session's place in its list, from 0. */
  position: number;
  total: number;
  /** How many in the list have a pass or fail. */
  done: number;
  onSave(r: Review): void;
  /** Adds a failure type by name and returns its id, or '' for a blank name. */
  onAddType(name: string): string;
  onMove(d: 1 | -1): void;
}

/**
 * Review one session: Pass, Fail or Defer, a note on what went wrong first, and failure-type tags.
 * A verdict saves straight away; the note saves on Enter or when the box loses focus (with the verdict,
 * if there is none yet); a tag saves when toggled. Mount it once per session (key it by id): it keeps a draft.
 */
export function ReviewPanel({ review, types, position, total, done, onSave, onAddType, onMove }: Props) {
  const [note, setNote] = useState(review?.note ?? '');
  const [tags, setTags] = useState<string[]>(review?.types ?? []);
  const [help, setHelp] = useState(false);
  const [name, setName] = useState('');

  const canPrev = position > 0;
  const canNext = position < total - 1;
  const move = (d: 1 | -1) => (d === 1 ? canNext : canPrev) && onMove(d);

  // a new verdict stamps the time; the same one again, or a note or tag change, keeps it, so reviews stay in the order they were judged
  const decide = (verdict: Verdict) => onSave(verdictReview(review, verdict, note, tags, Date.now()));
  const keep = (patch: Partial<Review>) => review && onSave({ ...review, note, types: tags, ...patch });
  const saveNote = () => review && review.note !== note && keep({ note });
  const toggle = (id: string) => {
    const next = tags.includes(id) ? tags.filter((t) => t !== id) : [...tags, id];
    setTags(next);
    keep({ types: next });
  };
  const add = () => {
    const id = onAddType(name);
    if (!id) return;
    setName('');
    if (!tags.includes(id)) toggle(id);
  };

  // listens before the page does (capture), and marks the press handled so App does not also read 1 or 2 as a layer
  const act = useRef<(k: ReviewKey) => void>(() => {});
  act.current = (k) => (k === 'next' ? move(1) : k === 'prev' ? move(-1) : k === 'help' ? setHelp((h) => !h) : decide(k));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // not while the Connect dialog (or any other) is open over the tab: the review behind it is hidden
      const k = reviewPress(e, dialogOpen());
      if (!k) return;
      e.preventDefault();
      act.current(k);
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, []);

  // Enter saves the note and hands the keys back to the shortcuts; Shift+Enter is a new line
  const onNoteKey = (e: ReactKey<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
      if (e.key === 'Enter') e.preventDefault();
      e.currentTarget.blur();
    }
  };
  const label = VERDICTS.find(([v]) => v === review?.verdict)?.[1];
  const hint = unsavedHint(review, note, tags);

  return (
    <section className="evals-card evals-review" aria-label="Review">
      <div className="evals-review-head">
        <h2 className="p-h">Review</h2>
        <span className="evals-review-n">
          {done} of {total} reviewed
        </span>
      </div>
      <div className="evals-move">
        <button type="button" className="evals-quiet" disabled={!canPrev} onClick={() => move(-1)}>
          Previous
        </button>
        <span>
          Session {position + 1} of {total}
        </span>
        <button type="button" className="evals-quiet" disabled={!canNext} onClick={() => move(1)}>
          Next
        </button>
      </div>

      <div className="evals-verdicts" role="group" aria-label="Verdict">
        {VERDICTS.map(([v, text, key]) => (
          <button key={v} type="button" className={`evals-verdict is-${v}`} aria-pressed={review?.verdict === v} onClick={() => decide(v)}>
            {text} <kbd aria-hidden="true">{key}</kbd>
          </button>
        ))}
      </div>
      <p className="evals-sr" aria-live="polite">
        {label ? `Marked ${label}` : ''}
      </p>

      <label className="evals-field">
        <span>What went wrong first?</span>
        <textarea rows={3} value={note} placeholder="One line on the first thing that went wrong" onChange={(e) => setNote(e.target.value)} onBlur={saveNote} onKeyDown={onNoteKey} />
      </label>

      <fieldset className="evals-tags">
        <legend>Failure types</legend>
        {types.map((t) => (
          <button key={t.id} type="button" className="evals-chip" aria-pressed={tags.includes(t.id)} title={t.description} onClick={() => toggle(t.id)}>
            {t.name}
          </button>
        ))}
        <input
          type="text"
          value={name}
          aria-label="New failure type"
          placeholder="New failure type, then Enter"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
      </fieldset>
      {hint && (
        <p className="evals-hint" role="status">
          {hint}
        </p>
      )}

      <details className="evals-keys" open={help} onToggle={(e) => setHelp(e.currentTarget.open)}>
        <summary>Keyboard shortcuts</summary>
        <dl>
          {REVIEW_KEYS.map((k) => (
            <div key={k.does}>
              <dt>
                <kbd>{k.key}</kbd>
              </dt>
              <dd>{k.label}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}
