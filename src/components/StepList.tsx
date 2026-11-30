import type { AgentStep } from '../data/types';

/** Steps shown before and after the current one; a replayed session can have thousands. */
const BEFORE = 3;
const AFTER = 8;
const SHOWN = BEFORE + AFTER + 1;

/** An agent's steps, done ones ticked and the current one marked. A long list shows only the steps around the current one. */
export function StepList({ steps, idx }: { steps: AgentStep[]; idx: number }) {
  const long = steps.length > SHOWN;
  const from = long ? Math.max(0, Math.min(idx - BEFORE, steps.length - SHOWN)) : 0;
  const to = long ? from + SHOWN : steps.length;
  return (
    <ol className="steps">
      {from > 0 && <li className="more">{from} earlier steps</li>}
      {steps.slice(from, to).map((s, k) => {
        const i = from + k;
        return (
          <li key={i} className={[i === idx ? 'cur' : '', s.bad ? 'bad' : ''].join(' ').trim() || undefined}>
            <b>{i < idx ? '✓' : i === idx ? '▸' : i + 1}</b>
            <span>{s.text}</span>
          </li>
        );
      })}
      {to < steps.length && <li className="more">{steps.length - to} more steps</li>}
    </ol>
  );
}
