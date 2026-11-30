import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { mockTraces } from '../../data/mock/traces';
import { CHECKS } from '../../evals/checks';
import { projectMatches } from '../../evals/project';
import { buildReport } from '../../evals/report';
import { emptyEvals } from '../../evals/reviews';
import { trace } from '../../evals/testing';
import { NEW_QUEUE_QUESTION, newQueueQuestion, offerNewQueue, queueOf, resultsOf, type EvalsApi } from '../../evals/useEvals';
import { ConnectSessions, skippedText } from './ConnectSessions';
import { EvalsView } from './EvalsView';
import { HotspotTable } from './HotspotTable';
import { Overview } from './Overview';
import { enterScreen, SCREEN_HEAD } from './screen';

const results = resultsOf(mockTraces);
const report = buildReport(mockTraces, results, emptyEvals);
const noop = () => {};

const overview = (quiet = 0) =>
  renderToStaticMarkup(<Overview report={report} demo queueDone={0} queueSize={20} quiet={quiet} evals={emptyEvals} onCheck={noop} onReview={noop} onImport={noop} />);

const api = (over: Partial<EvalsApi> = {}): EvalsApi => ({
  traces: mockTraces,
  demo: true,
  results,
  evals: emptyEvals,
  remembered: true,
  progress: null,
  skipped: null,
  error: null,
  start: noop,
  connect: async () => {},
  forget: async () => {},
  review: noop,
  addType: () => '',
  newQueue: noop,
  importReviews: noop,
  ...over,
});

const connect = (over: Partial<Parameters<typeof ConnectSessions>[0]> = {}) =>
  renderToStaticMarkup(<ConnectSessions demo progress={null} skipped={null} error={null} onFiles={noop} onForget={noop} {...over} />);

describe('Overview', () => {
  it('shows demo data with both figures, every check and the hotspot table', () => {
    const html = overview();
    expect(html).toContain('Demo data');
    expect(html).toContain('passed every process check');
    expect(html).toContain('of reviewed sessions failed');
    expect(html).toContain('Process checks');
    for (const c of CHECKS) expect(html).toContain(c.name);
    expect(html).toContain('<table');
    expect(html).toContain('Where it breaks');
  });

  it('shows how each kind of agent did', () => {
    const html = overview();
    expect(html).toContain('By agent');
    expect(html).toMatch(/Main agent<\/span><span class="evals-check-n">\d+% of 20 passed/);
    expect(html).toContain('general-purpose');
    expect(html).toContain('Explore');
  });

  it('offers a new review queue only when asked to', () => {
    const withButton = renderToStaticMarkup(
      <Overview report={report} demo queueDone={20} queueSize={20} quiet={0} evals={emptyEvals} onCheck={noop} onReview={noop} onImport={noop} onNewQueue={noop} />,
    );
    expect(withButton).toContain('New review queue');
    expect(overview()).not.toContain('New review queue');
  });

  it('says when reviews stop finding new failure types', () => {
    expect(overview(12)).toContain('Your last 12 failed reviews found no new failure type');
    expect(overview(9)).not.toContain('found no new failure type');
  });

  it('avoids the words the glossary rules out', () => {
    const text = overview().replace(/<[^>]+>/g, ' ').toLowerCase();
    expect(text).not.toMatch(/\b(run|runs|span|dashboard)\b/);
  });
});

describe('HotspotTable', () => {
  it('shortens MCP tool names', () => {
    const html = renderToStaticMarkup(<HotspotTable hotspot={{ rows: ['mcp__ccd_turn__wrap_up'], cols: ['Bash'], counts: [[3]] }} />);
    expect(html).toContain('ccd_turn · wrap_up');
    expect(html).not.toContain('mcp__');
  });
});

describe('ConnectSessions', () => {
  it('tells you where the session logs are and that they stay here', () => {
    const html = connect();
    expect(html).toContain('.claude');
    expect(html).toContain('projects');
    expect(html).toContain('Cmd+Shift+.');
    expect(html).toContain('never uploaded');
    expect(html).toContain('Session logs are on your computer, so connect them from there.');
    expect(html).not.toContain('Forget sessions');
  });

  it('says what was skipped', () => {
    expect(connect({ skipped: { tooBig: 1, overCap: 2, unreadable: 0 } })).toContain('1 file over 50 MB and 2 older sessions were skipped');
  });

  it('says how many sessions could not be read, and how to try them again', () => {
    expect(skippedText({ tooBig: 0, overCap: 0, unreadable: 1 })).toBe("1 session couldn't be read (it may still be in use). Pick the folder again to try it.");
    expect(skippedText({ tooBig: 0, overCap: 0, unreadable: 3 })).toBe("3 sessions couldn't be read (they may still be in use). Pick the folder again to try them.");
    expect(skippedText({ tooBig: 1, overCap: 0, unreadable: 2 })).toBe(
      "1 file over 50 MB was skipped. 2 sessions couldn't be read (they may still be in use). Pick the folder again to try them.",
    );
    expect(skippedText({ tooBig: 0, overCap: 0, unreadable: 0 })).toBe('');
  });

  it('shows progress, errors and Forget sessions once connected', () => {
    const html = connect({ demo: false, progress: { done: 120, total: 500 }, error: 'No sessions found.' });
    expect(html).toContain('Reading 120 of 500 sessions…');
    // screen readers get coarse steps, not every file
    expect(html).toMatch(/aria-live="polite">Reading sessions, 20% done</);
    expect(html).not.toMatch(/aria-live="polite">[^<]*Reading 120/);
    expect(html).toContain('No sessions found.');
    expect(html).toContain('Forget sessions');
  });
});

describe('EvalsView', () => {
  it('warns when this browser cannot remember sessions', () => {
    // React escapes the apostrophe
    const view = (a: EvalsApi) => renderToStaticMarkup(<EvalsView api={a} />).replaceAll('&#x27;', "'");
    expect(view(api({ remembered: false }))).toContain("This browser won't remember these sessions");
    expect(view(api())).not.toContain("won't remember");
  });

  it('counts sessions and projects and filters to the connected project', () => {
    const html = renderToStaticMarkup(<EvalsView api={api()} project="acme/shop-web" />);
    expect(html).toContain('20 sessions from 5 projects');
    expect(html).toContain('All projects');
    expect(html).toMatch(/<option value="shop-web" selected="">/);
  });

  it('waits while the stored and demo sessions load', () => {
    const html = renderToStaticMarkup(<EvalsView api={api({ traces: [], results: new Map() })} />);
    expect(html).toContain('Opening AI evals…');
    expect(html).not.toContain('Demo data');
  });

  it('counts only the filtered project’s share of the review queue', () => {
    const evals = { ...emptyEvals, queue: ['demo-01', 'demo-02', 'demo-03', 'gone'] };
    expect(renderToStaticMarkup(<EvalsView api={api({ evals })} project="acme/shop-web" />)).toContain('0 of 1 session reviewed');
    expect(renderToStaticMarkup(<EvalsView api={api({ evals })} />)).toContain('0 of 3 sessions reviewed');
  });

  it('shows all projects when the connected project has no sessions', () => {
    const html = renderToStaticMarkup(<EvalsView api={api()} project="acme/elsewhere" />);
    expect(html).toMatch(/<option value="" selected="">All projects/);
  });
});

describe('screen changes', () => {
  it('scrolls to the new screen and moves focus to its heading without scrolling again', () => {
    const calls: string[] = [];
    const head = { focus: (o?: FocusOptions) => calls.push(`focus ${JSON.stringify(o)}`) };
    const target = { scrollIntoView: (o?: ScrollIntoViewOptions) => void calls.push(`scroll ${JSON.stringify(o)}`) };
    const screen = { querySelector: (q: string) => (q === `[${SCREEN_HEAD}]` ? head : null) } as unknown as HTMLElement;
    enterScreen(target as unknown as HTMLElement, screen);
    expect(calls).toEqual(['scroll {"block":"start"}', 'focus {"preventScroll":true}']);
  });

  it('gives every screen a heading that can take focus', () => {
    const head = new RegExp(`<h2[^>]*tabindex="-1"[^>]*${SCREEN_HEAD}|<h2[^>]*${SCREEN_HEAD}[^>]*tabindex="-1"`);
    expect(renderToStaticMarkup(<EvalsView api={api()} />)).toMatch(head);
    expect(overview()).toMatch(head);
  });
});

describe('projectMatches', () => {
  it('matches on the last folder, ignoring case', () => {
    expect(projectMatches('C:\\Projectss\\AgentDesk', 'Hirukadeven07/AgentDesk')).toBe(true);
    expect(projectMatches('/home/a/shop', 'acme/shop-api')).toBe(false);
    expect(projectMatches('/home/a/shop', 'C:\\work\\Shop')).toBe(true);
  });
});

describe('useEvals helpers', () => {
  it('checks every session against every check', () => {
    expect(results.size).toBe(mockTraces.length);
    expect(Object.keys(results.get(mockTraces[0].id)!)).toEqual(CHECKS.map((c) => c.id));
  });

  it('keeps only queued sessions that are loaded', () => {
    const ts = [trace([], { id: 'a' }), trace([], { id: 'b' })];
    expect(queueOf(['x', 'b', 'a'], ts)).toEqual(['b', 'a']);
    expect(queueOf(['x'], ts)).toEqual([]);
  });

  describe('New review queue', () => {
    const ts = [trace([], { id: 'a' }), trace([], { id: 'b' }), trace([], { id: 'c' })];
    const r = (verdict: 'pass' | 'fail' | 'defer') => ({ verdict, note: '', types: [], at: 1 });

    it('is not offered while the queue holds every session', () => {
      expect(offerNewQueue(['a', 'b', 'c'], ts, { a: r('pass') })).toBe(false);
      expect(offerNewQueue(['a', 'b', 'c'], ts, { a: r('pass'), b: r('fail'), c: r('defer') })).toBe(false);
    });

    it('is not offered once every session is reviewed, since a new queue would be empty', () => {
      expect(offerNewQueue(['a', 'b', 'c'], ts, { a: r('pass'), b: r('fail'), c: r('pass') })).toBe(false);
      expect(offerNewQueue(['a'], ts, { a: r('pass'), b: r('fail'), c: r('pass') })).toBe(false);
    });

    it('is offered when unreviewed sessions are left out of the queue', () => {
      expect(offerNewQueue(['a', 'b'], ts, {})).toBe(true);
      expect(offerNewQueue(['a', 'b'], ts, { a: r('pass'), b: r('pass'), c: r('defer') })).toBe(true);
    });

    it('is not offered with no sessions', () => {
      expect(offerNewQueue([], [], {})).toBe(false);
    });

    it('asks first only when the queue is part-reviewed', () => {
      expect(newQueueQuestion(['a', 'b'], {})).toBeNull();
      expect(newQueueQuestion(['a', 'b'], { a: r('pass'), b: r('fail') })).toBeNull();
      expect(newQueueQuestion(['a', 'b'], { a: r('pass') })).toBe(NEW_QUEUE_QUESTION);
      expect(NEW_QUEUE_QUESTION).toBe('Start a new queue? Your reviews are kept.');
    });
  });
});
