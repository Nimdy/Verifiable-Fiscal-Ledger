# ADR 0005 — Qualification does not destroy operational data

Date: 2026-12-03. Status: accepted.

The operational PostgreSQL container is exactly `vfl-postgres`, bound to `127.0.0.1:5436`. Routine tests and restore checks use containers whose names start with `vfl-disposable-`. A name that is the operational container, or that merely contains it, is refused before any Docker removal.

`qualify:phase2` no longer removes `vfl-postgres` or rewrites its password file. The historical qualification that loaded the 44,511 facts is not repeated against that container. A custom-format dump of that dataset is gitignored. Restore is qualified on a disposable container and then that container is removed. The script fails if the operational container is not still running.

A failed synchronization records a disposition. It does not delete facts and it does not withdraw keys. An unchanged artifact does not insert a second execution of the same literal.

This decision does not certify the host, the roles, or the publisher's accounts. It keeps one populated local database available while qualification continues.
