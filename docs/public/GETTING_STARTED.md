# Getting started

You need Node.js 22. From the repository root:

```bash
npm install
npm test
npm start
```

`npm start` binds `127.0.0.1:8890` in file mode unless `VFL_READER_URL` is set. File mode shows synthetic Harbor City. It does not open the operational database and it does not load a signing key.

`npm test` can rewrite `evidence/research/H-PQ-CHECKPOINT.json`. Restore that file with git if you did not mean to change the research timing note.

To read the qualified government records, an operator starts the public reader with the read-only role. That procedure is in [../OPERATOR.md](../OPERATOR.md). A public demonstration must not use the operator URL or a signing key. See [DEMO.md](DEMO.md).
