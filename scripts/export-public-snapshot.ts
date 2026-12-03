// Curated read-only snapshot for the public research preview.
// Reads with the caller-supplied reader URL. Does not sign, witness, or write.
// Does not copy artifact bytes, dumps, or the observer bundle.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repo, 'demo/public-snapshot');
const readerUrl = process.env.VFL_READER_URL;
if (!readerUrl) throw new Error('VFL_READER_URL is required and is not printed');
if (readerUrl.includes('vfl_writer') || process.env.VFL_SIGNING_KEY || process.env.VFL_WRITER_URL) {
  throw new Error('snapshot export refuses a writer URL or a signing key');
}

const gap = 'EDR workbook actuals and these PDF lines do not share an account-level key. No budget-to-actual comparison is established.';

const client = new pg.Client({ connectionString: readerUrl });
await client.connect();

async function one(label: string, sql: string, params: unknown[] = []): Promise<Record<string, unknown>> {
  const result = await client.query(sql, params);
  if (result.rowCount !== 1) throw new Error(`${label} returned ${result.rowCount} rows`);
  return result.rows[0] as Record<string, unknown>;
}

const factSql = `
select f.id, f.jurisdiction_id, f.fiscal_year, f.series, f.category_role, f.event_type, f.literal, f.natural_key, f.body_sha256,
       o.id as observation_id, o.dataset_id, o.source_url, o.retrieved_at, o.parser, o.content_sha256,
       f.document::jsonb as document
from facts f
join observations o on o.id = f.observation_id
`;

const records = [
  await one('individual income taxes', `${factSql}
    where f.jurisdiction_id = 'us-federal' and f.series = 'fytd:net-receipt:t4'
      and f.document::jsonb->>'category' = 'Total -- Individual Income Taxes'
    order by f.document::jsonb->>'period' desc
    limit 1`),
  await one('defense outlay', `${factSql}
    where f.jurisdiction_id = 'us-federal' and f.series = 'fytd:net-outlay:t5'
      and f.document::jsonb->>'category' = 'Total--Department of Defense--Military Programs'
    order by f.document::jsonb->>'period' desc
    limit 1`),
  await one('award obligation', `${factSql}
    where f.jurisdiction_id = 'us-federal' and f.series = 'award:obligation' and f.literal is not null
    order by f.fiscal_year desc nulls last, f.id
    limit 1`),
  await one('sanford general-fund expenditure', `${factSql}
    where f.jurisdiction_id = 'us-fl-sanford' and f.series = 'adopted-budget:general-fund:expenditure'
    limit 1`),
  await one('seminole tentative general fund', `${factSql}
    where f.jurisdiction_id = 'us-fl-seminole-county' and f.series = 'budget-column:fy26-tentative:general-fund'
    limit 1`),
  await one('sanford edr account line', `${factSql}
    where f.jurisdiction_id = 'us-fl-sanford' and f.series = 'account-code' and f.fiscal_year = '2025' and f.literal is not null
    order by f.id
    limit 1`),
  await one('seminole edr account line', `${factSql}
    where f.jurisdiction_id = 'us-fl-seminole-county' and f.series = 'account-code' and f.fiscal_year = '2025' and f.literal is not null
    order by f.id
    limit 1`),
];

const coverage = await client.query(`
select distinct on (dataset_id) jurisdiction_id, dataset_id, fetched_count, total_count, omitted_count, note
from coverage
where dataset_id in (
  'mts_table_1','mts-table-2','mts_table_4','mts_table_5','mts-table-6','mts_table_9',
  'usaspending-qualification','sanford-rev.xlsx','sanford-exp.xlsx','sanford-fy2026-adopted-budget',
  'seminole-rev.xlsx','seminole-exp.xlsx','seminole-fy2026-tentative-budget','seminole-fy2025-budget-amendments'
)
order by dataset_id, length(note) desc`);

const checkpoints = await client.query(`
select c.ledger_id, c.size, c.domain, c.root, c.signer_pub, c.sig,
       w.witness_pub, w.sig as witness_sig
from checkpoints c
left join witnesses w on w.root = c.root
order by c.size`);

const policy = await client.query(`select ledger_id, operation from policy_keys order by ledger_id, operation`);
const observerGrants = policy.rows.filter((row) => row.ledger_id === 'observer-us' && (row.operation === 'sign-checkpoint' || row.operation === 'witness-checkpoint'));
if (observerGrants.length !== 0) throw new Error('snapshot refuses to publish an unexpected observer grant');

await client.end();

const snapshot = {
  kind: 'vfl-public-snapshot-v1',
  generatedFrom: 'read-only reader of stored publisher facts',
  redistribution: {
    unitedStatesGovernmentWorks: 'Monthly Treasury Statement figures and USAspending rows are United States government works. Credit U.S. Department of the Treasury Fiscal Data and USAspending.gov. This project does not speak for those agencies.',
    floridaExtracts: 'Sanford and Seminole County lines are extracts from public budget documents and Florida EDR workbooks already stored as facts. The source PDFs are not in this snapshot.',
    notIncluded: 'The operational database, its dumps, signing private keys, and the 118 MB observer bundle are not in this snapshot.',
  },
  limits: {
    budgetComparison: gap,
    authorization: 'policy_keys grants neither sign-checkpoint nor witness-checkpoint for observer-us. A verifying signature is not authorization.',
    witness: 'Witness signatures that verify were produced on this workstation. They are not a separate-machine witness.',
    obligations: 'An award obligation is not a payment. A null outlay was not stored as zero.',
    harborCity: 'Harbor City is a synthetic accounting demonstration. It is not a row in this snapshot. File mode serves Harbor City without these records.',
  },
  records,
  coverage: coverage.rows,
  checkpoints: checkpoints.rows,
  policyKeys: policy.rows,
};

const serialized = JSON.stringify(snapshot, null, 2);
if (/BEGIN [A-Z ]*PRIVATE KEY|postgres:\/\/|VFL_SIGNING_KEY|password/i.test(serialized)) {
  throw new Error('snapshot text matched a secret pattern');
}
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, 'snapshot.json'), `${serialized}\n`);
writeFileSync(path.join(outDir, 'index.html'), render(snapshot));
console.log(`public snapshot records=${records.length} coverage=${coverage.rowCount} checkpoints=${checkpoints.rowCount}`);

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] ?? ch));
}

function render(data: typeof snapshot): string {
  const rows = data.records.map((row) => {
    const document = row.document as Record<string, unknown>;
    return `<tr>
      <td>${esc(document.category ?? row.series)}</td>
      <td>${esc(row.jurisdiction_id)}</td>
      <td>${esc(document.period ?? row.fiscal_year)}</td>
      <td>${esc(document.unit)}</td>
      <td>${esc(row.literal)}</td>
      <td>${esc(row.series)}</td>
    </tr>`;
  }).join('\n');
  const coverageRows = data.coverage.map((row) => `<li><strong>${esc(row.dataset_id)}</strong> — ${esc(row.note)}</li>`).join('\n');
  const checks = data.checkpoints.map((row) => `<li>Size ${esc(row.size)}, root <code>${esc(row.root)}</code>, witness ${row.witness_pub ? 'present' : 'absent'}.</li>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Public financial records · ZeroBandwidth Verifiable Governance</title>
<style>
  :root { --ink:#172033; --muted:#3e4553; --paper:#f3efe4; --card:#fffdf8; --line:#d9d0c1; --seal:#0e4d45; --caution:#8a3b12; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font:18px/1.5 "Source Sans 3", "Segoe UI", sans-serif; }
  header, main, footer { padding:1.25rem clamp(1rem, 4vw, 3rem); }
  h1, h2 { font-family:"Source Serif 4", Georgia, serif; line-height:1.15; }
  a { color:var(--seal); }
  .skip { position:absolute; left:-999px; background:#fff; padding:.5rem 1rem; }
  .skip:focus { left:1rem; top:1rem; }
  table { width:100%; border-collapse:collapse; background:var(--card); }
  th, td { border-bottom:1px solid var(--line); text-align:left; padding:.55rem; vertical-align:top; }
  .wrap { overflow-x:auto; }
  .note { background:#fff4e8; border-left:4px solid var(--caution); padding:.8rem 1rem; }
  code { overflow-wrap:anywhere; }
  :focus-visible { outline:3px solid var(--seal); outline-offset:2px; }
</style>
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header>
  <p>ZeroBandwidth Verifiable Governance</p>
  <h1 id="content">A few stored public financial records</h1>
  <p>These rows were copied from the read-only reader. No new signature, witness, or source was created for this page. Harbor City is not in this file.</p>
</header>
<main>
  <p class="note">${esc(gap)}</p>
  <p>A unit of <code>account-code</code> is the published account number, not a dollar amount. An obligation is not a payment. Parent totals are not added to the lines under them.</p>
  <div class="wrap">
  <table>
    <caption>Representative stored facts. A line here is not a sum of the other lines.</caption>
    <thead><tr><th>What was reported</th><th>Place</th><th>Period</th><th>Unit</th><th>Stored literal</th><th>Series</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  </div>
  <h2>Coverage</h2>
  <ul>${coverageRows}</ul>
  <h2>Stored checkpoints</h2>
  <p>Ledger <code>observer-us</code>. Signatures are the stored signatures. Authorization is not established: <code>policy_keys</code> has no <code>sign-checkpoint</code> or <code>witness-checkpoint</code> grant for this ledger.</p>
  <ul>${checks}</ul>
  <h2>Attribution</h2>
  <p>${esc(data.redistribution.unitedStatesGovernmentWorks)}</p>
  <p>${esc(data.redistribution.floridaExtracts)}</p>
  <p>${esc(data.limits.harborCity)}</p>
</main>
<footer><p>Research preview material. Not a certified audit and not an endorsement by the publishers of the source files.</p></footer>
</body>
</html>
`;
}
