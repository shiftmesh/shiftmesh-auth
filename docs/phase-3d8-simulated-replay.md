# Simulated decision replay

The fictional payer processor deduplicates response identifiers only inside one processing call. The application starts every request with an empty ledger. A later request does not remember an earlier response identifier. That behavior is request-local deduplication. It is not durable idempotency and it is not payer-decision ingestion.

Calling the processor in payer-ingestion mode, or asking it for durable replay, accepts nothing and does not continue a supplied ledger.

## Future durable replay protection

A later change can add durable protection only with all of the following, in one organization-scoped transaction:

- A unique response identifier per organization, so the same identifier cannot be accepted twice.
- Stored sequence numbers per authorization case, so an older sequence is quarantined after a newer one is accepted.
- A persisted quarantine record when the same identifier arrives with a different fingerprint, or when two outcomes share a sequence.
- Audit retention of the response identifier, fingerprint, outcome, provenance reference, and processing timestamp. The audit must not store clinical narratives or member identifiers.
- A transaction that inserts the accepted response and its audit row together, so two concurrent requests cannot both accept the same identifier.

That design needs its own reviewed migration. This milestone does not add that migration, does not store the ledger, and does not ingest real payer responses.
