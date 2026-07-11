# Nirapod Ops — Duo Dynamics

Nirapod Ops is a full-stack, provider-aware decision-support system for simulated multi-provider mobile financial service agents. It keeps bKash, Nagad, and Rocket e-money logically separate while showing shared physical cash, forecasting both forms of liquidity pressure, surfacing explainable unusual activity, and coordinating accountable human review.

It never executes a transaction, converts provider balances, blocks an account, or declares fraud.

## What is implemented

- Correct cash-flow accounting: cash-in increases physical cash and consumes provider e-money; cash-out does the opposite.
- Six-hour shared-cash and provider-ledger forecasts with documented heuristic confidence.
- Time-bounded repeated-amount detection, feed freshness checks, conflicting-feed fallback, and connected provider signals.
- Evidence, uncertainty, English/Bangla summaries, safe next steps, and optional OpenAI-assisted structured briefings.
- Case creation, provider-aware routing, assignment, notes, allowed state transitions, timestamps, and append-only audit events.
- Four stakeholder roles, session authentication, RBAC, provider-scoped views, CSRF protection, CSP, rate limits, validation, and pseudonymized imports.
- Validated CSV ingestion, editable simulated snapshots, area filters, multi-outlet readiness, and an interactive scenario lab.
- MongoDB Atlas persistence with an automatic in-memory fallback for offline demonstrations.

## Quick start

Requirements: Node.js 20+ and npm. MongoDB and OpenAI are optional because safe fallbacks are built in.

```powershell
cd D:\Hackathon\Duo_Dynamics
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm install
npm start
```

Open `http://localhost:8080`.

If `.env` already exists, keep it and merge only the needed `OPENAI_API_KEY`, `OPENAI_MODEL`, `SESSION_SECRET`, and `PSEUDONYMIZATION_SECRET` names from `.env.example`. For an OpenAI briefing, use `OPENAI_API_KEY`; do not rename a Cloudinary-style `API_KEY`, paste a key into source code, or send it to the browser. If no OpenAI key is configured or the request fails, the same workflow returns a deterministic safe explanation.

## Demo identities

The default local password is `Nirapod2026!`; set `DEMO_PASSWORD` in `.env` to change it.

| Identity | Email | Scope |
|---|---|---|
| Multi-provider agent | `agent@nirapod.demo` | Own outlet and all separate provider positions |
| Nagad operations | `ops@nirapod.demo` | Nagad-only data and cases |
| Risk reviewer | `risk@nirapod.demo` | Cross-signal review and audit access |
| Management | `manager@nirapod.demo` | Network view, coordination, and feed governance |

## Five-minute judging path

1. Sign in as the agent. On **Overview**, point out shared cash, three separate ledgers, the hour-4 Nagad pressure, and the hour-6 shared-cash pressure.
2. Open **Alerts**. Show the connected repeated-amount and liquidity evidence, heuristic uncertainty, Bengali text, and careful “requires review” language.
3. Generate the bilingual briefing. With a key it uses OpenAI structured output; without one it visibly uses the safe fallback.
4. Sign in as operations. Create/acknowledge/escalate a Nagad case, add a note, assign an owner, and show timestamps and audit history.
5. In **Data feeds**, show conflicting-source validation and CSV pseudonymization. In **Scenario lab**, select a missing feed and increase activity.
6. Open **Network** and **Trust center** for area prioritization, measured fixture results, architecture, boundaries, and limitations.

## Commands

```bash
npm run build:css   # compile local Tailwind output
npm start           # production-style server
npm run dev         # nodemon development server
npm test            # offline unit/integration/security tests
npm audit           # dependency audit
```

## API surface

All operational APIs require an authenticated session; state-changing requests also require the session CSRF token.

- `GET /api/health` — dependency-safe public readiness metadata, never secrets.
- `GET /api/dashboard`, `/api/alerts`, `/api/cases` — role/provider-scoped operational data.
- `POST /api/simulate` — bounded, non-persistent what-if analysis.
- `POST /api/alerts/:id/explain` — rate-limited OpenAI/fallback narrative generation.
- `GET /api/audit` — risk/management-only audit events.

## Submission artifacts

- [Architecture and data flow](docs/ARCHITECTURE.md)
- [Data and simulation note](docs/DATA_SIMULATION.md)
- [Validation evidence](docs/VALIDATION.md)
- [Responsible design](docs/RESPONSIBLE_DESIGN.md)
- [Requirement traceability](docs/REQUIREMENTS_MATRIX.md)
- [Final presentation script](docs/PRESENTATION.md)
- [Synthetic CSV fixture](sample-data/transactions.csv)

## Security note

`.env` is ignored. If any real Atlas, Cloudinary, or OpenAI credential has ever been committed, shared, or shown publicly, rotate it before deployment. Production mode requires `SESSION_SECRET`; use different strong values for session and pseudonymization secrets.
