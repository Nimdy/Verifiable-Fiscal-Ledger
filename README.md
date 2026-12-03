# ZeroBandwidth Verifiable Governance

## Follow the money

**Verify the vote. Follow the money. Verify the evidence.**

Verifiable Fiscal Ledger is the public-finance application in ZeroBandwidth Verifiable Governance. It shows financial figures that were stored from publisher files, the source each figure came from, and a check you can repeat. It does not move money, collect taxes, or certify a government.

The voting application is a separate repository, [Verifiable Voting Platform](https://github.com/Nimdy/Verifiable-Voting-Platform). A proposed public entry point for both lives locally as `Verifiable-Governance` and is not published.

![Home: follow the money](evidence/acceptance/screenshots/reconcile-1440x900-overview.png)

## What you can do

- Ask where a government reported money coming from, and where it reported money going.
- Open the stored fact, the source observation, and the comparison rule behind an alert.
- See coverage gaps instead of invented totals.
- Check whether a row sits inside a signed prefix, and read authenticity, authorization, witness, and completeness as separate statements.

## What a check can and cannot establish

A check can show membership in a stored prefix, whether an ed25519 signature matches that prefix and the ledger name `observer-us`, whether a second key witnessed it, and how much of the loaded log the prefix covers.

A check cannot show that the publisher was right, that the signer was authorized, or that the ledger is complete. No stored policy grants `sign-checkpoint` or `witness-checkpoint` on `observer-us`. The retained prefix of 44,511 leaves is unwitnessed. Six later prefixes are witnessed by a different key and are not separately anchored. `chainRequired` is false. A discrepancy is not a fraud finding. Harbor City is synthetic. There is no account-level budget-to-actual comparison: EDR workbook actuals and the PDF lines do not share an account-level key.

`refinesImplementation` is false. Riemann research is not a demonstrated improvement to encryption. The Lean model does not prove this TypeScript.

## Quick start

File mode serves the synthetic Harbor City example and does not open PostgreSQL or a signing key.

```bash
cd /path/to/Verifiable-Fiscal-Ledger
npm install
npm start
```

Open `http://127.0.0.1:8890/`. The public process refuses `VFL_SIGNING_KEY` and `VFL_WRITER_URL`.

The qualified government records are a local PostgreSQL database. They are not started by the command above. See [docs/public/DEMO.md](docs/public/DEMO.md) and [docs/OPERATOR.md](docs/OPERATOR.md). Do not point a public demo at an operational database that holds credentials.

## Documentation

| Read this | For |
| --- | --- |
| [docs/README.md](docs/README.md) | Map of the documentation |
| [docs/public/USER_GUIDE.md](docs/public/USER_GUIDE.md) | How to explore and verify |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the ledger is built |
| [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) | What the design resists |
| [docs/security/CHECKPOINT_AUTHORIZATION.md](docs/security/CHECKPOINT_AUTHORIZATION.md) | Signer and witness authorization, as stored |
| [docs/LICENSING.md](docs/LICENSING.md) | License recommendation. No license has been selected |
| [evidence/acceptance/QUALIFICATION.md](evidence/acceptance/QUALIFICATION.md) | Product qualification and its limits |

Historical engineering records stay in `docs/engineering/`. They are not the public guide.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security reports go to [SECURITY.md](SECURITY.md), not a public issue.

## License

`UNLICENSED`. The owner has not selected a public license. Do not treat this repository as open source until a `LICENSE` file is added.
