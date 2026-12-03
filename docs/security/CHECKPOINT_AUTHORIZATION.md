# Checkpoint authorization

This note records what the operational database stores. It does not add authority after the fact.

## What verifies

Checkpoint signatures use domain `vfl-ledger-root-v1`. The signed body is the Merkle root. The ledger name on every stored checkpoint is `observer-us`.

The retained checkpoint, size 44,511, root `62b4f24a49edc59902893e033295048adfeef522b6c58f031730a883a517d3ba`, has a signature that verifies. It has no independent witness. A local anchor exists for that root only. Chain connectivity is not required to read the ledger.

Six later prefixes, sizes 46,172 through 52,309, have signatures that verify and witness signatures that verify. The witness public key differs from the signer public key. Those later roots are not separately anchored.

A valid signature proves that the named key signed the named root. It does not prove the accounts are true, complete, or authorized.

## What is not established

`policy_keys` contains two rows, both for ledger `operator-lab`: `propose-journal` and `approve-journal`. No row grants `sign-checkpoint` or `witness-checkpoint` for `observer-us`.

The admission tools checked an in-memory policy before signing. That policy was not written with `storePolicyKey`. This document does not insert one. Retroactive policy rows would invent an authorization the stored ledger does not have.

The public page says authorization is not established. The acceptance matrix leaves that property passed-with-limitation and does not mark authorization passed.

## What a publisher must not do

Do not describe these checkpoints as legally authorized, government-certified, or complete. Do not label the Table 5 mapping defect as fraud. Do not treat the witness as a separate-machine witness. The witness key was available on this workstation.
