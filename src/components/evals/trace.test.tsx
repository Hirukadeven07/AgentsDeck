import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CHECKS, type CheckResults } from '../../evals/checks';
import type { Review } from '../../evals/reviews';
import { trace } from '../../evals/testing';
import { TraceList } from './TraceList';
import { layout } from './TraceSteps';
import { TraceView } from './TraceView';

const noop = () => {};
const pass = Object.fromEntries(CHECKS.map((c) => [c.id, { pass: true, why: '' }])) as CheckResults;
const failing = (n: number, step = 1): CheckResults => {
  const r = { ...pass };
  CHECKS.slice(0, n).forEach((c) => {
    r[c.id] = { pass: false, step, why: 'It failed.' };
  });
  return r;
};
const review = (verdict: Review['verdict']): Review => ({ verdict, note: '', types: [], at: 0 });

const list = (results: Record<string, CheckResults>, reviews: Record<string, Review> = {}) => {
  const a = trace([{ kind: 'user', text: 'hi' }], { id: 'a', title: 'Fix login', project: 'C:\\Work\\shop' });
  const b = trace([{ kind: 'user', text: 'hi' }], { id: 'b', title: 'Add search', project: '/home/me/blog' });
  return renderToStaticMarkup(<TraceList traces={[a, b]} results={new Map(Object.entries(results))} reviews={reviews} onOpen={noop} />);
};

describe('TraceList', () => {
  it('shows title, project, process badge and review badge', () => {
    const html = list({ a: failing(2), b: pass }, { a: review('fail') });
    expect(html).toContain('Fix login');
    expect(html).toContain('shop');
    expect(html).not.toContain('Work');
    expect(html).toContain('Failed 2 checks');
    expect(html).toContain('Passed checks');
    expect(html).toContain('Reviewed: fail');
    expect(html).toContain('Not reviewed');
  });

  it('uses the singular for one failed check and names defer reviews', () => {
    const html = list({ a: failing(1), b: pass }, { b: review('defer') });
    expect(html).toContain('Failed 1 check<');
    expect(html).toContain('Reviewed: defer');
  });
});

describe('TraceView', () => {
  const t = trace(
    [
      { kind: 'user', text: 'Please fix the build' },
      { kind: 'assistant', text: 'Looking at it now, here is a long reply that must stay whole.' },
      { kind: 'tool_call', tool: 'mcp__ccd_turn__wrap_up', callId: 'c1', text: '{"cmd":"npm test"}' },
      { kind: 'tool_result', tool: 'mcp__ccd_turn__wrap_up', callId: 'c1', text: 'FAILED output here', isError: true },
      { kind: 'tool_call', tool: 'Task', agent: 'sub1', callId: 'c2', text: '{"x":1}' },
    ],
    { agents: [{ id: 'sub1', type: 'Explore' }] },
  );
  const results = failing(1, 3);
  const html = renderToStaticMarkup(<TraceView trace={t} results={results} />);

  it('renders user and assistant text in full', () => {
    expect(html).toContain('Please fix the build');
    expect(html).toContain('Looking at it now, here is a long reply that must stay whole.');
  });

  it('shows a tool call as one line with its text inside a closed details', () => {
    expect(html).toContain('ccd_turn · wrap_up');
    expect(html).not.toContain('mcp__');
    expect(html).toMatch(/<details>[\s\S]*FAILED output here/);
    expect(html).not.toContain('<details open');
  });

  it('marks the first failing step and errored results', () => {
    expect(html.match(/is-first-failure/g)).toHaveLength(1);
    expect(html).toMatch(/is-first-failure[^>]*id="step-3"|id="step-3"[^>]*is-first-failure/);
    expect(html).toContain('is-error');
  });

  it('labels sub-agent steps with their type', () => {
    expect(html).toContain('Explore');
  });

  it('lists the failed check names and renders the review slot', () => {
    expect(html).toContain(CHECKS[0].name);
    const withSlot = renderToStaticMarkup(
      <TraceView trace={t} results={results}>
        <p>SLOT</p>
      </TraceView>,
    );
    expect(withSlot).toContain('SLOT');
  });

  it('collapses long runs of tool steps but keeps the failing one visible', () => {
    const tools = Array.from({ length: 20 }, (_, i) => ({ kind: 'tool_call' as const, tool: 'Bash', text: `cmd ${i}` }));
    const long = trace([{ kind: 'user', text: 'go' }, ...tools, { kind: 'assistant', text: 'done' }]);
    const collapsed = renderToStaticMarkup(<TraceView trace={long} results={pass} />);
    expect(collapsed).toContain('Show 20 tool steps');
    const open = renderToStaticMarkup(<TraceView trace={long} results={failing(1, 5)} />);
    expect(open).not.toContain('Show 20 tool steps');
    expect(open).toContain('is-first-failure');
  });

  it('numbers steps from 1', () => {
    expect(html).toContain('>1 · You<');
  });

  it('does not mount a folded run until it is opened', () => {
    const tools = Array.from({ length: 20 }, (_, i) => ({ kind: 'tool_call' as const, tool: 'Bash', text: `cmd-${i}` }));
    const out = renderToStaticMarkup(<TraceView trace={trace(tools)} results={pass} />);
    expect(out).toContain('Show 20 tool steps');
    expect(out).not.toContain('cmd-3');
  });

  describe('a long session', () => {
    const steps = Array.from({ length: 5000 }, (_, i) => ({ kind: i % 2 ? ('assistant' as const) : ('user' as const), text: `say-${i}` }));
    const big = trace(steps);
    const rowsIn = (out: string) => out.match(/id="step-\d+"/g)?.length ?? 0;

    it('mounts far fewer rows than steps and still shows the first failure', () => {
      const out = renderToStaticMarkup(<TraceView trace={big} results={failing(1, 2500)} />);
      expect(rowsIn(out)).toBeLessThan(200);
      expect(out).toContain('id="step-0"');
      expect(out).toContain('id="step-4999"');
      expect(out).toMatch(/is-first-failure[^>]*id="step-2500"|id="step-2500"[^>]*is-first-failure/);
      expect(out).toContain('Show 250 more steps (21 to 270)');
      expect(out).not.toContain('say-1000<');
    });

    it('keeps the step of every failed check mounted, so its button has somewhere to go', () => {
      const r = { ...failing(1, 100), [CHECKS[1].id]: { pass: false, step: 4000, why: 'Later.' } };
      const out = renderToStaticMarkup(<TraceView trace={big} results={r} />);
      expect(out).toContain('id="step-100"');
      expect(out).toContain('id="step-4000"');
    });
  });

  it('makes each failed check’s reason a button to its step, never a hash link', () => {
    expect(html).toMatch(/<button type="button" class="evals-why"[^>]*>It failed\.<\/button>/);
    expect(html).not.toContain('href="#step');
  });

  it('avoids the words the glossary rules out', () => {
    const text = html.replace(/<[^>]+>/g, ' ').toLowerCase();
    expect(text).not.toMatch(/\b(run|runs|span|dashboard)\b/);
  });
});

describe('TraceView agent filter', () => {
  const withSub = trace(
    [
      { kind: 'user', text: 'go' },
      { kind: 'tool_call', tool: 'Agent', callId: 'c1', text: '{}' },
      { kind: 'assistant', agent: 'x1', text: 'found it' },
      { kind: 'assistant', text: 'done' },
    ],
    { agents: [{ id: 'x1', type: 'Explore', description: 'Find the auth code', parent: 'main', callId: 'c1' }] },
  );

  it('lists every agent when a sub-agent ran', () => {
    const html = renderToStaticMarkup(<TraceView trace={withSub} results={pass} />);
    expect(html).toContain('All agents');
    expect(html).toContain('<option value="main">Main agent</option>');
    expect(html).toContain('<option value="x1">Explore · Find the auth code</option>');
  });

  it('has no filter when only the main agent ran', () => {
    const html = renderToStaticMarkup(<TraceView trace={trace([{ kind: 'user', text: 'hi' }, { kind: 'assistant' }])} results={pass} />);
    expect(html).not.toContain('All agents');
  });
});

describe('layout of one agent in a long session', () => {
  it('keeps the steps around a failure that sits deep in a filtered list', () => {
    // 600 steps, every other one the sub-agent's: its step 501 is the failure
    const t = trace(Array.from({ length: 600 }, (_, k) => ({ kind: 'assistant' as const, agent: k % 2 ? 'x1' : 'main' })));
    const sub = t.steps.filter((s) => s.agent === 'x1');
    const parts = layout(sub, new Set([501]));
    const shown = parts.filter((p) => !p.fold).flatMap((p) => p.steps.map((s) => s.i));
    expect(shown).toContain(501);
    const fold = parts.find((p) => p.fold)!;
    expect(fold.fold && fold.label).toBe(`Show ${fold.steps.length} more steps (${fold.steps[0].i + 1} to ${fold.steps.at(-1)!.i + 1})`);
  });
});
