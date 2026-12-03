// Build identity reported by the public process. The revision is supplied by the
// start command from git. A missing revision stays unidentified. This module
// does not read a signing key.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageVersion = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../package.json'), 'utf8')).version as string;

export type RuntimeIdentity = {
  packageVersion: string;
  revision: string;
  revisionSource: 'VFL_REVISION' | 'unidentified';
};

export function runtimeIdentity(env: NodeJS.ProcessEnv = process.env): RuntimeIdentity {
  const revision = env.VFL_REVISION ?? '';
  if (!/^[0-9a-f]{40}$/.test(revision)) {
    return { packageVersion, revision: 'unidentified', revisionSource: 'unidentified' };
  }
  return { packageVersion, revision, revisionSource: 'VFL_REVISION' };
}
