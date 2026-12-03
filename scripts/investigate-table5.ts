// Read-only investigation of stored Table 5 partition lines.
// Literals are not updated. Findings are not labeled as fraud.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { explainOutlayPartition } from '../src/investigate.ts';
import type { ExplorerFact } from '../src/semantics.ts';

const url = readFileSync('/tmp/vfl-reader.url', 'utf8').trim();
const pool = new pg.Pool({ connectionString: url });
pool.on('error', () => undefined);
const facts = await pool.query<{ document: string }>("SELECT document FROM facts WHERE series = 'fytd:net-outlay:t5'");
const comparisons = await pool.query<{ period: string; status: string; note: string }>(
  "SELECT period, status, note FROM comparisons WHERE right_label = 'Total Outlays' ORDER BY period",
);
const parsed = facts.rows.map((row) => JSON.parse(row.document) as ExplorerFact);
const periods = [...new Set(parsed.map((fact) => fact.period).filter((period): period is string => Boolean(period)))].sort();
const findings = periods.map((period) => {
  const finding = explainOutlayPartition(parsed, period, 'fytd:net-outlay:t5');
  const match = finding.pairs.find((pair) => pair.matchesTotal);
  const independent = match ? BigInt(minor(match.onLiteral)) + BigInt(minor(match.offLiteral)) === BigInt(minor(finding.totalLiteral ?? '0')) : false;
  const stored = comparisons.rows.filter((row) => row.period === period);
  return {
    period,
    classification: finding.classification,
    totalLiteral: finding.totalLiteral,
    totalLine: finding.totalLine,
    reproducingPair: match ?? null,
    pairCount: finding.pairs.length,
    matchingPairs: finding.pairs.filter((pair) => pair.matchesTotal).length,
    independentAgrees: independent,
    storedComparisonStatus: stored.map((row) => row.status),
    note: finding.note,
    literalsUnchanged: true,
    fraudLabel: false,
  };
});
const counts: Record<string, number> = {};
for (const finding of findings) counts[finding.classification] = (counts[finding.classification] ?? 0) + 1;
mkdirSync('evidence/phase3', { recursive: true });
writeFileSync('evidence/phase3/table5-investigation.json', JSON.stringify({
  generatedAt: new Date().toISOString(),
  series: 'fytd:net-outlay:t5',
  periods: findings.length,
  counts,
  discrepancyPeriodsStored: comparisons.rows.filter((row) => row.status === 'discrepancy').map((row) => row.period),
  findings,
}, null, 2));
console.log(`table5 periods ${findings.length} ${JSON.stringify(counts)}`);
await pool.end();
if (findings.some((finding) => finding.matchingPairs === 1 && !finding.independentAgrees)) process.exitCode = 1;

function minor(literal: string): string {
  const negative = literal.startsWith('-');
  const [whole, fraction = ''] = (negative ? literal.slice(1) : literal).split('.');
  return `${negative ? '-' : ''}${whole}${fraction.padEnd(2, '0').slice(0, 2)}`;
}
