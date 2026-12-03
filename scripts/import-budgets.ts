// Admit printed budget lines from local PDF bytes. Re-running the same bytes is an unchanged observation.
// A failed token check throws before any insert. This script does not delete facts.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { utf8ToBytes } from '@noble/hashes/utils';
import { BUDGET_LINES, PAGE_WITNESSES, budgetFacts, budgetIdentityChecks, type BudgetPage } from '../src/budget-statements.ts';
import { canonicalJson } from '../src/canonical.ts';
import { sha256Hex } from '../src/merkle.ts';
import { storeObservation } from '../src/operations-db.ts';

const PYTHON = '/tmp/vfl-pdf/bin/python';
const PDF_DIR = '/tmp/vfl-budgets';

const DOCUMENTS = [
  {
    datasetId: 'sanford-fy2026-adopted-budget',
    fileName: 'sanford-fy2026.pdf',
    sourceUrl: 'https://sanfordfl.gov/wp-content/uploads/2025/09/2026-Final-Budget-Download-vs-Printing.pdf',
    pages: [42, 54, 71, 73],
    note: 'City of Sanford FY2026 adopted budget. Stored lines are the confirmed General Fund and citywide tokens. Other fund columns, the page 73 parenthetical copy, and the printed 0 balance were not stored as amounts. Millage is not USD. The approximate citywide total stays in millions.',
  },
  {
    datasetId: 'sanford-fy2027-adopted-budget',
    fileName: 'sanford-fy2027.pdf',
    sourceUrl: 'https://sanfordfl.gov/wp-content/uploads/2026/10/Resolution-3504-Adoption-of-FY26-27-City-Budget.pdf',
    pages: [1, 5, 6],
    note: 'City of Sanford Resolution 2026-3504 adopts the FY2027 budget. Page 5 still says proposed for the millage and levy sentences. The $215 million phrase is a bound and was not stored. The expenditure decrease is not a disbursement.',
  },
  {
    datasetId: 'seminole-fy2026-tentative-budget',
    fileName: 'seminole-fy26-tentative.pdf',
    sourceUrl: 'https://www.seminolecountyfl.gov/docs/default-source/pdf/fy26-tentative-budget.pdf',
    pages: [2, 3],
    note: 'Seminole County FY26 tentative budget. The FY26 columns use basis tentative-budget. The FY25 columns are reprinted from this tentative file and are not relabeled as the adoption ordinance. Millage is not USD. Value-of-a-mill lines printed in M units were not converted. Other funds on page 3 were not stored.',
  },
  {
    datasetId: 'seminole-fy2025-budget-amendments',
    fileName: 'seminole-fy25-amendments.pdf',
    sourceUrl: 'https://www.seminolecountyfl.gov/docs/default-source/pdf/fy2024_25_budget_with_amendments-123125-ada.pdf',
    pages: [1],
    note: 'Seminole County FY2025 budget with amendments, General Fund 00100 sources total only. Parentheses stay on the stored literal. Uses and the other source lines on the page were not stored. No vendor payment was created.',
  },
] as const;

const PROBES = [
  { url: 'https://flauditor.gov/', jurisdictionId: 'us-fl', label: 'Florida Auditor General' },
  { url: 'https://www.myfloridacfo.com/division/aa/reports', jurisdictionId: 'us-fl', label: 'Florida CFO agency reports' },
  { url: 'https://facts.fldfs.com/', jurisdictionId: 'us-fl', label: 'Florida FACTS' },
  { url: 'https://logerx.myfloridacfo.gov/LogerX/PublicReportsMenu', jurisdictionId: 'us-fl', label: 'LogerX public reports menu' },
  { url: 'https://sanfordfl.gov/government/departments/financial-services/', jurisdictionId: 'us-fl-sanford', label: 'Sanford financial services page' },
  { url: 'https://www.seminolecountyfl.gov/departments-services/county-managers-office/finance/', jurisdictionId: 'us-fl-seminole-county', label: 'Seminole finance page' },
];

type Probe = { url: string; jurisdictionId: string; label: string; status: string; classification: string };

async function main(): Promise<void> {
  const identities = budgetIdentityChecks();
  if (identities.some((check) => !check.holds)) throw new Error('budget identity check failed before import');
  if (!existsSync(PYTHON)) throw new Error('pdf extractor is not available');
  const prepared = DOCUMENTS.map((document) => prepare(document));
  const url = readFileSync('/tmp/vfl-writer.url', 'utf8').trim();
  const pool = new pg.Pool({ connectionString: url });
  pool.on('error', () => undefined);
  const results: { datasetId: string; status: string; facts: number; sha256: string; bytes: number }[] = [];
  try {
    for (const item of prepared) {
      const existing = await pool.query('SELECT 1 FROM observations WHERE content_sha256 = $1', [item.sha256]);
      if ((existing.rowCount ?? 0) > 0) {
        results.push({ datasetId: item.datasetId, status: 'unchanged', facts: item.facts.length, sha256: item.sha256, bytes: item.bytes.length });
        console.log(`unchanged ${item.datasetId}`);
        continue;
      }
      const stored = await storeObservation(pool, {
        datasetId: item.datasetId,
        sourceUrl: item.sourceUrl,
        retrievedAt: new Date().toISOString(),
        parser: 'vfl-budget-pdf-1',
        mediaType: 'application/pdf',
        bytes: item.bytes,
        document: { fileName: item.fileName, pages: item.pages, identities },
        facts: item.facts,
        edges: [],
        comparisons: [],
        coverage: [{
          id: 'pending',
          jurisdictionId: item.jurisdictionId,
          datasetId: item.datasetId,
          note: item.note,
          fetchedCount: item.facts.length,
          totalCount: null,
          omittedCount: 0,
        }],
        complete: false,
        keyPrefix: null,
      });
      results.push({ datasetId: item.datasetId, status: stored.status, facts: item.facts.length, sha256: item.sha256, bytes: item.bytes.length });
      console.log(`${stored.status} ${item.datasetId} facts ${item.facts.length}`);
    }
    const probes = await probeSources();
    const probeBytes = utf8ToBytes(canonicalJson({ probes: probes.map(({ url, status, classification }) => ({ classification, status, url })) }));
    const probeHash = sha256Hex(probeBytes);
    const probeExisting = await pool.query('SELECT 1 FROM observations WHERE content_sha256 = $1', [probeHash]);
    let probeStatus = 'unchanged';
    if ((probeExisting.rowCount ?? 0) === 0) {
      const stored = await storeObservation(pool, {
        datasetId: 'phase3-source-gaps',
        sourceUrl: PROBES[0]!.url,
        retrievedAt: new Date().toISOString(),
        parser: 'vfl-probe-2',
        mediaType: 'application/json',
        bytes: probeBytes,
        document: { probes },
        facts: [],
        edges: [],
        comparisons: [],
        coverage: probes.map((probe) => ({
          id: 'pending',
          jurisdictionId: probe.jurisdictionId,
          datasetId: 'phase3-source-gaps',
          note: `${probe.label} ${probe.url} status ${probe.status}, classification ${probe.classification}. No financial fact was created from this response. Audited statement lines, Florida statewide reporting, and procurement records remain a gap until a structured file is admitted.`,
          fetchedCount: 0,
          totalCount: null,
          omittedCount: 0,
        })),
        complete: false,
        keyPrefix: null,
      });
      probeStatus = stored.status;
    }
    console.log(`${probeStatus} phase3-source-gaps`);
    const counts = await pool.query<{ facts: number; leaves: number }>('SELECT (SELECT count(*)::int FROM facts) AS facts, (SELECT count(*)::int FROM ledger_leaves) AS leaves');
    const report = {
      generatedAt: new Date().toISOString(),
      identities,
      documents: results,
      probes,
      facts: counts.rows[0]?.facts ?? null,
      leaves: counts.rows[0]?.leaves ?? null,
      note: 'PDF bytes are not committed. Parenthetical literals were not rewritten. Millage was not stored as USD. Millions were not stored as cents. No budget-to-actual edge was created. No vendor payment was invented.',
    };
    writeFileSync('evidence/phase3/budget-import.json', `${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await pool.end();
  }
}

function prepare(document: typeof DOCUMENTS[number]) {
  const path = `${PDF_DIR}/${document.fileName}`;
  const bytes = new Uint8Array(readFileSync(path));
  const sha256 = sha256Hex(bytes);
  const pages = extract(path, document.pages).map((page): BudgetPage => ({ fileName: document.fileName, page: page.page, text: page.text }));
  const lines = BUDGET_LINES.filter((line) => line.fileName === document.fileName);
  const facts = budgetFacts(lines, pages, sha256);
  if (facts.length !== lines.length) throw new Error(`${document.datasetId} fact count drifted`);
  if (document.fileName === 'seminole-fy26-tentative.pdf' && facts.some((fact) => fact.basis === 'adopted-budget')) {
    throw new Error('tentative file was labeled adopted-budget');
  }
  return { ...document, bytes, sha256, facts, jurisdictionId: lines[0]!.jurisdictionId };
}

function extract(path: string, pages: readonly number[]): { page: number; text: string }[] {
  const result = spawnSync(PYTHON, ['-c', EXTRACT, path, ...pages.map(String)], { encoding: 'utf8', maxBuffer: 8_000_000 });
  if (result.status !== 0) throw new Error(`pdf text extraction failed for ${path}`);
  const parsed = JSON.parse(result.stdout) as { page: number; text: string }[];
  if (parsed.length !== pages.length) throw new Error('pdf extractor returned the wrong pages');
  return parsed;
}

async function probeSources(): Promise<Probe[]> {
  const probes: Probe[] = [];
  for (const probe of PROBES) {
    try {
      const response = await fetch(probe.url, { headers: { 'user-agent': 'verifiable-fiscal-ledger' }, signal: AbortSignal.timeout(20000), redirect: 'follow' });
      await response.body?.cancel();
      const type = response.headers.get('content-type') ?? '';
      probes.push({ ...probe, status: String(response.status), classification: classify(response.status, type) });
    } catch {
      probes.push({ ...probe, status: 'unavailable', classification: 'unavailable' });
    }
  }
  return probes;
}

function classify(status: number, contentType: string): string {
  if (status >= 400) return 'unavailable';
  if (contentType.includes('html')) return 'html-landing-not-a-dataset';
  if (contentType.includes('pdf') || contentType.includes('spreadsheet') || contentType.includes('json')) return 'structured-file-not-parsed-this-pass';
  return 'unclassified-response-not-stored-as-facts';
}

const EXTRACT = `
import json, sys
from pypdf import PdfReader
path, pages = sys.argv[1], [int(value) for value in sys.argv[2:]]
reader = PdfReader(path)
json.dump([{"page": page, "text": reader.pages[page - 1].extract_text() or ""} for page in pages], sys.stdout)
`;

const startedDirectly = process.argv[1]?.endsWith('import-budgets.ts') || process.argv[1]?.endsWith('import-budgets.js');
if (startedDirectly) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'budget import failed');
    process.exit(1);
  });
}
