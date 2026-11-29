import type { CSSProperties } from 'react';
import { toolLabel } from '../../evals/project';
import type { Hotspot } from '../../evals/report';

const label = (name: string) => (name === 'start' ? 'Start' : name === 'other' ? 'Other' : name === 'reply' ? 'Reply' : name === 'user' ? 'Your message' : toolLabel(name));

/** Hotspot table: how many sessions first failed on each kind of step, after each last tool that worked. */
export function HotspotTable({ hotspot }: { hotspot: Hotspot }) {
  const { rows, cols, counts } = hotspot;
  if (!rows.length) return <p className="evals-note"><b>Where it breaks</b> No failures to place yet.</p>;
  const max = Math.max(1, ...counts.flat());
  return (
    <div className="evals-hot-wrap">
      <table className="evals-hot">
        <caption>
          Where it breaks
          <span>Rows: the last tool that worked. Columns: the step that failed first.</span>
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="evals-sr">Last tool that worked</span>
            </th>
            {cols.map((c) => (
              <th key={c} scope="col">
                {label(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r}>
              <th scope="row">{label(r)}</th>
              {cols.map((c, j) => {
                const n = counts[i][j];
                const share = n / max;
                return (
                  <td key={c} className={share > 0.5 ? 'hi' : undefined} style={n ? ({ '--n': (0.12 + share * 0.78).toFixed(2) } as CSSProperties) : undefined}>
                    {n || ''}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
