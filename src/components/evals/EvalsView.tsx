import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CHECKS, type CheckId } from '../../evals/checks';
import { projectMatches, projectName, projectsOf } from '../../evals/project';
import { buildReport } from '../../evals/report';
import { quietStreak } from '../../evals/reviews';
import { queueOf, type EvalsApi } from '../../evals/useEvals';
import type { Trace } from '../../evals/types';
import { ConnectSessions } from './ConnectSessions';
import { Overview } from './Overview';
import { TraceList } from './TraceList';
import { TraceView } from './TraceView';

/** Which screen of the tab is showing. A trace remembers the screen it was opened from, so Back returns there. Kept in state only, never in the URL. */
type Screen = { kind: 'overview' } | { kind: 'list'; check: CheckId } | { kind: 'queue' } | { kind: 'trace'; id: string; from: Screen };

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** The AI evals tab. `project` is the connected project's name, which the project filter starts on when it has sessions. */
export function EvalsView({ api, project }: { api: EvalsApi; project?: string }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'overview' });
  const root = useRef<HTMLDivElement>(null);
  // a new screen opens at its top, not wherever the last one was scrolled to (instant, so reduced-motion is respected)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    root.current?.scrollIntoView({ block: 'start' });
  }, [screen]);
  // null until someone picks, so the default follows the sessions as they load
  const [picked, setPicked] = useState<string | null>(null);

  const projects = useMemo(() => projectsOf(api.traces), [api.traces]);
  const fallback = (project && api.traces.find((t) => projectMatches(t.project, project))) || null;
  const filter = picked !== null && (picked === '' || projects.includes(picked)) ? picked : fallback ? projectName(fallback.project) : '';
  const shown = useMemo(() => (filter ? api.traces.filter((t) => projectName(t.project) === filter) : api.traces), [api.traces, filter]);
  const report = useMemo(() => buildReport(shown, api.results, api.evals), [shown, api.results, api.evals]);

  // one review queue across all projects, always picked, so the counts below are real; a filter shows its share of it
  const queued = queueOf(api.evals.queue, api.traces);
  const { newQueue } = api;
  const noQueue = api.traces.length > 0 && queued.length === 0;
  useEffect(() => {
    if (noQueue) newQueue();
  }, [noQueue, newQueue]);
  const queue = queueOf(queued, shown);
  const queueDone = queue.filter((id) => api.evals.reviews[id] && api.evals.reviews[id].verdict !== 'defer').length;

  // the stored and demo sessions are still loading
  if (api.demo && !api.traces.length && !api.error) return <p className="evals-wait">Opening AI evals…</p>;

  const toOverview = () => setScreen({ kind: 'overview' });
  const back = (
    <button type="button" className="evals-quiet" onClick={toOverview}>
      Back to overview
    </button>
  );
  const open = (from: Screen) => (id: string) => setScreen({ kind: 'trace', id, from });

  return (
    <div className="evals" ref={root}>
      <div className="evals-top">
        <p className="evals-count" aria-live="polite">
          {plural(api.traces.length, 'session')} from {plural(projects.length, 'project')}
        </p>
        <label className="evals-filter">
          <span>Project</span>
          <select value={filter} onChange={(e) => setPicked(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ConnectSessions demo={api.demo} progress={api.progress} skipped={api.skipped} error={api.error} onFiles={api.connect} onForget={api.forget} />

      {!api.remembered && (
        <p className="evals-warn" role="status">
          This browser won't remember these sessions or reviews after a reload: its storage is blocked or full.
        </p>
      )}

      {screen.kind === 'overview' ? (
        <Overview
          report={report}
          demo={api.demo}
          queueDone={queueDone}
          queueSize={queue.length}
          quiet={quietStreak(api.evals)}
          onCheck={(check) => setScreen({ kind: 'list', check })}
          onReview={() => setScreen({ kind: 'queue' })}
        />
      ) : screen.kind === 'list' ? (
        <Sessions
          title={`Failed: ${CHECKS.find((c) => c.id === screen.check)?.name}`}
          traces={shown.filter((t) => api.results.get(t.id)?.[screen.check].pass === false)}
          api={api}
          onOpen={open(screen)}
          back={back}
        />
      ) : screen.kind === 'queue' ? (
        <Sessions title="Review queue" traces={queue.flatMap((id) => shown.filter((t) => t.id === id))} api={api} onOpen={open(screen)} back={back} />
      ) : (
        <TraceScreen api={api} id={screen.id} backLabel={screen.from.kind === 'queue' ? 'Back to review queue' : 'Back to list'} onBack={() => setScreen(screen.from)} />
      )}
    </div>
  );
}

/** A titled list of sessions with a way back. */
function Sessions({ title, traces, api, onOpen, back }: { title: string; traces: Trace[]; api: EvalsApi; onOpen(id: string): void; back: ReactNode }) {
  return (
    <section className="evals-card">
      <div className="evals-list-head">
        <h2>{title}</h2>
        {back}
      </div>
      <TraceList traces={traces} results={api.results} reviews={api.evals.reviews} onOpen={onOpen} />
    </section>
  );
}

/** One session opened from a list; Back goes to that list. */
function TraceScreen({ api, id, backLabel, onBack }: { api: EvalsApi; id: string; backLabel: string; onBack(): void }) {
  const t = api.traces.find((x) => x.id === id);
  const results = api.results.get(id);
  return (
    <section className="evals-card">
      <div className="evals-list-head">
        <h2>{t?.title ?? 'Session not found'}</h2>
        <button type="button" className="evals-quiet" onClick={onBack}>
          {backLabel}
        </button>
      </div>
      {t && results ? <TraceView trace={t} results={results} /> : <p className="evals-note">This session is no longer here.</p>}
    </section>
  );
}
