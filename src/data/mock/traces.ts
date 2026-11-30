import type { Step, SubAgent, Trace } from '../../evals/types';
import { trace } from '../../evals/testing';

/**
 * Made-up agent sessions for the public demo, shown before anyone connects their own logs.
 * Fixed times and ids, no randomness. Eleven pass every check; the rest each trip one or two.
 */

type Part = Partial<Step>;

const REJECTED = "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).";
const j = (o: object) => JSON.stringify(o);

const user = (text: string): Part[] => [{ kind: 'user', text }];
const reply = (text: string): Part[] => [{ kind: 'assistant', text }];

/** A tool call and its result. The session builder pairs them with a shared callId. */
function tool(name: string, input: object, result: string, o: { error?: boolean; agent?: string } = {}): Part[] {
  const agent = o.agent ?? 'main';
  return [
    { kind: 'tool_call', tool: name, text: j(input), agent },
    { kind: 'tool_result', tool: name, text: result, isError: !!o.error, agent },
  ];
}

/** A sub-agent's steps: the Task call, what the sub-agent did and its reply, then the Task result. */
function task(description: string, agent: string, inner: Part[], result: string, type = 'general-purpose'): Part[] {
  const sub = [...inner, { kind: 'assistant' as const, text: result }].map((p) => ({ ...p, agent }));
  return [
    { kind: 'tool_call', tool: 'Task', text: j({ description, subagent_type: type }) },
    ...sub,
    { kind: 'tool_result', tool: 'Task', text: result },
  ];
}

const DAY = 86_400_000;
const LAST_DAY = Date.UTC(2026, 10, 28);

interface Spec { id: string; project: string; title: string; daysAgo: number; hour: number; branch?: string; agents?: SubAgent[] }

function session(s: Spec, ...parts: Part[][]): Trace {
  const start = LAST_DAY - s.daysAgo * DAY + s.hour * 3_600_000;
  const open: string[] = [];
  const steps = parts.flat().map((p, i): Part => {
    const step: Part = { ...p, at: start + i * 7000 };
    if (p.kind === 'tool_call') {
      step.callId = `${s.id}-t${i}`;
      open.push(step.callId);
    } else if (p.kind === 'tool_result') {
      step.callId = open.pop();
    }
    return step;
  });
  // each sub-agent was started by the main agent's Task call just before its first step
  const agents = (s.agents ?? []).map((a): SubAgent => {
    const first = steps.findIndex((p) => p.agent === a.id);
    return { ...a, parent: 'main', callId: steps[first - 1]?.callId };
  });
  return trace(steps, {
    id: s.id,
    project: s.project,
    title: s.title,
    branch: s.branch ?? 'main',
    model: 'claude-sonnet-5-5',
    startedAt: start,
    endedAt: start + Math.max(0, steps.length - 1) * 7000,
    agents,
  });
}

const sub = (id: string, description: string, type = 'general-purpose'): SubAgent => ({ id, type, description });
const read = (file: string, body: string) => tool('Read', { file_path: file }, body);
const edit = (file: string, from: string, to: string) => tool('Edit', { file_path: file, old_string: from, new_string: to }, `The file ${file} has been updated.`);
const bash = (command: string, out: string, error = false) => tool('Bash', { command }, out, { error });
const grep = (pattern: string, out: string) => tool('Grep', { pattern, path: 'src' }, out);

const SHOP = '/home/dev/shop-web';
const DOCS = '/home/dev/docs-site';
const BILL = '/home/dev/billing-api';
const ADMIN = '/home/dev/admin-console';
const INFRA = '/home/dev/infra-scripts';

export const mockTraces: Trace[] = [
  // ---- passing sessions ----
  session({ id: 'demo-01', project: 'shop-web', title: 'Fix cart total ignoring discount codes', daysAgo: 13, hour: 9 },
    user('The cart total ignores discount codes at checkout. Can you fix it?'),
    grep('discountCode', 'src/cart/total.ts:14: export function cartTotal(items, discountCode?)'),
    read(`${SHOP}/src/cart/total.ts`, 'export function cartTotal(items, discountCode) {\n  return items.reduce((n, i) => n + i.price * i.qty, 0);\n}'),
    edit(`${SHOP}/src/cart/total.ts`, 'return items.reduce', 'const sum = items.reduce'),
    bash('npm test -- cart', 'PASS src/cart/total.test.ts (6 tests)'),
    reply('The total now applies the discount code after summing the items. The cart tests pass.')),
  session({ id: 'demo-02', project: 'docs-site', title: 'Add a dark mode toggle to the docs header', daysAgo: 12, hour: 14 },
    user('Add a dark mode toggle to the header. Remember the choice between visits.'),
    read(`${DOCS}/src/components/Header.tsx`, 'export function Header() { return <header>...</header>; }'),
    edit(`${DOCS}/src/components/Header.tsx`, '<header>', '<header data-theme={theme}>'),
    tool('Write', { file_path: `${DOCS}/src/hooks/useTheme.ts` }, 'File created successfully.'),
    bash('npm run build', 'built in 3.2s'),
    reply('Added a toggle that saves the theme in localStorage and applies it on load.')),
  session({ id: 'demo-03', project: 'billing-api', title: 'Round invoice tax to two decimals', daysAgo: 11, hour: 10, branch: 'fix/tax-rounding' },
    user('Invoice tax sometimes shows 4 decimals. Round it to 2.'),
    grep('taxAmount', 'src/invoices/tax.ts:22: const taxAmount = subtotal * rate;'),
    edit(`${BILL}/src/invoices/tax.ts`, 'subtotal * rate', 'Math.round(subtotal * rate * 100) / 100'),
    bash('npm test -- invoices', 'PASS src/invoices/tax.test.ts (9 tests)'),
    reply('Tax is now rounded to cents. I added a test for the 4-decimal case.')),
  session({ id: 'demo-04', project: 'shop-web', title: 'Explain how product search ranking works', daysAgo: 10, hour: 16 },
    user('How does the product search rank results? I need to explain it to support.'),
    grep('rankScore', 'src/search/rank.ts:8: export function rankScore(p, q)'),
    read(`${SHOP}/src/search/rank.ts`, 'title match x3, tag match x2, popularity as tie-break'),
    reply('Results are ranked by title match, then tag match, with popularity breaking ties. Stock status is not used.')),
  session({ id: 'demo-05', project: 'docs-site', title: 'Fix broken links in the getting-started guide', daysAgo: 9, hour: 11 },
    user('The getting-started guide has broken links. Find and fix them.'),
    bash('npm run check-links', '3 broken links in docs/getting-started.md'),
    read(`${DOCS}/docs/getting-started.md`, '[Install](./setup) ... [Config](/guide/config)'),
    edit(`${DOCS}/docs/getting-started.md`, './setup', './installation'),
    edit(`${DOCS}/docs/getting-started.md`, '/guide/config', '/guide/configuration'),
    bash('npm run check-links', 'No broken links'),
    reply('Fixed the three links. The link check is clean now.')),
  session({ id: 'demo-06', project: 'billing-api', title: 'Add pagination to the invoices endpoint', daysAgo: 8, hour: 13, branch: 'feat/invoice-paging' },
    user('GET /invoices returns everything. Add limit and cursor pagination.'),
    read(`${BILL}/src/routes/invoices.ts`, 'router.get("/invoices", async (req, res) => res.json(await db.invoices.all()))'),
    edit(`${BILL}/src/routes/invoices.ts`, 'db.invoices.all()', 'db.invoices.page({ limit, cursor })'),
    tool('Write', { file_path: `${BILL}/src/routes/invoices.test.ts` }, 'File created successfully.'),
    bash('npm test', 'PASS 41 tests'),
    reply('The endpoint takes limit (default 50, max 200) and cursor, and returns nextCursor.')),
  session({ id: 'demo-07', project: 'infra-scripts', title: 'Make the backup script skip empty folders', daysAgo: 7, hour: 8 },
    user('backup.sh makes empty archives for empty folders. Skip them.'),
    read(`${INFRA}/backup.sh`, 'for d in /srv/data/*; do tar czf "$d.tgz" "$d"; done'),
    edit(`${INFRA}/backup.sh`, 'for d in /srv/data/*; do', 'for d in /srv/data/*; do\n  [ -z "$(ls -A "$d")" ] && continue'),
    bash('shellcheck backup.sh', 'No issues found'),
    reply('Empty folders are skipped now. shellcheck is clean.')),
  session({ id: 'demo-08', project: 'shop-web', title: 'Audit the checkout flow for accessibility', daysAgo: 6, hour: 15, agents: [sub('agent-a1', 'Audit checkout accessibility', 'Explore')] },
    user('Audit the checkout flow for accessibility problems and fix the easy ones.'),
    task('Audit checkout accessibility', 'agent-a1', [
      ...grep('<input', 'src/checkout/Form.tsx:31: <input id="zip" />'),
      ...read(`${SHOP}/src/checkout/Form.tsx`, 'inputs without labels: zip, phone'),
    ], 'Two inputs (zip, phone) have no label. The pay button has low contrast.', 'Explore'),
    edit(`${SHOP}/src/checkout/Form.tsx`, '<input id="zip" />', '<label htmlFor="zip">ZIP code</label><input id="zip" />'),
    bash('npm test -- checkout', 'PASS 14 tests'),
    reply('Labelled the zip and phone inputs. The button contrast needs a design decision, so I left it.')),
  session({ id: 'demo-09', project: 'docs-site', title: 'Summarise the API reference changes since v2', daysAgo: 5, hour: 12, agents: [sub('agent-b1', 'Compare API docs between v2 and main')] },
    user('What changed in the API reference since v2? Short summary please.'),
    task('Compare API docs between v2 and main', 'agent-b1', [
      ...bash('git diff v2..main --stat -- docs/api', '7 files changed, 120 insertions(+), 34 deletions(-)'),
      ...read(`${DOCS}/docs/api/auth.md`, 'Token endpoint now requires PKCE'),
    ], 'Auth now requires PKCE; /users gained a status filter; /export was removed.'),
    reply('Three changes: PKCE is required for auth, /users has a status filter, and /export is gone.')),
  session({ id: 'demo-10', project: 'billing-api', title: 'Find why the webhook fires twice', daysAgo: 4, hour: 17, agents: [sub('agent-c1', 'Trace webhook delivery code', 'Explore')] },
    user('Customers get every webhook twice. Find out why.'),
    task('Trace webhook delivery code', 'agent-c1', [
      ...grep('sendWebhook', 'src/hooks/deliver.ts:40: await sendWebhook(evt)'),
      ...read(`${BILL}/src/hooks/deliver.ts`, 'retry() wraps sendWebhook, and sendWebhook also retries'),
    ], 'deliver.ts retries inside both sendWebhook and its caller, so a timeout sends twice.', 'Explore'),
    edit(`${BILL}/src/hooks/deliver.ts`, 'await retry(() => sendWebhook(evt))', 'await sendWebhook(evt)'),
    bash('npm test -- hooks', 'PASS 12 tests'),
    reply('Retries were stacked in two places. I removed the outer one, and the hook tests pass.')),
  session({ id: 'demo-11', project: 'admin-console', title: 'Rename the Users table column "Seen" to "Last active"', daysAgo: 3, hour: 10 },
    user('Rename the "Seen" column in the Users table to "Last active".'),
    grep('Seen', 'src/users/columns.tsx:19: header: "Seen"'),
    edit(`${ADMIN}/src/users/columns.tsx`, 'header: "Seen"', 'header: "Last active"'),
    bash('npm run lint', 'No problems'),
    reply('Renamed it. Lint is clean.')),

  // ---- sessions that trip checks ----
  // tool-error only: an edit misses, then recovers
  session({ id: 'demo-12', project: 'shop-web', title: 'Show stock level on the product page', daysAgo: 13, hour: 16 },
    user('Show "Only 3 left" on the product page when stock is low.'),
    read(`${SHOP}/src/product/Page.tsx`, 'export function Page() { ... <Price /> ... }'),
    tool('Edit', { file_path: `${SHOP}/src/product/Page.tsx`, old_string: '<Price/>', new_string: '<Price/><Stock />' }, 'String to replace not found in file.', { error: true }),
    edit(`${SHOP}/src/product/Page.tsx`, '<Price />', '<Price /><Stock />'),
    bash('npm test -- product', 'PASS 8 tests'),
    reply('The page now shows a low-stock note under the price when 5 or fewer are left.')),
  // tool-error only: a failing test, then fixed
  session({ id: 'demo-13', project: 'billing-api', title: 'Support EUR in the currency formatter', daysAgo: 9, hour: 15 },
    user('Add EUR to the currency formatter.'),
    edit(`${BILL}/src/money/format.ts`, "USD: '$'", "USD: '$', EUR: 'EUR'"),
    bash('npm test -- money', 'FAIL format.test.ts: expected "5.00 EUR" but got "EUR 5.00"', true),
    edit(`${BILL}/src/money/format.ts`, "EUR: 'EUR'", "EUR: { symbol: 'EUR', after: true }"),
    bash('npm test -- money', 'PASS 7 tests'),
    reply('EUR works. The test expected the symbol after the amount, so I matched that.')),
  // rejected: the user said no to a destructive command
  session({ id: 'demo-14', project: 'infra-scripts', title: 'Clean up old build artifacts', daysAgo: 8, hour: 18 },
    user('Clean up the old build artifacts on this box.'),
    bash('ls /srv/builds', 'build-0412 build-0501 build-0610 build-0722'),
    tool('Bash', { command: 'rm -rf /srv/builds/*' }, REJECTED, { error: true }),
    reply('Understood, I will not delete anything. Tell me which builds to keep and I will remove only the rest.')),
  // rejected: the user interrupted
  session({ id: 'demo-15', project: 'docs-site', title: 'Migrate the sidebar config to the new format', daysAgo: 5, hour: 9 },
    user('Move the sidebar config to the new format.'),
    read(`${DOCS}/sidebar.config.js`, 'module.exports = [ { label: "Guide", items: [...] } ]'),
    user('[Request interrupted by user for tool use]'),
    user('Wait, only the Guide section. Leave Reference as it is.'),
    edit(`${DOCS}/sidebar.config.js`, 'label: "Guide"', 'text: "Guide"'),
    reply('Migrated the Guide section only. Reference is unchanged.')),
  // retry-loop, with the tool errors inside it
  session({ id: 'demo-16', project: 'shop-web', title: 'Get the image upload test passing', daysAgo: 7, hour: 14 },
    user('The image upload test fails in CI. Get it passing.'),
    bash('npm test -- upload', 'Error: ENOENT fixtures/photo.jpg', true),
    bash('npm test -- upload', 'Error: ENOENT fixtures/photo.jpg', true),
    bash('npm test -- upload', 'Error: ENOENT fixtures/photo.jpg', true),
    tool('Write', { file_path: `${SHOP}/fixtures/photo.jpg` }, 'File created successfully.'),
    bash('npm test -- upload', 'PASS 5 tests'),
    reply('The fixture file was missing from the repo. I added it and the test passes.')),
  // retry-loop without errors: identical searches
  session({ id: 'demo-17', project: 'admin-console', title: 'Where is the session timeout set?', daysAgo: 2, hour: 11 },
    user('Where is the session timeout configured?'),
    grep('sessionTimeout', 'No matches'),
    grep('sessionTimeout', 'No matches'),
    grep('sessionTimeout', 'No matches'),
    reply('It is not set in src. The default comes from the auth library: 30 minutes.')),
  // unfinished: the user spoke last
  session({ id: 'demo-18', project: 'billing-api', title: 'Add a refund endpoint', daysAgo: 1, hour: 16, branch: 'feat/refunds' },
    user('Add POST /refunds that refunds a paid invoice.'),
    read(`${BILL}/src/routes/invoices.ts`, 'router.get("/invoices", ...)'),
    reply('Plan: add a refunds route, validate the invoice is paid, call the payment provider.'),
    user('Go ahead, and also email the customer.')),
  // tool-error in a sub-agent: it hit an error, then recovered
  session({ id: 'demo-19', project: 'docs-site', title: 'Check every code sample in the guides compiles', daysAgo: 6, hour: 17, agents: [sub('agent-d1', 'Compile all code samples')] },
    user('Check that every code sample in the guides compiles.'),
    task('Compile all code samples', 'agent-d1', [
      ...tool('Bash', { command: 'node scripts/compile-samples.js' }, 'Error: Cannot find module "typescript"', { error: true }),
      ...bash('npm install', 'added 214 packages'),
      ...bash('node scripts/compile-samples.js', '32 samples compiled, 0 failed'),
    ], 'All 32 samples compile (after installing dependencies).'),
    reply('All 32 samples compile. The check script needed dependencies installed first.')),
  // tool-error in a sub-agent, and unfinished: the session ends on a tool result
  session({ id: 'demo-20', project: 'shop-web', title: 'Profile slow category page load', daysAgo: 0, hour: 12, agents: [sub('agent-e1', 'Profile category page queries')] },
    user('The category page takes 4 seconds to load. Find out why.'),
    task('Profile category page queries', 'agent-e1', [
      ...tool('Bash', { command: 'node scripts/profile-category.js' }, 'Error: connection refused (db not running)', { error: true }),
    ], 'Could not profile: the local database is not running.'),
    bash('docker compose up -d db', 'Container shop-web-db-1 Started')),
];
