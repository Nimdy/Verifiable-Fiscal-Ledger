# ADR 0003 — Observer facts and native journals stay separate

Date: 2026-12-03. Status: accepted.

Observer imports are read-only with respect to government systems. They do not become balanced journals. Native Harbor entries are synthetic and labeled as such. PostgreSQL stores signed native journals for the persistence qualification. The public HTTP process does not open that database, so the browser's Harbor figures are the in-memory scenario, not the `pg-lab` rows.

A platform content hash records what this process fetched. It is not a government signature.
