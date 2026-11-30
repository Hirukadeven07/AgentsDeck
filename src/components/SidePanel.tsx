import { fmtTime, type LiveAgent } from '../sim/simulation';
import { STATIONS } from '../world/floor';
import { useApp } from './actions';
import { StaticChip } from './Chips';
import { StepList } from './StepList';

const SPEEDS: [number, string][] = [[0, 'Pause'], [1, '1×'], [3, '3×']];

/** `project` is the connected project's name, or undefined for the demo team. */
export function SidePanel({ sel, speed, onSpeed, project, replaying }: { sel: string; speed: number; onSpeed: (s: number) => void; project?: string; replaying?: boolean }) {
  const { sim, data, actions } = useApp();
  // a connected project has nobody on the floor until live activity is wired up
  const a = sim.agents.find((x) => x.id === sel) ?? sim.agents[0];

  return (
    <aside className="panel">
      <div className="p-sec">
        <div className="p-top">
          <div>
            <div className="clock">{fmtTime(sim.t)}</div>
            <div className="live">
              <i />
              {replaying ? 'REPLAY · ONE SESSION' : project ? 'NOT LIVE YET · FROM YOUR PROJECT' : 'LIVE · MOCK DATA'}
            </div>
          </div>
          {/* with nobody on the floor there is nothing to pause or speed up */}
          {a && (
            <div className="speed" role="group" aria-label="Playback speed">
              {SPEEDS.map(([v, label]) => (
                <button key={v} aria-pressed={speed === v} onClick={() => onSpeed(v)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="p-sec">
        <div className="p-h">Agents on the floor</div>
        {!a && (
          <p className="p-empty">No agents on the floor yet. Live activity is not connected, so every agent is on the roster, waiting. Open a session in AI evals and choose Play on the floor to watch one here.</p>
        )}
        <div className="roster">
          {sim.agents.map((ag) => (
            <button key={ag.id} className="ag" aria-pressed={ag.id === a.id} onClick={() => actions.follow(ag.id)}>
              <span className="badge">{ag.name[0]}</span>
              <span className="nm">
                {ag.name} <span className="role">{ag.role}</span>
              </span>
              <span className="st">{ag.phase === 'walk' ? 'Walking to ' + STATIONS[ag.steps[ag.idx].station].name : ag.phase === 'wait' ? (ag.log[0]?.text ?? 'Waiting') : ag.steps[ag.idx].text}</span>
            </button>
          ))}
        </div>
      </div>

      {a && <Following a={a} />}

      <div className="p-sec">
        <div className="p-h">Skills library</div>
        <div className="lib">
          {(['sl', 'sf'] as const).map((kd) => (
            <div key={kd} className={`wing ${kd}`}>
              <div className="wh">{kd === 'sl' ? 'Stateless wing · B3' : 'Stateful wing · B4'}</div>
              <div className="wd">{kd === 'sl' ? 'Same input, same output. Nothing remembered.' : 'Keeps memory, sessions or cursors between calls.'}</div>
              {Object.values(data.skills)
                .filter((s) => s.kind === kd)
                .map((s) => (
                  <button key={s.id} className="sk" onClick={() => actions.open({ type: 'skill', id: s.id })}>
                    <div className="row">
                      <b>{s.id}</b>
                      <span className="users">
                        {sim.agents
                          .filter((x) => x.phase === 'work' && x.tool === s.id)
                          .map((x) => (
                            <span key={x.id} title={x.name}>
                              {x.name[0]}
                            </span>
                          ))}
                      </span>
                    </div>
                    <div className="meta">{s.state || s.desc}</div>
                  </button>
                ))}
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}

/** The agent being followed: what it is doing now, its steps and its recent activity. */
function Following({ a }: { a: LiveAgent }) {
  const cur = a.steps[a.idx];
  const where = STATIONS[cur.station];
  return (
    <div className="p-sec">
      <div className="p-h">Following</div>
      <div className="d-name">
        <span className="badge on">{a.name[0]}</span>
        {a.name}
        <span className="role">{a.role}</span>
      </div>
      <div className="d-task">
        <span>Task:</span> {a.task}
      </div>
      <div className="now">
        <div className="where">{(a.phase === 'walk' ? 'WALKING TO ' : 'AT ') + where.code + ' ' + where.name.toUpperCase()}</div>
        <div>
          {a.phase === 'walk' ? 'Next' : 'Running'} <StaticChip tool={cur.tool} />
        </div>
        <div>{cur.text}</div>
      </div>
      <StepList steps={a.steps} idx={a.idx} />
      <div className="p-h">Activity</div>
      <ul className="log">
        {a.log.slice(0, 9).map((l) => (
          <li key={l.t + l.text}>
            <time>{fmtTime(l.t)}</time>
            <span className={[l.k === 'walk' ? 'walk' : l.k === 'done' ? 'done' : '', l.bad ? 'bad' : ''].join(' ').trim() || undefined}>{l.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
