# ADR 0004 — A chain anchor is optional and is not load-bearing

Date: 2026-12-03. Status: accepted. The file slug still says "absent" because the baseline decision used that name. This text is the current decision.

Ordinary ingestion, accounting, browsing, and offline verification do not call a blockchain. A chain outage must not block those paths. The public health document sets `chainRequired` to false.

The baseline commits recorded that this workstation had no chain client. That record is historical. A later local experiment used Foundry Anvil 1.10.1 from `/tmp/vfl-foundry`, bound to `127.0.0.1:8547`, chain id `845845`, with the unlocked development account and no real funds. Foundry is not vendored. The adapter in `src/anchor.ts` sends only a public checkpoint commitment.

The transaction input is the UTF-8 string `vfl-anchor-v1|{chainId}|{ledgerId}|{root}` to `0x0000000000000000000000000000000000000001`. `sendCommitment` refuses a chain id that does not match. The qualified root for ledger `observer-us` was `62b4f24a49edc59902893e033295048adfeef522b6c58f031730a883a517d3ba`. The same run stored one confirmed anchor, one duplicate of that root under a different transaction hash, one reorged transaction whose input disappeared after `evm_revert`, and one `rejected-root` for a root that was not the checkpoint. A duplicate is a status. It is not a second Merkle root. Private records, tokens, and real funds are not published.

An anchor does not make the figures true, complete, or legally authorized. It is not a witness on a second machine. Riemann-derived cryptography is not on this path.
