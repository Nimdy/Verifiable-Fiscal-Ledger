# Public demonstration

Three different things are easy to confuse. Only the first is safe to expose to an anonymous visitor without a separate review.

## 1. File-mode demonstration

`npm start` with `VFL_READER_URL`, `VFL_SIGNING_KEY`, and `VFL_WRITER_URL` unset. The process shows synthetic Harbor City. It does not open PostgreSQL. This is the default self-hosted demo.

## 1b. Curated public-record snapshot

`demo/public-snapshot/` is a small extract of stored Treasury, USAspending, Sanford, and Seminole County rows. Open `index.html` in a browser. It does not need PostgreSQL, a signing key, or the observer bundle. The figures are the stored literals. The page does not add a signature.

## 2. Read-only government-record reader

An operator may run the public server as `vfl_reader` against a database that contains only a reviewed snapshot. The public process must still refuse a signing key and a writer URL. Bind it to an address you intend to publish. Do not publish the operator port.

The operational database on this workstation, its dumps, and its signing keys are not the public demo. Do not copy `/tmp/vfl-*.key`, `/tmp/vfl-reader.url`, `/tmp/vfl-writer.url`, or `/tmp/vfl-pg.env` into a publication. Do not publish `data/backups/`.

A publishable snapshot is a set of rows the public pages already show: facts, observation metadata, coverage notes, checkpoints, and witness statements. It is not the 118 MB observer bundle and it is not a superuser dump. Review the snapshot for credentials before anyone else receives it. United States federal data is generally a public record. Florida budget PDFs were source documents. Republish extracted lines with their source names. Do not republish the PDFs from this repository. They are not stored here as a public-release artifact.

## 3. Research

The research room is on `/lab`. It does not need the government database. It must not be described as the default demo or as a proof of the implementation.

## GitHub Pages

GitHub Pages can host the static umbrella site. It cannot host this Node reader. A future public fiscal demo is either file mode on a small host, or a read-only snapshot behind the public server. Neither is deployed by this repository.

## Browser verification

Visitors can use **Verify** in the browser. The page asks this server to check a stored checkpoint. It does not download the observer bundle during ordinary browsing. The Python verifier in `verifier/` checks a bundle the operator already holds, without opening the database.
