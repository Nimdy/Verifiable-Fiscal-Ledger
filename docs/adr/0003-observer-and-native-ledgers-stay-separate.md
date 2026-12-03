# ADR 0003 — Observer facts and native journals stay separate

Date: 2026-12-03. Status: accepted.

Observer imports are read-only with respect to government systems. They do not become balanced journals. Native Harbor entries are synthetic and labeled as such. PostgreSQL stores both. The public reader may display stored observer facts beside Harbor. Harbor figures remain the in-memory scenario. The `operator-lab` journals are a separate synthetic ledger and are labeled that way. A pooled receipt total is not an edge to an award.

A platform content hash records what this process fetched. It is not a government signature.
