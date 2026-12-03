// Public read process. It does not load a signing key and it does not accept a writer credential.
// A read-only database role may be opened. Review notes are local annotations.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { demonstrate } from './adversary.ts';
import { prefixExtends, rootOf } from './continuity.ts';
import { runtimeIdentity } from './runtime-identity.ts';
import { exploreAward, exploreFact } from './explore-render.ts';
import { buildAlerts, outlayFindings } from './monitoring.ts';
import { observerBundle } from './observer-evidence.ts';
import { loadExplorer } from './operations-db.ts';
import { renderPage, researchDispositions } from './render.ts';
import { loadSnapshot, type PublicSnapshot, type Review } from './snapshot.ts';

export type AppState = {
  snapshot: PublicSnapshot;
  signerKeyLoaded: false;
  databaseOpenedByPublicProcess: boolean;
  databaseRole: 'none' | 'reader';
};

export function createState(dataDir: string): AppState {
  if (process.env.VFL_SIGNING_KEY) throw new Error('the public server refuses a signing key');
  if (process.env.VFL_WRITER_URL) throw new Error('the public server refuses a writer credential');
  const reader = process.env.VFL_READER_URL ?? '';
  if (reader && /\/\/(?:vfl_writer|vfl):/i.test(reader)) throw new Error('the public server refuses a writer credential');
  return { snapshot: loadSnapshot(dataDir), signerKeyLoaded: false, databaseOpenedByPublicProcess: false, databaseRole: 'none' };
}

export async function startServer(port: number, dataDir = process.env.VFL_DATA ?? 'data'): Promise<{ port: number; close: () => Promise<void> }> {
  const state = createState(dataDir);
  let pool: pg.Pool | undefined;
  if (process.env.VFL_READER_URL) {
    pool = new pg.Pool({ connectionString: process.env.VFL_READER_URL });
    pool.on('error', () => undefined);
    state.snapshot.explorer = await loadExplorer(pool);
    state.databaseOpenedByPublicProcess = true;
    state.databaseRole = 'reader';
  }
  const server = createServer((request, response) => {
    try {
      handle(state, request, response);
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'render failed');
      if (!response.headersSent) send(response, 500, 'text/plain', 'This page could not be rendered.');
    }
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('no listening port'));
        return;
      }
      resolve({
        port: address.port,
        close: async () => {
          await pool?.end();
          await new Promise<void>((done, error) => server.close((cause) => (cause ? error(cause) : done())));
        },
      });
    });
  });
}

export function handle(state: AppState, request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (request.method === 'POST' && url.pathname === '/api/reviews') {
    readBody(request).then((body) => {
      const review = reviewFrom(body, request.headers['content-type'] ?? '');
      if (!review) {
        send(response, 400, 'application/json', JSON.stringify({ error: 'a review note needs an anomaly id and an explanation' }));
        return;
      }
      state.snapshot.reviews.push(review);
      if ((request.headers['content-type'] ?? '').includes('application/json')) {
        send(response, 201, 'application/json', JSON.stringify(review));
        return;
      }
      response.writeHead(303, { location: '/reconciliation?review=recorded', 'cache-control': 'no-store' });
      response.end();
    }).catch(() => send(response, 400, 'application/json', JSON.stringify({ error: 'unreadable body' })));
    return;
  }
  if (url.pathname === '/favicon.ico') {
    response.writeHead(204, { 'cache-control': 'no-store' });
    response.end();
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    send(response, 405, 'text/plain', 'method not allowed');
    return;
  }
  if (url.pathname === '/api/health') {
    const identity = runtimeIdentity();
    send(response, 200, 'application/json', JSON.stringify({
      ok: true,
      bind: '127.0.0.1',
      signerKeyLoaded: state.signerKeyLoaded,
      databaseOpenedByPublicProcess: state.databaseOpenedByPublicProcess,
      databaseRole: state.databaseRole,
      writerCredentialPresent: false,
      databaseUrlPresent: Boolean(process.env.VFL_DATABASE_URL),
      chainRequired: false,
      packageVersion: identity.packageVersion,
      revision: identity.revision,
      revisionSource: identity.revisionSource,
    }));
    return;
  }
  if (url.pathname === '/api/adversary') {
    send(response, 200, 'application/json', JSON.stringify(demonstrate(url.searchParams.get('kind') ?? '')));
    return;
  }
  if (url.pathname === '/api/evidence') {
    if (url.searchParams.get('profile') === 'observer') {
      if (!state.snapshot.explorer) {
        send(response, 404, 'application/json', JSON.stringify({ error: 'no reader snapshot is loaded' }));
        return;
      }
      send(response, 200, 'application/json', JSON.stringify(observerBundle(state.snapshot.explorer).bundle));
      return;
    }
    send(response, 200, 'application/json', JSON.stringify(evidenceBundle(state.snapshot)));
    return;
  }
  if (url.pathname === '/api/lab') {
    send(response, 200, 'application/json', JSON.stringify(labDispositions()));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    send(response, 200, 'application/json', JSON.stringify(apiPayload(url.pathname, state.snapshot, url.searchParams)));
    return;
  }
  if (url.pathname.startsWith('/facts/') && state.snapshot.explorer) {
    const id = decodeURIComponent(url.pathname.slice('/facts/'.length));
    const html = renderPage('/verification', state.snapshot, url.searchParams).replace('<h1>Verification</h1>', exploreFact(state.snapshot.explorer, id));
    send(response, 200, 'text/html; charset=utf-8', html);
    return;
  }
  if (url.pathname.startsWith('/awards/') && state.snapshot.explorer) {
    const id = decodeURIComponent(url.pathname.slice('/awards/'.length));
    const html = renderPage('/contracts', state.snapshot, url.searchParams).replace('<h1>Contracts and procurement</h1>', exploreAward(state.snapshot.explorer, id));
    send(response, 200, 'text/html; charset=utf-8', html);
    return;
  }
  if (url.pathname.startsWith('/sources/') && url.pathname.length > '/sources/'.length) {
    const id = decodeURIComponent(url.pathname.slice('/sources/'.length));
    const observation = state.snapshot.observations.find((row) => row.id === id);
    const stored = state.snapshot.explorer?.sourceObservations?.find((row) => row.id === id);
    const detail = observation
      ? `<h1>Observation ${escape(id)}</h1><pre>${escape(JSON.stringify(observation, null, 2))}</pre>`
      : stored
        ? `<h1>Observation ${escape(stored.id)}</h1><table><caption>Stored source observation</caption><tr><th scope="row">Dataset</th><td>${escape(stored.datasetId)}</td></tr><tr><th scope="row">Source</th><td>${escape(stored.sourceUrl)}</td></tr><tr><th scope="row">Content SHA-256</th><td>${escape(stored.contentSha256)}</td></tr><tr><th scope="row">Retrieved</th><td>${escape(stored.retrievedAt)}</td></tr></table><p>This is the stored source observation. It is not a financial fact and it is not a finding.</p>`
        : '';
    const html = detail
      ? renderPage('/sources', state.snapshot, url.searchParams).replace('<h1>Data sources</h1>', `${detail}<h1>Data sources</h1>`)
      : renderPage('/missing', state.snapshot, url.searchParams);
    send(response, detail ? 200 : 404, 'text/html; charset=utf-8', html);
    return;
  }
  const known = ['/', '/jurisdictions', '/flows', '/revenue', '/budgets', '/contracts', '/expenditures', '/vendors', '/reconciliation', '/investigation', '/monitoring', '/changes', '/verification', '/sources', '/lab', '/adversary', '/system'];
  if (!known.includes(url.pathname)) {
    send(response, 404, 'text/html; charset=utf-8', renderPage('/missing', state.snapshot, url.searchParams));
    return;
  }
  send(response, 200, 'text/html; charset=utf-8', renderPage(url.pathname, state.snapshot, url.searchParams));
}

function observerApi(pathname: string, snapshot: PublicSnapshot): unknown {
  const view = snapshot.explorer;
  if (!view) return { persistence: 'file', note: 'No PostgreSQL reader is connected.' };
  if (pathname === '/api/monitoring') return { alerts: buildAlerts(view), syncRuns: view.syncRuns ?? [], chainRequired: false };
  if (pathname === '/api/changes') return { changes: view.changes ?? [], note: 'A revision is not a second execution. The effective period is not the observation time.' };
  if (pathname === '/api/investigation') return { findings: outlayFindings(view.facts).filter((finding) => finding.classification !== 'explained'), comparisons: view.comparisons.filter((row) => row.status === 'discrepancy') };
  const leaves = view.leafCanonicals ?? [];
  const retained = view.checkpoint;
  const size = retained?.size ?? 0;
  const prefix = leaves.slice(0, size);
  const signedThrough = Math.max(0, ...(view.checkpoints ?? []).map((row) => row.size));
  const witnessedThrough = Math.max(0, ...(view.witnesses ?? []).map((row) => row.size));
  return {
    chainRequired: false,
    retainedRoot: retained?.root ?? null,
    retainedSize: retained?.size ?? null,
    signedThrough,
    witnessedThrough,
    checkpointCount: view.checkpoints?.length ?? (retained ? 1 : 0),
    leafCount: leaves.length,
    prefixMatches: retained ? rootOf(prefix) === retained.root : false,
    extended: retained && leaves.length >= size && size > 0 ? prefixExtends(prefix, leaves.slice(size)) : false,
    anchorNote: 'An anchor commits to bytes under the stated chain assumptions. It does not establish completeness or correctness of the publisher accounts.',
  };
}

function apiPayload(pathname: string, snapshot: PublicSnapshot, query: URLSearchParams): unknown {
  const limit = Math.min(Number(query.get('limit') ?? '50') || 50, 100);
  if (pathname === '/api/jurisdictions') {
    const fileIds = [...new Set(snapshot.facts.map((fact) => fact.jurisdictionId))];
    const stored = snapshot.explorer ? [...new Set(snapshot.explorer.facts.map((fact) => fact.jurisdictionId))].sort() : [];
    const jurisdictions = ['harbor-city', ...fileIds.filter((id) => id !== 'harbor-city'), ...stored.filter((id) => id !== 'harbor-city' && !fileIds.includes(id))];
    return { jurisdictions, synthetic: ['harbor-city'], stored, note: 'harbor-city is the synthetic ledger. stored lists jurisdictions in the connected reader. They are not added together.' };
  }
  if (pathname === '/api/sources') return { observations: snapshot.observations.slice(0, limit), rejectedFiles: snapshot.rejectedFiles };
  if (pathname === '/api/expenditures') return { journals: snapshot.harbor.book.asOf('9999-12-31', '9999-12-31').slice(0, limit).map((row) => row.entry) };
  if (pathname === '/api/relationships') return { edges: snapshot.harbor.edges.slice(0, limit), label: snapshot.harbor.label };
  if (pathname === '/api/reconciliation') return { comparisons: snapshot.harbor.comparisons, anomalies: snapshot.harbor.anomalies, reviews: snapshot.reviews };
  if (pathname === '/api/checkpoints') return {
    early: snapshot.harbor.early.checkpoint,
    final: snapshot.harbor.final.checkpoint,
    synthetic: true,
    observer: snapshot.explorer?.checkpoints ?? [],
    note: 'early and final are the synthetic Harbor checkpoints. observer lists signed prefixes of the public log. A Harbor checkpoint is not a government record.',
  };
  if (pathname === '/api/monitoring' || pathname === '/api/changes' || pathname === '/api/investigation' || pathname === '/api/continuity') {
    return observerApi(pathname, snapshot);
  }
  return { path: pathname, observerFacts: snapshot.facts.slice(0, limit).length, synthetic: true };
}

function evidenceBundle(snapshot: PublicSnapshot): unknown {
  return {
    schema: 'vfl-evidence-bundle-v1',
    ledgerId: snapshot.harbor.ledgerId,
    label: snapshot.harbor.label,
    leaves: snapshot.harbor.log.leaves.map((leaf) => Buffer.from(leaf).toString('hex')),
    checkpoint: snapshot.harbor.final.checkpoint,
    witness: snapshot.harbor.final.witness,
    earlier: snapshot.harbor.early,
  };
}

function labDispositions(): unknown {
  const dispositions = researchDispositions();
  if (dispositions.length === 0) return { loaded: false, dispositions, note: 'no research evidence files are present' };
  return { loaded: true, dispositions };
}

function reviewFrom(body: string, contentType: string): Review | null {
  let anomalyId = '';
  let explanation = '';
  let determination = '';
  if (contentType.includes('application/json')) {
    const parsed = JSON.parse(body) as { anomalyId?: string; explanation?: string; determination?: string };
    anomalyId = parsed.anomalyId ?? '';
    explanation = parsed.explanation ?? '';
    determination = parsed.determination ?? '';
  } else {
    const params = new URLSearchParams(body);
    anomalyId = params.get('anomalyId') ?? '';
    explanation = params.get('explanation') ?? '';
    determination = params.get('determination') ?? '';
  }
  if (determination && determination !== 'investigation-lead') return null;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,80}$/.test(anomalyId) || explanation.trim().length < 3) return null;
  return { anomalyId, explanation: explanation.trim(), evidenceIds: [], unresolved: [], determination: 'investigation-lead' };
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 100_000) {
        reject(new Error('body too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function send(response: ServerResponse, status: number, type: string, body: string): void {
  response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  response.end(body);
}

function escape(value: string): string {
  return value.replace(/[&<>]/g, (character) => (character === '&' ? '&amp;' : character === '<' ? '&lt;' : '&gt;'));
}

const startedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (startedDirectly) {
  const port = Number(process.env.VFL_PORT ?? '8890');
  startServer(port).then((server) => {
    const identity = runtimeIdentity();
    console.log(`listening 127.0.0.1:${server.port} signerKeyLoaded=false revision=${identity.revision}`);
  }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'server failed');
    process.exit(1);
  });
}
