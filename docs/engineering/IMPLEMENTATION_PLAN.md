# Implementation plan

The acceptance criteria are the ones in the master directive and in `implementation-plan.json`. They were written down after the first qualification attempts had already started. They were not weakened to match a failure. Fixes changed the code: Treasury metadata is not parsed as money, the writer does not receive `UPDATE` in order to lock a table, the Python Merkle helper does not hash a digest twice, and idle PostgreSQL disconnects during restart do not fail the test.

Status values mean:

- `qualified` — the cited command passed for the cited behavior.
- `partial` — the behavior exists and is limited in the way the evidence says.
- `not-started` — no implementation was added.
- `measured` — a number was recorded and the method was not activated.
- `unsupported` — the hypothesis was run and rejected.

`docs/engineering/CLOSURE.md` is a record of that evidence. It is not an audit, a legal certification, a government adoption, or a production security certification.

Phase II records a bounded real-data qualification in `evidence/phase2/qualification.json`. A `qualified` row means the cited local command passed for the cited behavior. It does not mean the full historical corpus was ingested, and it does not mean `refinesImplementation` became true.

Phase III keeps that boundary. Isolated qualification, the Table 5 investigation, governed sync for Treasury tables 2 and 6, the printed local budget lines, and the PostgreSQL browser pass are recorded in `docs/engineering/CLOSURE.md` and `evidence/phase3/`. They do not certify the ledger and they do not claim nationwide coverage.
