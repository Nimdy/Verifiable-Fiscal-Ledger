import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const lake = `${process.env.HOME}/.elan/bin/lake`;

test('the abstract Lean model builds and invalid fixtures are rejected', () => {
  const build = spawnSync(lake, ['build'], { cwd: 'formal', encoding: 'utf8', timeout: 180000 });
  assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`);
  const claims = JSON.parse(readFileSync('formal/claims.json', 'utf8')) as { refinesImplementation: boolean };
  assert.equal(claims.refinesImplementation, false);
  for (const file of ['formal/VflFoundations/Balance.lean', 'formal/VflFoundations/Acceptance.lean']) {
    assert.equal(/\bsorry\b|\badmit\b/.test(readFileSync(file, 'utf8')), false);
  }
  assert.equal(checked('fixtures/SorryHole.lean'), false);
  assert.equal(checked('fixtures/TrueHole.lean'), false);
  assert.equal(checked('fixtures/OneEqTwo.lean'), false);
  assert.match(readFileSync('test/core.test.ts', 'utf8'), /balanceOf\(postings, 'expense', 'debit'\)\?\.minor, '0'/);
  assert.match(readFileSync('formal/VflFoundations/Balance.lean', 'utf8'), /theorem monthly_not_fytd/);
  assert.match(readFileSync('formal/VflFoundations/Balance.lean', 'utf8'), /theorem correction_restores/);
  assert.match(readFileSync('test/phase2.test.ts', 'utf8'), /monthly_not_fytd/);
  assert.match(readFileSync('test/phase3.test.ts', 'utf8'), /correctionRestores/);
  console.log('formal qualification passed');
});

function checked(relative: string): boolean {
  const text = readFileSync(`formal/${relative}`, 'utf8');
  if (/\bsorry\b/.test(text) || /\badmit\b/.test(text)) return false;
  if (/theorem\s+\w+\s*:\s*True\b/.test(text)) return false;
  const run = spawnSync(lake, ['env', 'lean', relative], { cwd: 'formal', encoding: 'utf8' });
  return run.status === 0;
}
