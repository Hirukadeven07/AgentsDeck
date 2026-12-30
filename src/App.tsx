import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AgentsDeckData } from './data/types';
import type { Trace } from './evals/types';
import { agentUses } from './evals/usage';
import { planReplay, Replay, replayId } from './sim/replay';
import { Simulation } from './sim/simulation';
import type { Hit, OpenTarget, RenderState, ViewId } from './render';
import { AppContext, type Actions } from './components/actions';
import { DetailWindow } from './components/DetailWindow';
import { LayerToggle } from './components/LayerToggle';
import { Pager } from './components/Pager';
import { SidePanel } from './components/SidePanel';
import { Stage } from './components/Stage';
import { dialogOpen, shortcutBlocked } from './lib/keys';
import { useMediaQuery } from './lib/useMediaQuery';
import { pageShowing, rackPages, rosterPages } from './render/paging';

const LAYERS: [ViewId, string][] = [
  ['axon', 'Agent floor'],
  ['skills', 'Skills layer'],
  ['roster', 'Agent roster'],
  ['evals', 'AI evals'],
];

const isView = (v: string): v is ViewId => v === 'axon' || v === 'skills' || v === 'roster' || v === 'evals';
const layerFromHash = (): ViewId => {
  // no address outside a browser, such as in tests
  const h = typeof location === 'undefined' ? '' : location.hash.slice(1);
  return isView(h) ? h : 'axon';
};
const sameTarget =(a: OpenTarget | null, b: OpenTarget) => !!a && a.type === b.type && a.id === b.id;

/**
 * `project` is the connected project's name, or undefined for the demo team. `bar` sits beside the
 * layer toggle: the connect button, or the connected project.
 */
interface AppProps {
  data: AgentsDeckData;
  project?: string;
  bar?: ReactNode;
  evals?: ReactNode;
  /** The sessions this team's agents ran in, for each agent's uses and pass rate. */
  sessions?: Trace[];
  /** Asks for the sessions to load: they load only once something shows them. */
  onSessions?: () => void;
  /** Opens one session in the AI evals tab. */
  onOpenSession?: (traceId: string) => void;
  /** A session to replay on the agent floor in place of the team's own activity; a new `n` restarts it. */
  replay?: { trace: Trace; n: number } | null;
  onReplay?: () => void;
  onEndReplay?: () => void;
}

export function App({ data, project, bar, evals, sessions, onSessions, onOpenSession, replay, onReplay, onEndReplay }: AppProps) {
  const replayer = useMemo(() => (replay ? new Replay(planReplay(replay.trace, data.skills)) : null), [replay, data]);
  const sim = useMemo(() => new Simulation(data, replayer ?? undefined), [data, replayer]);
  // follows the OS setting live, so turning on Reduce motion takes effect without a reload
  const reduce = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [view, setViewState] = useState<ViewId>(layerFromHash);
  const [sel, setSel] = useState(data.floorAgents[0]?.id ?? '');
  const [speed, setSpeed] = useState(1);
  const [open, setOpen] = useState<OpenTarget | null>(null);
  const [tab, setTab] = useState('overview');
  const [, setTick] = useState(0);
  const [page, setPage] = useState(0);
  // a big project shows the skills layer and the roster a page at a time
  const pages = view === 'skills' ? rackPages(data.skills) : view === 'roster' ? rosterPages(data.tiers) : 1;
  // a new layer or project starts on the first page
  useEffect(() => setPage(0), [view, data]);
  // then moves to whatever is open; closing it stays on the page it was on
  useEffect(() => setPage((cur) => pageShowing(view, data, open, cur)), [view, data, open]);
  const shownPage = Math.min(page, pages - 1);

  // the canvas reads these every frame without re-rendering React
  const stateRef = useRef<RenderState>({ sim, data, sel, open, reduce, page: shownPage });
  stateRef.current = { sim, data, sel, open, reduce, page: shownPage };
  const speedRef = useRef(speed);
  speedRef.current = speed;
  // the speed to go back to when Space resumes after a pause
  const resumeRef = useRef(1);
  if (speed > 0) resumeRef.current = speed;

  // refresh the panel and window text four times a second, while they are on screen: the AI evals
  // tab shows neither, and a background tab has nobody looking
  const onCanvas = view !== 'evals';
  useEffect(() => {
    if (!onCanvas) return;
    const id = setInterval(() => {
      if (!document.hidden) setTick((n) => n + 1);
    }, 250);
    return () => clearInterval(id);
  }, [onCanvas]);

  const setView = useCallback((v: ViewId) => {
    setViewState(v);
    // on phones the bottom sheet covers the model, so switching layers closes it
    if (matchMedia('(max-width: 640px)').matches) setOpen(null);
    try {
      history.replaceState(null, '', '#' + v);
    } catch {
      /* sandboxed */
    }
  }, []);

  // a replay opens on the agent floor, following the main agent
  useEffect(() => {
    if (!replay) return;
    setView('axon');
    setSel(replayId('main'));
  }, [replay, setView]);
  // after a replay, follow the team's first agent again
  useEffect(() => {
    if (!replay) setSel((cur) => (cur.startsWith('replay:') ? (data.floorAgents[0]?.id ?? '') : cur));
  }, [replay, data]);

  // name the browser tab after the layer, so a shared #skills link reads "Skills layer · AgentsDeck"
  useEffect(() => {
    const label = LAYERS.find(([id]) => id === view)?.[1];
    document.title = label ? `${label} · AgentsDeck` : 'AgentsDeck';
  }, [view]);

  useEffect(() => {
    const onHash = () => setViewState(layerFromHash());
    const onKey = (e: KeyboardEvent) => {
      // an open dialog, such as Connect your project, has the keys to itself
      if (dialogOpen()) return;
      if (e.key === 'Escape') return setOpen(null);
      // also once the review keys took the press: 1 and 2 mean Pass and Fail there, not a layer
      if (shortcutBlocked(e)) return;
      // 1, 2, 3, 4 jump to the layers in toggle order
      const layer = LAYERS[Number(e.key) - 1];
      if (layer) return setView(layer[0]);
      // Space pauses and resumes, unless a button or the window has focus (Space presses or scrolls those)
      if (e.key === ' ' && e.target === document.body) {
        e.preventDefault();
        setSpeed(speedRef.current > 0 ? 0 : resumeRef.current);
      }
    };
    addEventListener('hashchange', onHash);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('hashchange', onHash);
      removeEventListener('keydown', onKey);
    };
  }, [setView]);

  const actions: Actions = useMemo(
    () => ({
      follow: setSel,
      open: (t) => {
        setOpen((cur) => {
          if (!sameTarget(cur, t)) setTab('overview');
          return t;
        });
      },
      close: () => setOpen(null),
      setView,
      ...(onOpenSession
        ? {
            openSession: (id: string) => {
              onOpenSession(id);
              setView('evals');
            },
          }
        : {}),
    }),
    [setView, onOpenSession],
  );

  // an agent's window shows its sessions, so they load the first time one opens
  const agentOpen = open?.type === 'agent';
  useEffect(() => {
    if (agentOpen) onSessions?.();
  }, [agentOpen, onSessions]);
  const uses = useMemo(() => agentUses(sessions ?? []), [sessions]);

  const onTap = (target: Hit['target']) => {
    if (target.type === 'follow') actions.follow(target.id);
    else actions.open(target);
  };

  const ctx = useMemo(() => ({ data, sim, actions, uses }), [data, sim, actions, uses]);

  return (
    <AppContext.Provider value={ctx}>
      <div className="wrap">
        {view === 'evals' ? (
          <header>
            <h1>See where your agents fail</h1>
          </header>
        ) : project ? (
          <header>
            <h1>Your agents, as an office</h1>
            <p className="lede">
              Every agent and skill AgentsDeck found in <b>{project}</b>. The roster lines up the agents by level, and the skills layer holds each skill in its own rack. Tap any of
              them to see what it does. To watch them work, open a session in AI evals and choose <b>Play on the floor</b>.
            </p>
          </header>
        ) : (
          <header>
            <h1>Watch your agents work the floor</h1>
          </header>
        )}

        <div className="bar">
          <LayerToggle layers={LAYERS} value={view} onChange={setView} />
          {bar}
        </div>

        {replay && view !== 'evals' && (
          <div className="replay-bar" role="status">
            <span>
              {replayer?.finished ? 'Replay finished' : 'Replaying'}: <b>{replay.trace.title}</b>
            </span>
            <span className="replay-actions">
              <button type="button" onClick={onReplay}>
                Replay
              </button>
              {onOpenSession && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenSession(replay.trace.id);
                    setView('evals');
                    onEndReplay?.();
                  }}
                >
                  Back to evals
                </button>
              )}
              <button type="button" onClick={onEndReplay}>
                {project ? 'Close' : 'Back to the demo floor'}
              </button>
            </span>
          </div>
        )}

        {view === 'evals' ? (
          evals
        ) : (
          <div className="stage">
            <Stage view={view} stateRef={stateRef} speedRef={speedRef} onTap={onTap}>
              <Pager page={shownPage} pages={pages} what={view === 'skills' ? 'Skill racks' : 'Agents'} onPage={setPage} />
              {open && <DetailWindow open={open} tab={tab} onTab={setTab} />}
            </Stage>
            <SidePanel sel={sel} speed={speed} onSpeed={setSpeed} project={project} replaying={!!replay} />
          </div>
        )}

        <p className="foot">
          {view === 'evals'
            ? 'Sessions are read and stored only in this browser. Nothing is uploaded.'
            : project
            ? `Read from ${project} in this browser. Nothing is stored on a server; this browser keeps the project until you go back to the demo.`
            : 'All agents, tickets and skills are mock data from src/data/mock. Every layer reads one shared model, so it can be wired to a real event stream later.'}
        </p>
      </div>
    </AppContext.Provider>
  );
}
