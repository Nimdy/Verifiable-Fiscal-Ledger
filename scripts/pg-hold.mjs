import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.VFL_WRITER_URL });
await client.connect();
await client.query('BEGIN');
await client.query(
  `INSERT INTO journals (id, ledger_id, body_sha256, canonical, proposal_sig, proposal_pub, acceptance_sig, acceptance_pub)
   VALUES ('killed-row', 'pg-lab', $1, '{}', $2, $3, $2, $3)`,
  ['ab'.repeat(32), 'cd'.repeat(64), 'ef'.repeat(32)],
);
console.log('HOLDING');
await new Promise(() => {});
