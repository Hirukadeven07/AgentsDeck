import type { ReactNode } from 'react';
import { CHECKS, type CheckResults } from '../../evals/checks';
import type { Trace } from '../../evals/types';
import { TraceSteps } from './TraceSteps';

/** Brings a step into view. A button, not a #step link: the address hash is the tab. Instant, so reduced motion is respected. */
const showStep = (i: number) => document.getElementById(`step-${i}`)?.scrollIntoView({ block: 'center' });

/** A session step by step, with the first failing step highlighted and the failed checks listed beside it. */
export function TraceView({ trace, results, children }: { trace: Trace; results: CheckResults; children?: ReactNode }) {
  const failed = CHECKS.filter((c) => !results[c.id].pass);

  return (
    <div className="evals-trace">
      <TraceSteps trace={trace} results={results} />
      <aside className="evals-side">
        <section className="evals-card">
          <h2>{failed.length ? 'Failed checks' : 'Passed checks'}</h2>
          {failed.length ? (
            <ul className="evals-failed">
              {failed.map((c) => {
                const { step, why } = results[c.id];
                return (
                  <li key={c.id}>
                    <b>{c.name}</b>
                    {step === undefined ? (
                      <small>{why}</small>
                    ) : (
                      <button type="button" className="evals-why" title={`Show step ${step + 1}`} onClick={() => showStep(step)}>
                        {why}
                      </button>
                    )}
                  </li>
                );
              })}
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
