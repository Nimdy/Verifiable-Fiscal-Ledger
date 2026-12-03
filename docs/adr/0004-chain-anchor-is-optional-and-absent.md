# ADR 0004 — A chain anchor is optional and is not implemented

Date: 2026-12-03. Status: accepted.

Ordinary ingestion, accounting, browsing, and offline verification do not call a blockchain. This workstation had no `anvil`, `geth`, or Hardhat binary and no cached chain image. No anchor file was added to simulate a chain. No token and no private financial record is published on a chain because there is no chain adapter.

Witness checks in this repository are local signature and Merkle checks. They do not detect equivocation against a witness this host does not run.
