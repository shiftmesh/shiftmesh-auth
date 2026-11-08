/** Shown wherever a simulated response is processed. This is not a durability guarantee. */
export const REQUEST_LOCAL_DEDUPLICATION_NOTICE =
  "Duplicate checks apply only inside this request. They are not durable idempotency, and a later request does not remember this response.";
