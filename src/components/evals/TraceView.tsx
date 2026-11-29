import { Fragment, useState, type ReactNode } from 'react';
import { CHECKS, type CheckResults } from '../../evals/checks';
import { toolLabel } from '../../evals/project';
import { firstFailure } from '../../evals/report';
import type { Step, Trace } from '../../evals/types';

/** Tool steps in a row beyond this many fold behind one "Show N tool steps" line. */
const FOLD_AT = 8;
const isTool = (s: Step) => s.kind === 'tool_call' || s.kind === 'tool_result';
const summary = (text: string) => (text.length > 120 ? `${text.slice(0, 120).replace(/\s+/g, ' ')}…` : text.replace(/\s+/g, ' '));

/** A folded run: its rows mount only once it is opened, so thousands of tool steps cost nothing until asked for. */
function Fold({ steps, children }: { steps: Step[]; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="evals-fold">
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Show {steps.length} tool steps</summary>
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
      <small className="evals-who">{step.i + 1} · {step.kind === 'user' ? 'You' : 'Agent'}</small>
      <p>{step.text}</p>
    </li>
  );
}

/** A session step by step, with the first failing step highlighted and the failed checks listed beside it. */
export function TraceView({ trace, results, children }: { trace: Trace; results: CheckResults; children?: ReactNode }) {
  const first = firstFailure(trace, results);
  const failed = CHECKS.filter((c) => !results[c.id].pass);
  const typeOf = (id: string) => trace.agents.find((a) => a.id === id)?.type;

  // split into runs, so a long run of tool steps can fold unless it holds the failing step
  const groups: Step[][] = [];
  for (const s of trace.steps) {
    const last = groups.at(-1);
    if (last && isTool(last[0]) === isTool(s)) last.push(s);
    else groups.push([s]);
  }
  const rows = (steps: Step[]) => steps.map((s) => <StepRow key={s.i} step={s} type={typeOf(s.agent)} first={s.i === first} />);

  return (
    <div className="evals-trace">
      <ol className="evals-steps">
        {groups.map((g) =>
          isTool(g[0]) && g.length > FOLD_AT && !g.some((s) => s.i === first) ? (
            <Fold key={g[0].i} steps={g}>
              {() => rows(g)}
            </Fold>
          ) : (
            <Fragment key={g[0].i}>{rows(g)}</Fragment>
          ),
        )}
      </ol>
      <aside className="evals-side">
        <section className="evals-card">
          <h2>{failed.length ? 'Failed checks' : 'Passed checks'}</h2>
          {failed.length ? (
            <ul className="evals-failed">
              {failed.map((c) => (
                <li key={c.id}>
                  <b>{c.name}</b>
                  <small>{results[c.id].why}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="evals-note">Every process check passed.</p>
          )}
        </section>
        {children}
      </aside>
    </div>
  );
}
