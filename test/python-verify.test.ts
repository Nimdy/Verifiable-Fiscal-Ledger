import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildHarbor } from '../src/harbor.ts';

const python = 'verifier/.venv/bin/python';

test('the python verifier accepts a fresh bundle and rejects a changed leaf', () => {
  const harbor = buildHarbor();
  const bundle = {
    schema: 'vfl-evidence-bundle-v1',
    ledgerId: harbor.ledgerId,
    leaves: harbor.log.leaves.map((leaf) => Buffer.from(leaf).toString('hex')),
    checkpoint: harbor.final.checkpoint,
    witness: harbor.final.witness,
    earlier: harbor.early,
  };
  const dir = mkdtempSync(join(tmpdir(), 'vfl-bundle-'));
  const valid = join(dir, 'valid.json');
  writeFileSync(valid, JSON.stringify(bundle));
  const ok = spawnSync(python, ['verifier/vfl_verify.py', valid], { encoding: 'utf8' });
  assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`);
  assert.match(ok.stdout, /verified/);
  const broken = structuredClone(bundle);
  broken.leaves[0] = Buffer.from('changed-leaf').toString('hex');
  const invalid = join(dir, 'invalid.json');
  writeFileSync(invalid, JSON.stringify(broken));
  const rejected = spawnSync(python, ['verifier/vfl_verify.py', invalid], { encoding: 'utf8' });
  assert.equal(rejected.status, 1, rejected.stdout);
  assert.match(rejected.stdout, /rejected/);
  console.log('python verifier qualification passed');
});
