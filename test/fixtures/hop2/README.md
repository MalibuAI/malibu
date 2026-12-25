# Hop-2 receipt fixtures

Synthetic `malibu.verifiable-receipt.v1` summaries in the shape the Malibu app
writes (every key present, `null` for absent values, sorted keys). All hashes,
measurements and identifiers are placeholders; the evidence digest is the
SHA-256 of the empty string. The synthetic evidence bundles themselves are
generated freshly by `test/hop2-synthetic.mjs` on every test run.
