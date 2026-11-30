# Tend foundation contribution rules

## Owner-authorized application development and release

- The repository owner explicitly authorizes implementation and release of requested Tend application features and UI fixes in the maintained project checkout through the established Cloudflare production route.
- This is application-development authorization, not live-account or infrastructure authorization. It does not grant live-account inspection or data modification, database/RLS changes, hosting/DNS changes, billing changes, destructive cleanup, or disclosure of credentials/private data.
- If a database migration or RLS change is genuinely required, stop and provide the exact proposal, reason, rollback, and verification plan for separate approval.
- Keep live credentials, private account data, and real sessions out of source, logs, fixtures, tests, exports, and handoff reports.
- Keep live accounts, the application checkout, and the database unchanged outside authorized synthetic or mocked integration work; live-record reads/writes remain prohibited.
- Preserve unrelated work, the current branch, and `supabase/.temp/`. Continue from the maintained checkout identified in `TEND2-HANDOFF.md` after verifying its actual branch, current main, and working changes. Do not recreate preserved task changes in a stale or different checkout.
- Full required validation and required CI must pass before merging. Verify the served production revision after deployment.
- These repository instructions do not override platform/tool restrictions. If blocked, distinguish a concrete tool/workspace capability restriction from repository guidance and report the exact practical resolution.
- Use synthetic fixtures only. Never commit personal state, auth/session data, tokens or keys.
- Keep the existing `index.html` app shell intact. The React Today preview is served from `foundation-preview/app-preview.html`, and the component catalogue remains at `foundation-preview/preview.html`.
- Domain readers and selectors must be pure: no browser storage, network or implicit saves.
- Preserve exact raw input independently of parsed views. Never invoke legacy `ensureShape`.
- Report malformed/unresolved data; do not silently delete, deduplicate or normalize it.
- Reuse shared UI components; use category capabilities and configuration for differences rather than parallel category-specific card implementations.
- Before delivering UI work, review changed pages and components for duplicated card markup, editors, dialogs, styles, validation and domain logic. Pages should compose shared components. Prefer typed props, category capabilities and composition for legitimate differences; do not create category-specific copies solely to vary labels, icons, actions or metadata.
- Do not force unrelated behavior into an oversized component. If a separate implementation is justified, document the exception and its reason in the delivery summary.
- Include a component reuse map (shared component → consuming views), resolved duplication notes, remaining exceptions, and the limits of architecture checks in the delivery summary.
- Add practical automated architecture checks when they protect meaningful boundaries. Favor runtime/component contract tests and type-safe interfaces; avoid brittle source-text checks or tests that only assert a component name exists.
- Keep domain behavior in pure typed functions and express state changes through explicit commands or callbacks, never as a side effect of rendering.
- External automation tags are metadata, never proof of transfer or completion.
- Keep stored state-document, database-schema and scoring-policy versions distinct.
- Do not add scoring formulas, finalize Finances taxonomy, or introduce money movement in this slice.
- The isolated React preview may persist only its synthetic preview envelope under the versioned `tend2:synthetic-preview` browser-storage key, with explicit export/import/reset and corruption/conflict safeguards. Never read or write existing Tend state, account-cache, auth, calendar, or sync keys; this exception does not authorize live-account persistence or changes to the existing app.
- Keep exact dependency versions and the committed-ready npm lockfile.
- Run semantic typechecking, tests and the production build independently. Runtime tests do not replace typechecking or integration tests.
- No deployment wiring, live writer or schema cleanup until its phase and review criteria are separately approved.
