# Validation Evidence

Run `npm test` from the repository root. The suite is offline and never calls a live OpenAI API or writes to Atlas.

## Reproducible analytical metrics

| Measure | Fixture result | Reproduction |
|---|---:|---|
| Shared-cash warning lead time | 6 simulated hours | `analytics.test.js`: calculated runway |
| Nagad e-money warning lead time | 4 simulated hours | `analytics.test.js`: separate ledger runway |
| Injected repeated-pattern recall | 1/1 | positive fixture detected |
| Negative anomaly classifications | 3/3 | spaced, insufficient-count, and varied-amount fixtures unflagged |
| Evidence/uncertainty coverage | all generated alerts | every alert assertion |
| OpenAI failure containment | all tested failure paths | missing key, API error, invalid schema return fallback |
| 500-row analytics latency | p95 below 100 ms local threshold | `performance.test.js` reports p50/p95 each run |

These are fixture results, not production accuracy, false-positive-rate, or fraud-detection claims.

## Engineering checks

- Cash-in/cash-out accounting directions are asserted independently.
- Activity stress worsens the known shared-cash and Nagad pressure paths.
- Authentication, bad credentials, protected routes, CSRF rejection, provider-scoped APIs, AI fallback, and authenticated 404 behavior are integration-tested.
- Structured output, allowlisted AI evidence, PII redaction, timeout/retry metadata, and no-key behavior are unit-tested with a mock client.
- `npm audit` checks dependency advisories.
- A 120-run benchmark exercises a 500-transaction snapshot and fails if local analytical p95 exceeds 100 ms. Hardware-dependent measured values are printed by the test; the threshold is a prototype target, not a production SLA.

## Manual acceptance checklist

1. All primary pages render at desktop and mobile widths.
2. Agent sees all separate outlet ledgers; Nagad operations sees only Nagad e-money/cases/network totals.
3. Invalid direct case transitions and cross-provider mutations return 400/403.
4. Conflicting feed without a secondary balance is rejected.
5. CSV account labels never appear in stored/imported output.
6. Removing `OPENAI_API_KEY` still produces a safe briefing; restoring it enables the structured AI path after restart.
7. No workflow offers transfer, settlement, blocking, reversal, or fraud determination.
