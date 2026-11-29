import { Fragment, memo, useState, type ReactNode } from 'react';
import type { CheckResults } from '../../evals/checks';
import { toolLabel } from '../../evals/project';
import { firstFailure } from '../../evals/report';
import type { Step, Trace } from '../../evals/types';

/** Tool steps in a row beyond this many fold behind one "Show N tool steps" line. */
const FOLD_AT = 8;
/** A session with more steps than this shows only its start, its end and the steps around each failure. */
const LONG = 200;
/** Steps shown at the start and at the end of a long session, and around each failing step. */
const EDGE = 20;
const AROUND = 10;
/** Most steps behind one "Show N more steps" line, so opening one never mounts thousands of rows. */
const CHUNK = 250;

const isTool = (s: Step) => s.kind === 'tool_call' || s.kind === 'tool_result';
const summary = (text: string) => (text.length > 120 ? `${text.slice(0, 120).replace(/\s+/g, ' ')}…` : text.replace(/\s+/g, ' '));

/** A stretch of steps: shown, or folded behind one line. */
type Part = { fold: false; steps: Step[] } | { fold: true; steps: Step[]; label: string };

/**
 * How a session's steps lay out. A short one folds long stretches of tool steps; a long one shows its first
 * and last steps and the steps around each failure, with the rest behind "Show N more steps" lines.
 * A step in `keep` (each failed check's step) is never folded away.
 */
export function layout(steps: Step[], keep: Set<number>): Part[] {
  if (steps.length <= LONG) {
    const parts: Part[] = [];
    for (const s of steps) {
      const last = parts.at(-1);
      if (last && isTool(last.steps[0]) === isTool(s)) last.steps.push(s);
      else parts.push({ fold: false, steps: [s] });
    }
    return parts.map((p) =>
      isTool(p.steps[0]) && p.steps.length > FOLD_AT && !p.steps.some((s) => keep.has(s.i)) ? { ...p, fold: true, label: `Show ${p.steps.length} tool steps` } : p,
    );
  }

  const n = steps.length;
  const shown = new Uint8Array(n);
  const mark = (from: number, to: number) => shown.fill(1, Math.max(0, from), Math.min(n, to));
  mark(0, EDGE);
  mark(n - EDGE, n);
  for (const k of keep) mark(k - AROUND, k + AROUND + 1);

  const parts: Part[] = [];
  for (let at = 0; at < n; ) {
    let end = at;
    while (end < n && shown[end] === shown[at] && (shown[at] || end - at < CHUNK)) end++;
    const part = steps.slice(at, end);
    parts.push(shown[at] ? { fold: false, steps: part } : { fold: true, steps: part, label: `Show ${part.length} more steps (${at + 1} to ${end})` });
    at = end;
  }
  return parts;
}

/** A folded stretch: its rows mount only once it is opened, so thousands of steps cost nothing until asked for. */
function Fold({ label, children }: { label: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="evals-fold">
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{label}</summary>
        {open && <ol className="evals-steps">{children()}</ol>}
      </details>
    </li>
  );
}

function StepRow({ step, type, first }: { step: Step; type?: string; first: boolean }) {
  const cls = ['evals-step', `is-${step.kind.replace('_', '-')}`];
  if (step.agent !== 'main') cls.push('is-sub');
  if (step.isError) cls.push('is-error');
  if (first) cls.push('is-first-failure');
  const label = step.agent !== 'main' ? <small className="evals-agent">{type ?? 'sub-agent'}</small> : null;

  if (isTool(step)) {
    const name = toolLabel(step.tool ?? 'tool');
    return (
      <li className={cls.join(' ')} id={`step-${step.i}`}>
        {label}
        <details>
          <summary>
            <small className="evals-who">{step.i + 1}</small> <b>{name}</b> <span>{step.kind === 'tool_call' ? summary(step.text) : step.isError ? 'Error result' : 'Result'}</span>
          </summary>
          <pre>{step.text}</pre>
        </details>
      </li>
    );
  }
  return (
    <li className={cls.join(' ')} id={`step-${step.i}`}>
      {label}
      <small className="evals-who">
        {step.i + 1} · {step.kind === 'user' ? 'You' : 'Agent'}
      </small>
      <p>{step.text}</p>
    </li>
  );
}

/**
 * The step list. Memoised on the session and its results, so a verdict, tag or note change in the
 * review beside it never re-renders thousands of rows.
 */
export const TraceSteps = memo(function TraceSteps({ trace, results }: { trace: Trace; results: CheckResults }) {
  const first = firstFailure(trace, results);
  const keep = new Set(Object.values(results).flatMap((r) => (!r.pass && r.step !== undefined ? [r.step] : [])));
  const typeOf = (id: string) => trace.agents.find((a) => a.id === id)?.type;
  const rows = (steps: Step[]) => steps.map((s) => <StepRow key={s.i} step={s} type={typeOf(s.agent)} first={s.i === first} />);

  return (
    <ol className="evals-steps">
      {layout(trace.steps, keep).map((p) =>
        p.fold ? (
          <Fold key={p.steps[0].i} label={p.label}>
            {() => rows(p.steps)}
          </Fold>
        ) : (
          <Fragment key={p.steps[0].i}>{rows(p.steps)}</Fragment>
        ),
      )}
    </ol>
  );
});
