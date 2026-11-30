import { createContext, useContext } from 'react';
import type { AgentsDeckData } from '../data/types';
import type { AgentUse } from '../evals/usage';
import type { Simulation } from '../sim/simulation';
import type { LayerId, OpenTarget } from '../render/types';

/** What any component can ask the app to do. */
export interface Actions {
  /** Follow an agent in the side panel. */
  follow: (id: string) => void;
  open: (target: OpenTarget) => void;
  close: () => void;
  setView: (v: LayerId) => void;
  /** Opens one session in the AI evals tab. Missing where there is no evals tab to open it in. */
  openSession?: (traceId: string) => void;
}

export interface AppCtx {
  data: AgentsDeckData;
  sim: Simulation;
  actions: Actions;
  /** How each agent has been used in sessions, keyed by its `sessionAgent`. Empty until sessions load. */
  uses?: Map<string, AgentUse>;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp() {
  const v = useContext(AppContext);
  if (!v) throw new Error('useApp must be used inside AppContext');
  return v;
}
