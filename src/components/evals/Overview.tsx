import type { CheckId } from '../../evals/checks';
import type { Report } from '../../evals/report';
import type { EvalsState } from '../../evals/reviews';
import { HotspotTable } from './HotspotTable';
import { ReviewFiles } from './ReviewFiles';
import { screenHead } from './screen';

/** Quiet streak at which the saturation hint shows. */
const SATURATED = 10;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

interface Props {
  report: Report;
  demo: boolean;
  queueDone: number;
  queueSize: number;
  /** How many of the latest failed reviews found no new failure type. */
  quiet: number;
  /** The reviews, for Export reviews. */
  evals: EvalsState;
  onCheck(id: CheckId): void;
  onReview(): void;
  /** Picks a new review queue; the action shows only when this is given. */
  onNewQueue?(): void;
  onImport(s: EvalsState): void;
}

/** The evals overview: the two figures, process checks, pass rates by agent, failure types, the hotspot table and the review queue. */
export function Overview({ report, demo, queueDone, queueSize, quiet, evals, onCheck, onReview, onNewQueue, onImport }: Props) {
  const passing = Math.round(report.passAll * report.traces);
  const failRate = report.reviewed ? report.reviewFailed / report.reviewed : null;
  return (
    <div className="evals-overview">
      {demo && (
        <p className="evals-demo">
          <b>Demo data</b> Made-up sessions, so you can see how this works. Connect your own to replace them.
        </p>
      )}

      <div className="evals-figures">
        <section className="evals-figure" aria-label="Process">
          <b>{report.traces ? pct(report.passAll) : '–'}</b>
          <span>passed every process check</span>
          <small>{report.traces ? `${passing} of ${plural(report.traces, 'session')}` : 'No sessions'}</small>
        </section>
        <section className="evals-figure" aria-label="Outcome">
          <b>{failRate === null ? '–' : pct(failRate)}</b>
          <span>of reviewed sessions failed</span>
          <small>{report.reviewed ? `${report.reviewFailed} of ${plural(report.reviewed, 'reviewed session')} failed` : 'No reviews yet'}</small>
        </section>
      </div>

      <div className="evals-cols">
        <div className="evals-col">
          <section className="evals-card">
            <h2 className="p-h" {...screenHead}>
              Process checks
            </h2>
            <ul className="evals-checks">
              {report.perCheck.map((c) => (
                <li key={c.id}>
                  <button type="button" disabled={!c.failed} onClick={() => onCheck(c.id)}>
                    <span className="evals-check-name">{c.name}</span>
                    <span className="evals-check-n">
                      {c.failed} · {pct(c.rate)}
                    </span>
                    <i className="evals-bar" aria-hidden="true">
                      <i style={{ width: pct(c.rate) }} />
                    </i>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {report.byAgent.length > 0 && (
            <section className="evals-card">
              <h2 className="p-h">By agent</h2>
              <ul className="evals-checks evals-agents">
                {report.byAgent.map((a) => (
                  <li key={a.type}>
                    <span className="evals-check-name">{a.type}</span>
                    <span className="evals-check-n">
                      {pct(a.passRate)} of {a.uses} passed
                    </span>
                    <i className="evals-bar" aria-hidden="true">
                      <i style={{ width: pct(a.passRate) }} />
                    </i>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="evals-card">
            <h2 className="p-h">Failure types</h2>
            {report.failureTypes.length ? (
              <ul className="evals-types">
                {report.failureTypes.map((t) => (
                  <li key={t.id}>
                    <span>{t.name}</span>
                    <b>{t.count}</b>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="evals-note">None yet. When you fail a session in review, name what went wrong and it groups here.</p>
            )}
            {quiet >= SATURATED && (
              <p className="evals-hint">
                Your last {quiet} failed reviews found no new failure type. You may have found most of them.
              </p>
            )}
          </section>

          <section className="evals-card evals-queue">
            <h2 className="p-h">Review queue</h2>
            <p>
              {queueDone} of {plural(queueSize, 'session')} reviewed
            </p>
            <div className="evals-connect-row">
              <button type="button" className="evals-go" onClick={onReview} disabled={!queueSize}>
                Start reviewing
              </button>
              {onNewQueue && (
                <button type="button" className="evals-quiet" onClick={onNewQueue}>
                  New review queue
                </button>
              )}
            </div>
            <ReviewFiles evals={evals} onImport={onImport} />
          </section>
        </div>

        <section className="evals-card evals-col">
          <HotspotTable hotspot={report.hotspot} />
        </section>
      </div>
    </div>
  );
}
