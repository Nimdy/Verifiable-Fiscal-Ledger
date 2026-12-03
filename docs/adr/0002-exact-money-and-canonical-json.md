# ADR 0002 — Exact money and canonical JSON without numbers

Date: 2026-12-03. Status: accepted.

Monetary arithmetic uses canonical integer strings and `bigint`. Binary floating point is rejected. Reported units such as millions stay reported.

Canonical JSON is stricter than a general RFC 8785 profile: JSON numbers and bigints are rejected, keys are unique and sorted, and the parser requires byte-for-byte re-encoding. Integer fields are stringified before hashing.

Publisher decimals are read from source text. A non-canonical token, including the Treasury format sample `$10.20` that appears under `meta`, is not an amount.
