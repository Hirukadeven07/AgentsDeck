import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App } from './App';
import { ProjectBar, type ProjectStatus } from './components/ProjectBar';
import type { Connected } from './connect/connect';
import { addressFor, forgetProject, loadProject, saveProject, startWith } from './connect/remember';
import { mockData } from './data/mock';
import { projectMatches } from './evals/project';
import type { Trace } from './evals/types';
import { useEvals } from './evals/useEvals';
import { browserStore } from './lib/browserStore';

// the dialog brings every adapter and the YAML and TOML parsers, so it loads only when opened
const ConnectDialog = lazy(() => import('./components/ConnectDialog').then((m) => ({ default: m.ConnectDialog })));
// the evals screens load the first time the AI evals tab opens
const EvalsView = lazy(() => import('./components/evals/EvalsView').then((m) => ({ default: m.EvalsView })));

/** Which project the app shows: the demo team, or one the user connected. Evals state lives here too, so it outlasts a project switch. */
export function Root() {
  const evals = useEvals();
  const store = useRef(browserStore()).current;
  const [start] = useState(() => startWith(location.href, store && loadProject(store)));
  const [project, setProject] = useState<Connected | null>(start.show);
  const [status, setStatus] = useState<ProjectStatus>(start.connect ? { connecting: start.connect } : {});
  const [connecting, setConnecting] = useState(false);
  // a session to open in the AI evals tab, asked for from an agent's window; `n` makes asking twice open it twice
  const [openSession, setOpenSession] = useState<{ id: string; n: number } | null>(null);
  const onOpenSession = useCallback((id: string) => setOpenSession((o) => ({ id, n: (o?.n ?? 0) + 1 })), []);
  const onOpened = useCallback(() => setOpenSession(null), []);
  // a session being replayed on the agent floor; `n` restarts it
  const [replay, setReplay] = useState<{ trace: Trace; n: number } | null>(null);
  const onPlay = useCallback((trace: Trace) => setReplay((r) => ({ trace, n: (r?.n ?? 0) + 1 })), []);
  // a connected project's agents ran in the sessions from its folder; the demo team in the demo sessions
  const name = project?.name;
  const sessions = useMemo(
    () => (name ? evals.traces.filter((t) => projectMatches(t.project, name)) : evals.demo ? evals.traces : []),
    [name, evals.traces, evals.demo],
  );

  const show = useCallback(
    (p: Connected | null) => {
      // nobody is on the floor of a connected project yet, so open it on the roster instead
      if (p && !p.data.floorAgents.length && (location.hash === '' || location.hash === '#axon')) location.hash = 'roster';
      setProject(p);
      setStatus({});
      setReplay(null);
      if (store) (p ? saveProject(p, store) : forgetProject(store));
      history.replaceState(history.state, '', addressFor(location.href, p));
    },
    [store],
  );

  // a shared ?repo= link: connect that repo once, as soon as the page opens
  const started = useRef(false);
  useEffect(() => {
    if (!start.connect || started.current) return;
    started.current = true;
    import('./connect/connect')
      .then(({ connectProject }) => connectProject({ kind: 'github', input: start.connect! }))
      .then((r) => (r.ok ? show(r.project) : setStatus({ error: r.error })));
  }, [start.connect, show]);

  return (
    <>
      {/* a new key starts the app fresh for each project, so nothing from the last one lingers */}
      <App
        key={project?.name ?? 'demo'}
        data={project?.data ?? mockData}
        project={project?.name}
        sessions={sessions}
        onSessions={evals.start}
        onOpenSession={onOpenSession}
        replay={replay}
        onReplay={() => replay && onPlay(replay.trace)}
        onEndReplay={() => setReplay(null)}
        evals={
          <Suspense fallback={<p className="evals-wait">Opening AI evals…</p>}>
            <EvalsView api={evals} project={project?.name} open={openSession} onOpened={onOpened} onPlay={onPlay} />
          </Suspense>
        }
        bar={
          <ProjectBar
            project={project}
            status={status}
            onConnect={() => setConnecting(true)}
            onDemo={() => show(null)}
            onDismiss={() => {
              // drop the link that failed, so a reload doesn't try it again
              setStatus({});
              history.replaceState(history.state, '', addressFor(location.href, project));
            }}
          />
        }
      />
      {connecting && (
        <Suspense fallback={null}>
          <ConnectDialog
            onClose={() => setConnecting(false)}
            onConnected={(p) => {
              show(p);
              setConnecting(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
