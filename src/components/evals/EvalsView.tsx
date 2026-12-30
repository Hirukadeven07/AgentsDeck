import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CHECKS, type CheckId } from '../../evals/checks';
import { projectMatches, projectName, projectsOf } from '../../evals/project';
import { buildReport } from '../../evals/report';
import { quietStreak } from '../../evals/reviews';
import { firstToReview, isReviewed, newQueueQuestion, offerNewQueue, queueOf, type EvalsApi } from '../../evals/useEvals';
import type { Trace } from '../../evals/types';
import { ConnectSessions } from './ConnectSessions';
import { Overview } from './Overview';
import { ReviewPanel } from './ReviewPanel';
import { enterScreen, screenHead } from './screen';
import { TraceList } from './TraceList';
import { TraceView } from './TraceView';

/** Which screen of the tab is showing. A trace remembers the screen it was opened from, so Back returns there. Kept in state only, never in the URL. */
type Screen = { kind: 'overview' } | { kind: 'list'; check: CheckId } | { kind: 'queue' } | { kind: 'trace'; id: string; from: Screen };

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const isDone = (api: EvalsApi, id: string) => isReviewed(api.evals.reviews, id);

/**
 * The AI evals tab. `project` is the connected project's name, which the project filter starts on when it has sessions.
 * `open` is a session asked for from elsewhere, such as an agent's window; a new `n` opens it again.
 * `onOpened` says it is showing, so the next visit to the tab starts on the overview instead of there.
 */
export function EvalsView({
  api,
  project,
  open: asked,
  onOpened,
  onPlay,
}: {
  api: EvalsApi;
  project?: string;
  open?: { id: string; n: number } | null;
  onOpened?: () => void;
  onPlay?: (t: Trace) => void;
}) {
  const [screen, setScreen] = useState<Screen>(asked ? { kind: 'trace', id: asked.id, from: { kind: 'overview' } } : { kind: 'overview' });
  useEffect(() => {
    if (!asked) return;
    setScreen({ kind: 'trace', id: asked.id, from: { kind: 'overview' } });
    onOpened?.();
  }, [asked, onOpened]);
  // the stored sessions load the first time the tab shows, not when the page opens
  const { start } = api;
  useEffect(() => {
    start();
  }, [start]);
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // a new screen opens at its own top, not wherever the last one was scrolled to, with focus on its heading.
  // Not the tab's top: on a phone that is the Connect box, with the session far below. The overview is the tab's home, so it goes to the top.
  // Not on first mount: opening the tab leaves focus on the tab button.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    enterScreen((screen.kind === 'overview' ? root : body).current, body.current);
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
  const queueDone = queue.filter((id) => isDone(api, id)).length;
  const failing = (check: CheckId) => shown.filter((t) => api.results.get(t.id)?.[check].pass === false);

  // the stored and demo sessions are still loading
  if (api.demo && !api.traces.length && !api.error) return <p className="evals-wait">Opening AI evals…</p>;

  const toOverview = () => setScreen({ kind: 'overview' });
  const back = (
    <button type="button" className="evals-quiet" onClick={toOverview}>
      Back to overview
    </button>
  );
  const open = (from: Screen) => (id: string) => setScreen({ kind: 'trace', id, from });
  // Start reviewing opens the next session to review; a missing queue is picked first (the list shows until it is)
  const startReview = () => {
    const id = firstToReview(queue, api.evals.reviews);
    if (id) return open({ kind: 'queue' })(id);
    newQueue();
    setScreen({ kind: 'queue' });
  };
  // a fresh queue keeps every review; asking first only matters when this one is part-way through
  const refreshQueue = () => {
    const ask = newQueueQuestion(queued, api.evals.reviews);
    if (ask && !confirm(ask)) return;
    newQueue();
  };
  // the sessions a trace screen steps through with Next and Previous: the list it was opened from
  const idsOf = (from: Screen) => (from.kind === 'queue' ? queue : from.kind === 'list' ? failing(from.check).map((t) => t.id) : []);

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

      <div className="evals-screen" ref={body}>
        {screen.kind === 'overview' ? (
          <Overview
            report={report}
            demo={api.demo}
            queueDone={queueDone}
            queueSize={queue.length}
            quiet={quietStreak(api.evals)}
            evals={api.evals}
            onCheck={(check) => setScreen({ kind: 'list', check })}
            onReview={startReview}
            onNewQueue={offerNewQueue(queued, api.traces, api.evals.reviews) ? refreshQueue : undefined}
            onImport={api.importReviews}
          />
        ) : screen.kind === 'list' ? (
          <Sessions
            title={`Failed: ${CHECKS.find((c) => c.id === screen.check)?.name}`}
            traces={failing(screen.check)}
            api={api}
            onOpen={open(screen)}
            back={back}
          />
        ) : screen.kind === 'queue' ? (
          <Sessions title="Review queue" traces={queue.flatMap((id) => shown.filter((t) => t.id === id))} api={api} onOpen={open(screen)} back={back} />
        ) : (
          <TraceScreen
            api={api}
            id={screen.id}
            ids={idsOf(screen.from)}
            backLabel={screen.from.kind === 'queue' ? 'Back to review queue' : screen.from.kind === 'overview' ? 'Back to overview' : 'Back to list'}
            onBack={() => setScreen(screen.from)}
            onOpen={open(screen.from)}
            onPlay={onPlay}
          />
        )}
      </div>
    </div>
  );
}

/** A titled list of sessions with a way back. */
function Sessions({ title, traces, api, onOpen, back }: { title: string; traces: Trace[]; api: EvalsApi; onOpen(id: string): void; back: ReactNode }) {
  return (
    <section className="evals-card">
      <div className="evals-list-head">
        <h2 {...screenHead}>{title}</h2>
        {back}
      </div>
      <TraceList traces={traces} results={api.results} reviews={api.evals.reviews} onOpen={onOpen} />
    </section>
  );
}

interface TraceScreenProps {
  api: EvalsApi;
  id: string;
  /** The list it was opened from, which Next and Previous step through. */
  ids: string[];
  backLabel: string;
  onBack(): void;
  onOpen(id: string): void;
  /** Replays the session on the agent floor. */
  onPlay?(t: Trace): void;
}

/** One session opened from a list, with its review; Back goes to that list. */
export function TraceScreen({ api, id, ids, backLabel, onBack, onOpen, onPlay }: TraceScreenProps) {
  const t = api.traces.find((x) => x.id === id);
  const results = api.results.get(id);
  // a session no longer in its list is reviewed on its own
  const list = ids.includes(id) ? ids : [id];
  const at = list.indexOf(id);
  return (
    <section className="evals-card">
      <div className="evals-list-head">
        <h2 {...screenHead}>{t?.title ?? 'Session not found'}</h2>
        <div className="evals-connect-row">
          {t && onPlay && (
            <button type="button" className="evals-go" onClick={() => onPlay(t)}>
              Play on the floor
            </button>
          )}
          <button type="button" className="evals-quiet" onClick={onBack}>
            {backLabel}
          </button>
        </div>
      </div>
      {t && results ? (
        // keyed by session, so folds and tool details opened in one session start closed in the next
        <TraceView key={id} trace={t} results={results}>
          <ReviewPanel
            key={id}
            review={api.evals.reviews[id]}
            types={api.evals.types}
            position={at}
            total={list.length}
            done={list.filter((x) => isDone(api, x)).length}
            onSave={(r) => api.review(id, r)}
            onAddType={api.addType}
            onMove={(d) => list[at + d] && onOpen(list[at + d])}
          />
        </TraceView>
      ) : (
        <p className="evals-note">This session is no longer here.</p>
      )}
    </section>
  );
}
