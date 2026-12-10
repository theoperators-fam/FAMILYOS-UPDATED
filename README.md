# FAMILYOS

Private governance and operations platform for single-family and multi-family offices. Implements a five-stage decision workflow (`Prepare → Review → Authorize → Execute → Verify`) over PostgreSQL, with Firebase authentication, circle-derived permissions, a hash-chained audit ledger, client-side document sealing, and server-constrained Gemini record Q&A.

---

## Project status

**Pre-production prototype. Not production-hardened, and not yet runtime-verified.**

The architecture below is implemented in code and reviewed. It has **not** been validated against a running deployment, and the integration test suite requires a live PostgreSQL instance that is not provisioned in this repository. Where a security property is implemented but unverified — or implemented but not yet wired into deployment — this document says so explicitly rather than describing it as a guarantee.

If you are evaluating this repository, read [Verification status](#verification-status) and [Known issues](#known-issues) first.

---

## Architecture

**Stack.** React 19 + Vite 8 + Tailwind 4 frontend. Native Node 22 HTTP server (`server.ts`) running TypeScript directly, with a hand-written router (`src/server/router.ts`) — no Express. PostgreSQL via `pg` and Drizzle ORM. Firebase Authentication. Server-side Gemini via `@google/genai`.

**Request path.** The browser obtains a Firebase ID token and sends it as a bearer token with every API call (`src/utils/apiClient.ts`). The server verifies the token including revocation (`authenticate()`, `src/server/app.ts`), then opens a PostgreSQL transaction that sets the acting identity for that transaction:

```sql
SELECT set_config('app.current_uid', $uid, true)
```

`loadActorMembership()` resolves the caller's family membership and derives their permissions from their active circles. Routes then enforce those permissions in TypeScript (`requireScope`, `validateDecisionAction`), and PostgreSQL Row-Level Security re-checks the same identity as a second layer.

**Authority model.** Free-text labels (`display_name`, `relationship_label`, `role_label`) are display-only and carry no privilege. Navigation, matter visibility and every mutation derive strictly from active `circles` plus time-bounded `circle_members` (`start_at` / `end_at`).

**Authorization is enforced server-side, not in the UI.** The frontend hides what a member cannot use, but every check is repeated on the server; a crafted API call does not bypass it.

**Audit ledger.** Every mutation appends a row to `audit_log` inside the same transaction, under a per-family advisory lock, carrying `actor_uid`, UTC timestamp, target, device ID, `prev_hash` and a SHA-256 `hash` over the preceding fields. The chain is recomputed on every workspace load (`verifyAuditChain`).

**Document vault.** Versioned uploads (`v1`, `v2`, …) with classification (`Ordinary`, `Confidential`, `Highly sensitive`) and optional expiry, stored as base64 in `documents.content_base64` (8 MB ceiling per version). "Seal in browser" encrypts the payload with AES-GCM via Web Crypto before upload; the 256-bit recovery key is generated in the browser, displayed once, and never transmitted to the server.

**Constrained Ask AI.** `POST /api/families/:id/ask` calls Gemini strictly server-side, passing only records the caller is cleared to see that are additionally marked `aiReadable` and not sealed or expired. It reports how many items were read, cites sources, honours global and per-circle AI switches, logs every query to `audit_log`, and refuses action requests (approve, sign, pay, transfer, close).

---

## Verification status

| Property | Status |
|---|---|
| Drizzle ORM data layer (17 tables) | Implemented; code-reviewed |
| Firebase authentication, incl. revoked-token rejection | Implemented; code-reviewed |
| Server-side authority enforcement (not UI-only) | Implemented; code-reviewed |
| Two-person approval, no self-approval, threshold gating | Implemented; code-reviewed. See known issue #1 |
| Append-only `audit_log` + SHA-256 hash chain | Implemented; code-reviewed. See known issue #2 |
| AES-GCM document sealing | Partially implemented. See known issue #3 |
| Server-constrained Gemini record Q&A | Implemented; code-reviewed |
| Five-stage decision workflow | Implemented as enforced server-side transitions over matter status and task phase |
| Zero domain data in `localStorage` | Verified by inspection — only `familyos.theme.v1` and `familyos.device_id.v1` are written |
| Read-only Halloran demo isolation | Verified by inspection — demo data performs no network calls; all handlers gate on `isDemo` |
| PostgreSQL Row-Level Security | **Implemented but not applied automatically. See known issue #0** |
| PostgreSQL 16 specifically | Unverified — no version is pinned in this repository |

"Code-reviewed" means the implementation was read against its intended behaviour. It does not mean it was executed. **No test run is recorded in this repository.** Producing one is the top priority on the roadmap.

---

## Known issues

**#0 — RLS policies are not applied by the application (highest priority).**
`src/db/enforcePolicies.ts` defines the full policy set: RLS enabled and forced on all 17 tables, audit-log immutability triggers, privilege revocations and `SECURITY DEFINER` helper functions. However `applyDatabasePolicies()` is only invoked from that file's own CLI entry point and from the test suite. There is no migration, startup hook or npm script that applies it. **On a fresh deployment, none of the RLS protection described above is active until the script is run manually, and nothing surfaces that it was skipped.** Until this is wired in, treat server-side checks as the only enforced layer.

Related: the policies trust `app.current_uid`, which the application sets itself, and six server paths legitimately set it to `'SYSTEM'` to bypass RLS. RLS therefore defends against application logic errors, not against a compromised application process.

**#1 — Approval endpoint does not re-check decision state or lock the row.**
`POST /api/families/:familyId/decisions/:decisionId/act` validates authority but never asserts that the decision is still `Pending`, and does not take a row lock. An already-approved decision can subsequently be rejected, and two concurrent approvals can interleave. Fix: add a status guard plus `SELECT … FOR UPDATE` on the decision row.

**#2 — Hash chain does not cover all audit fields.**
`computeAuditHash` covers `seq`, `family_id`, timestamp, `actor_uid`, `action`, `target`, `detail`, `device_id` and `prev_hash` — but not `actor_member_id` or `actor_name`. Those two columns could be altered without breaking verification. Fix: include them in the canonical hash input.

Also note that chain verification runs on the same server that writes the chain. A party with database administrator rights could rewrite the ledger consistently and it would still verify. Genuine tamper-evidence requires anchoring hashes outside this system.

**#3 — Document sealing details.**
A `salt` is generated and persisted for each sealed document but is never used in any key derivation — the recovery key is the raw AES key, so the stored salt is inert. The server also accepts the client's `sealed: true` flag without verifying that the payload is ciphertext. Fix: either derive the key from a passphrase + salt, or drop the salt; and validate sealed payloads server-side.

**#4 — Operational.**
The Gemini call is awaited inside an open database transaction, holding a pool connection (pool max 10) for the duration of an external request. Raw error messages for HTTP 500 responses are returned to the client. Both lockfiles (`bun.lock`, `package-lock.json`) are committed.

---

## Setup

### Known setup gaps

This repository cannot yet provision a database unaided:

- **No migrations are committed.** `src/db/drizzle.config.ts` points at `./drizzle`, which does not exist. Schema creation currently requires `drizzle-kit push` against `src/db/schema.ts`.
- **Policies must be applied manually**, via `node src/db/enforcePolicies.ts`, with `SQL_ADMIN_USER` and `SQL_ADMIN_PASSWORD` set. These two variables are required by the policy script and the test suite but are absent from `.env.example`.
- **The policy SQL hard-codes the database role `ai_studio_app_user`**, an artifact of the Google AI Studio environment this project was developed in. Deploying elsewhere requires creating that role or renaming it throughout `enforcePolicies.ts`.

### Environment variables

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Server-side Gemini key. Never exposed to the browser bundle. |
| `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` | Runtime database connection. |
| `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` | Privileged credentials, required to apply policies and to run tests. |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional. Referrer-restricted Maps JavaScript API key for the opt-in MAPS view. |
| `APP_URL` | Public origin, used for links. |

`firebase-applet-config.json` holds the Firebase **browser** configuration. These values are public by design and ship in the client bundle; they are not secrets. Access control depends on the Firebase project's own authentication and security settings.

### Commands

```bash
npm install         # Install dependencies
npm run lint        # TypeScript typecheck (tsc --noEmit)
npm test            # Integration suite — requires a live PostgreSQL instance
npm run build       # Production Vite bundle -> dist/
npm run dev         # server.ts on port 3000 with Vite middleware
npm start           # Serve dist/ via native Node HTTP server on port 3000
```

### Firebase authentication providers

Google Sign-In works out of the box via popup auth. Email + password (8+ characters, with email verification) requires Email/Password to be enabled under **Authentication → Sign-in method** in the Firebase console. If it is disabled, `SignInModal` and `CreateFamilyWizard` show an inline prompt alongside Google Sign-In.

---

## Design decisions

**PostgreSQL over client-side Firestore.** Chosen so that `FORCE ROW LEVEL SECURITY`, `BEFORE UPDATE OR DELETE` triggers on `audit_log`, and transactional SHA-256 hash chaining execute atomically in the database engine rather than being enforced by client code.

**Circle-derived permissions over role strings.** Role and relationship labels are free text and purely descriptive, so that privilege can never be escalated by renaming a person.

**Approval re-check.** Optional per-user approval PIN, verified server-side with scrypt and locked for 15 minutes after five failed attempts, alongside 30-day revocable device sessions listed under **Settings → Security**.

**Vault payloads in PostgreSQL.** Documents persist in `documents.content_base64` under the same RLS boundary as their metadata, avoiding a second access-control surface in object storage. The 8 MB per-version ceiling is a deliberate consequence.

**Local fonts and lazy media.** `@fontsource` packages are bundled locally with no external font CDN. `earth-orbit.mp4` loads only on user interaction; the interactive map initialises only on click.

---

## Roadmap

1. Record a verified test run; wire RLS policy application into deployment (#0).
2. Commit migrations and remove the `ai_studio_app_user` coupling.
3. Fix the approval-state guard and row lock (#1), the hash coverage gap (#2) and the sealing issues (#3).
4. Move the Gemini call outside the database transaction; stop returning raw 500 messages (#4).
5. Anchor audit hashes externally for tamper-evidence independent of this system.

---

## How this was built

FAMILYOS was designed and built by Andy Muyumbu. Google Gemini, via Google AI Studio, was the primary code-generation tool: the product design, data model, governance rules and security requirements were specified by me, and a large share of the implementation was generated from those specifications and then reviewed.

The initial commit reflects an AI Studio export rather than incremental authorship, which is why this repository's history begins with a single large commit. Later commits are ordinary development work.

The findings in [Known issues](#known-issues) come from an audit of the generated implementation against the claims this README previously made — an audit that was itself AI-assisted, and which is the reason this document now separates "implemented" from "verified."
