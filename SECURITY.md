# Security policy

This program stores public financial records and signatures over those records. Report a vulnerability privately through a [GitHub Security Advisory](https://github.com/Nimdy/Verifiable-Fiscal-Ledger/security/advisories/new). Do not open a public issue for a signing bug, an inclusion bug, a way to write the public reader, or a leaked credential.

## Current limits, stated on purpose

- The public reader binds to loopback unless an operator changes that for a reviewed demo. It refuses a signing key and a writer URL.
- Signer authorization for the operational `observer-us` checkpoints is not established. See [docs/security/CHECKPOINT_AUTHORIZATION.md](docs/security/CHECKPOINT_AUTHORIZATION.md).
- The retained prefix is unwitnessed. Later witnesses were produced on this workstation. That is not a separate-machine witness.
- Chain anchors are optional. `chainRequired` is false. An anchor is not completeness.
- A discrepancy or an alert is not a fraud finding.
- Harbor City is synthetic.
- The formal model does not prove the TypeScript. `refinesImplementation` is false.
- This is not an audit certification, a payment system, or a government adoption.

## Out of scope for a surprise publication

Operational dumps, database URLs, and private keys are not part of the product. Finding them on a development machine is not a vulnerability in the public design. Publishing them would be.
