# FAMILYOS

Private governance & operations platform for single-family and multi-family offices. Preserves the water-glass editorial interface, the 5-stage governance model (`Prepare → Review → Authorize → Execute → Verify`), and an isolated read-only **Halloran Family Office** sample demo while backing real multi-user workspaces with Cloud SQL PostgreSQL, PostgreSQL Row-Level Security (RLS), Firebase Authentication, Web Crypto AES-GCM sealing, and server-side constrained Gemini record Q&A.

---

## Architecture & Guarantees

1. **Zero Domain Data in `localStorage`**: Only theme preference (`familyos.theme.v1`) and the opaque device identifier (`familyos.device_id.v1`) live in browser storage. All operational records live in PostgreSQL.
2. **Read-Only Halloran Demo Separation**: Clicking **"Try the demo"** loads the Halloran sample workspace strictly in volatile memory labeled **`Demo — simulated`**. It never reads or writes PostgreSQL.
3. **Circle-Derived Permissions**: Free-text relationship and role labels (`display_name`, `relationship_label`, `role_label`) are display-only. Navigation tabs (`derivedTabs`), matter visibility, and API mutations come strictly from active `circles` + time-bounded `circle_members` (`start_at` / `end_at`).
4. **Server-Enforced Authority & PostgreSQL RLS**:
   - All mutations execute in PostgreSQL transactions with `SELECT set_config('app.current_uid', $uid, true)`.
   - `matters` and `documents` enforce `FORCE ROW LEVEL SECURITY` (`matters_select_policy`, `documents_select_policy`) blocking non-participants from reading restricted rows even at the SQL layer.
   - `principalThreshold` limits are enforced on the server (above threshold = Principal circle only).
   - `twoPersonApproval` requires two distinct authorised approvers (never the preparer or requester; no self-approval).
5. **Trigger-Enforced Append-Only Audit Ledger**:
   - `audit_log` installs a PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`audit_log_no_update_delete`) that raises an exception on mutation attempts.
   - Every entry stores `actor_uid`, UTC timestamp (rendered in local browser time), target, device ID, `prev_hash`, and SHA-256 `hash`, verified continuously on workspace load (`Chain verified`).
6. **Real ISO Dates & Clock Scheduling**:
   - Obligations and matters store UTC ISO timestamps, compute `Overdue` / `Soon` against the system clock, surface `T-30`, `T-7`, and `T-1` windows, escalate overdue unacknowledged obligations to a second member, and switch cleanly between List and Calendar views.
7. **Client-Sealed Document Vault**:
   - Files upload with versioning (`v1`, `v2`, …), classification (`Ordinary`, `Confidential`, `Highly sensitive`), and optional expiry.
   - **"Seal in browser (AES-GCM)"** encrypts payloads client-side via Web Crypto before upload; the one-time recovery key is shown once and never transmitted to the server.
8. **Constrained Server-Side Ask AI**:
   - `POST /api/families/:id/ask` invokes `@google/genai` strictly server-side using only caller-visible records marked `aiReadable: true` and `!sealed`, displays `"Read: N items"` + sources, enforces global & per-circle AI off switches, logs every query to `audit_log`, and refuses action requests (`approve`, `sign`, `pay`, `transfer`, `close`).

---

## Setup & Scripts

### Environment Variables
See `.env.example`:
- `GEMINI_API_KEY`: Server-side Gemini API key (never exposed to browser bundle).
- `VITE_GOOGLE_MAPS_API_KEY`: Optional HTTP-referrer-restricted Maps JavaScript API key for opt-in interactive MAPS view.
- `APP_URL`: Public origin used when logging or displaying links.
- Cloud SQL connection vars (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) and `firebase-applet-config.json`.

### Firebase Authentication Providers
- **Google Sign-In** is supported out of the box via popup auth.
- **Email + Password (8+ characters + email verification)** requires Email/Password to be enabled under **Authentication → Sign-in method** in the Firebase Console for project `jumping-advantage-d6rpq`. If disabled in Console, `SignInModal` and `CreateFamilyWizard` display a clear inline prompt alongside Google Sign-In.

### Commands
```bash
npm install         # Install runtime and build dependencies
npm run lint        # TypeScript typecheck (tsc --noEmit)
npm test            # Security & governance integration suite against Cloud SQL
npm run build       # Production Vite bundle -> dist/
npm run dev         # Start server.ts on port 3000 with Vite middlewares
npm start           # Serve production dist/ via native Node HTTP server on port 3000
```

---

## Assumptions & Decisions Log
- **Backend Platform Choice**: Cloud SQL (PostgreSQL 16) + Drizzle ORM + Firebase Auth + native Node 22 HTTP server (`server.ts`) was selected over browser-side Firestore alone so genuine `FORCE ROW LEVEL SECURITY`, `BEFORE UPDATE OR DELETE` SQL triggers on `audit_log`, and transactional SHA-256 hash chaining execute atomically on the database engine.
- **Circle Threshold Policy**: The default `Office manager` circle carries `Decisions: 'approve'` so managers can exercise authority strictly below `principalThreshold` while proving server-side threshold rejection (`403`) above threshold.
- **Approval Re-Check**: Supports configurable per-user Approval PIN (scrypt-verified server-side on `Approve` decisions) alongside 30-day revocable `device_sessions` listed in **Settings > Security**.
- **Document Storage**: Vault payloads persist in PostgreSQL `documents.content_base64` (up to 8 MB per version) under Postgres RLS (`Highly sensitive` visible to Principal circle members only; `Sealed` payloads stored purely as AES-GCM ciphertext + IV).
- **Fonts & Media**: Bundled `@fontsource/bodoni-moda`, `@fontsource/jost`, and `@fontsource/jetbrains-mono` locally (no external font CDN dependency); `earth-orbit.mp4` loads lazily only upon user interaction; interactive Google Maps initializes opt-in on user click.
