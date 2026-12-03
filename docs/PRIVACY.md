# Privacy

The public store is for public financial records and explicitly synthetic data.

Before bytes are written to `data/artifacts` or `evidence/public-sources`, `publicationClass` scans the text. A US Social Security number pattern, a PEM private-key banner, or the phrases "routing number" or "account number" together with an 8–17 digit run marks the artifact restricted. Restricted bytes are not written. The observation id is still the SHA-256 of the original bytes. That hash does not make the bytes anonymous, and it is not published as a substitute document.

The ingesters do not request individual tax returns, bank files, or authenticated government sessions. Florida pages that did not offer an unauthenticated bulk file were saved as HTML observations with zero facts.

Harbor City names, vendors, and amounts are fictional and are labeled synthetic. Simulated settlement does not transmit funds and does not create a cryptocurrency.

Research workers do not receive operational signing keys. Experiments in this tree use fixed public fixtures. Their randomness is not an input to `src/sign.ts`.

No personal data is placed on a blockchain. No chain adapter exists.

This policy is not a legal determination that any particular government dataset is public in every jurisdiction. The operator must apply the source's own terms before publishing an artifact.
