import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { mockTraces } from '../../data/mock/traces';
import { buildReport } from '../../evals/report';
import { emptyEvals, exportEvals, setReview, verdictReview, type FailureType, type Review } from '../../evals/reviews';
import { firstToReview, resultsOf, type EvalsApi } from '../../evals/useEvals';
import { TraceScreen } from './EvalsView';
import { Overview } from './Overview';
import { NOT_AN_EXPORT, readReviews, replaceQuestion } from './ReviewFiles';
import { NEEDS_VERDICT, ReviewPanel, unsavedHint } from './ReviewPanel';

const noop = () => {};
const types: FailureType[] = [
  { id: 'wrong-file', name: 'Edited the wrong file' },
  { id: 'gave-up', name: 'Gave up early' },
];
const rev = (verdict: Review['verdict'], over: Partial<Review> = {}): Review => ({ verdict, note: '', types: [], at: 1, ...over });

const panel = (review?: Review) =>
  renderToStaticMarkup(
    <ReviewPanel review={review} types={types} position={23} total={100} done={23} onSave={noop} onAddType={() => ''} onMove={noop} />,
  ).replaceAll('&#x27;', "'");

const results = resultsOf(mockTraces);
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

describe('ReviewPanel', () => {
  it('shows progress and where this session sits', () => {
    const html = panel();
    expect(html).toContain('23 of 100 reviewed');
    expect(html).toContain('Session 24 of 100');
  });

  it('marks the saved verdict as pressed', () => {
    const html = panel(rev('fail', { types: ['wrong-file'], note: 'Opened the old config' }));
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Fail/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Pass/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Defer/);
    expect(html).toContain('Opened the old config');
  });

  it('presses no verdict on an unreviewed session', () => {
    const html = panel();
    for (const v of ['Pass', 'Fail', 'Defer']) expect(html).toMatch(new RegExp(`<button[^>]*aria-pressed="false"[^>]*>${v}`));
  });

  it('asks what went wrong first in a labelled note box', () => {
    expect(panel()).toMatch(/<label[^>]*>(?:(?!<\/label>).)*What went wrong first\?(?:(?!<\/label>).)*<textarea/s);
  });

  it('shows the failure types as toggle chips, pressed when tagged', () => {
    const html = panel(rev('fail', { types: ['wrong-file'] }));
    expect(html).toMatch(/aria-pressed="true"[^>]*>Edited the wrong file</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Gave up early</);
    expect(html).toContain('New failure type');
  });

  it('lists all six keys in the help', () => {
    const html = panel();
    for (const k of ['N', 'P', '1', '2', 'D', '?']) expect(html).toContain(`<kbd>${k}</kbd>`);
    for (const what of ['Next session', 'Previous session', 'Pass', 'Fail', 'Defer', 'Show these shortcuts']) expect(html).toContain(what);
  });

  it('says a note needs a verdict to be saved, only while it does', () => {
    expect(NEEDS_VERDICT).toBe('Choose Pass, Fail or Defer to save this note.');
    expect(unsavedHint(undefined, 'Opened the old config', [])).toBe(NEEDS_VERDICT);
    expect(unsavedHint(undefined, '', ['gave-up'])).toBe(NEEDS_VERDICT);
    expect(unsavedHint(undefined, '   ', [])).toBeNull();
    expect(unsavedHint(rev('fail'), 'Opened the old config', [])).toBeNull();
    expect(panel()).not.toContain(NEEDS_VERDICT);
  });

  it('avoids the words the glossary rules out', () => {
    const text = panel(rev('fail')).replace(/<[^>]+>/g, ' ').toLowerCase();
    expect(text).not.toMatch(/\b(run|runs|span|dashboard)\b/);
  });
});

describe('TraceScreen', () => {
  it('has a heading that takes focus when you move to it', () => {
    const html = renderToStaticMarkup(<TraceScreen api={api()} id={mockTraces[0].id} ids={[]} backLabel="Back to list" onBack={noop} onOpen={noop} />);
    expect(html).toMatch(/<h2 tabindex="-1" data-screen-head="">/);
  });

  it('opens a session with the review panel, counted within its list', () => {
    const ids = mockTraces.slice(0, 3).map((t) => t.id);
    const evals = setReview(emptyEvals, ids[0], rev('pass'));
    const html = renderToStaticMarkup(<TraceScreen api={api({ evals })} id={ids[1]} ids={ids} backLabel="Back to review queue" onBack={noop} onOpen={noop} />);
    expect(html).toContain('Session 2 of 3');
    expect(html).toContain('1 of 3 reviewed');
    expect(html).toContain('What went wrong first?');
  });
});

describe('verdictReview', () => {
  it('stamps the time only when the verdict changes', () => {
    const prev = rev('fail', { at: 5 });
    expect(verdictReview(prev, 'fail', 'n', ['a'], 99)).toEqual({ verdict: 'fail', note: 'n', types: ['a'], at: 5 });
    expect(verdictReview(prev, 'pass', 'n', [], 99).at).toBe(99);
    expect(verdictReview(undefined, 'defer', '', [], 99)).toEqual({ verdict: 'defer', note: '', types: [], at: 99 });
  });
});

describe('firstToReview', () => {
  it('picks the first unreviewed session, then a deferred one, then the first', () => {
    expect(firstToReview(['a', 'b', 'c'], { a: rev('pass'), b: rev('defer') })).toBe('c');
    expect(firstToReview(['a', 'b'], { a: rev('pass'), b: rev('defer') })).toBe('b');
    expect(firstToReview(['a', 'b'], { a: rev('pass'), b: rev('fail') })).toBe('a');
    expect(firstToReview([], {})).toBeUndefined();
  });
});

describe('export and import', () => {
  it('offers both on the overview', () => {
    const report = buildReport(mockTraces, results, emptyEvals);
    const html = renderToStaticMarkup(
      <Overview report={report} demo queueDone={0} queueSize={20} quiet={0} evals={emptyEvals} onCheck={noop} onReview={noop} onImport={noop} />,
    );
    expect(html).toContain('Export reviews');
    expect(html).toContain('Import reviews');
  });

  it('reads an export back and refuses anything else', () => {
    const s = setReview(emptyEvals, 'a', rev('fail', { note: 'wrong file' }));
    expect(readReviews(exportEvals(s))).toEqual(s);
    expect(NOT_AN_EXPORT).toBe("That file isn't an AgentsDeck reviews export");
    expect(readReviews('{"hello":1}')).toBe(NOT_AN_EXPORT);
    expect(readReviews('not json')).toBe(NOT_AN_EXPORT);
  });

  it('asks before replacing reviews or failure types, and only then', () => {
    const incoming = setReview(emptyEvals, 'a', rev('pass'));
    expect(replaceQuestion(emptyEvals, incoming)).toBeNull();
    expect(replaceQuestion(setReview(emptyEvals, 'b', rev('fail')), incoming)).toBe('Replace your 1 review with the 1 review in this file?');
    const typed = { ...emptyEvals, types };
    expect(replaceQuestion(typed, incoming)).toBe('Replace your 0 reviews and 2 failure types with the 1 review in this file?');
  });
});
