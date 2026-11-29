import { CHECKS, type CheckResults } from '../../evals/checks';
import { projectName } from '../../evals/project';
import type { Review } from '../../evals/reviews';
import type { Trace } from '../../evals/types';

/** "Passed checks", or "Failed 1 check" / "Failed 2 checks". */
export function processBadge(r: CheckResults | undefined): string {
  const failed = r ? CHECKS.filter((c) => !r[c.id].pass).length : 0;
  return failed === 0 ? 'Passed checks' : `Failed ${failed} ${failed === 1 ? 'check' : 'checks'}`;
}

export function reviewBadge(r: Review | undefined): string {
  return r ? `Reviewed: ${r.verdict}` : 'Not reviewed';
}

/** One row per session: what it was, where, whether the process checks passed and whether anyone has reviewed it. */
export function TraceList({
  traces,
  results,
  reviews,
  onOpen,
}: {
  traces: Trace[];
  results: Map<string, CheckResults>;
  reviews: Record<string, Review>;
  onOpen(id: string): void;
}) {
  if (!traces.length) return <p className="evals-note">No sessions here.</p>;
  return (
    <ul className="evals-traces">
      {traces.map((t) => {
        const process = processBadge(results.get(t.id));
        return (
          <li key={t.id}>
            <button type="button" onClick={() => onOpen(t.id)}>
              <span className="evals-trace-title">{t.title}</span>
              <small>{projectName(t.project)}</small>
              <span className="evals-badges">
                <span className={`evals-badge${process === 'Passed checks' ? '' : ' is-bad'}`}>{process}</span>
                <span className="evals-badge">{reviewBadge(reviews[t.id])}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
