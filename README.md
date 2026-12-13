# Tend

Care for what matters. A personal life-rhythm app: faith, marriage, parenting, health, fitness, finances, friendships.

Structure beats good intention.

- `index.html` - existing app shell
- `tend.css` - brand tokens and styles
- `app-core.js` / `app-actions.js` - existing application logic
- `logo-data.js` - supplied brand logo, inlined
- `brand/` - brand source-of-truth docs; see `brand/BRAND-RULES.md`

Live at https://steveotto.github.io/tend/

## Account sync

The existing browser client is configured for private email/password accounts with Supabase. The service is not live until the SQL migration and dashboard setup in [docs/supabase-setup.md](docs/supabase-setup.md) are complete. The GitHub Pages app remains static; do not put database passwords, service-role keys, or secret keys in browser code.

## React app and local preview

The Cloudflare Pages build serves the authenticated React application at `/` and `/app-preview`; both entries load the same `src/main.tsx` and shared `App`. In Pages mode, that app uses `PreviewIdentityHost`, Supabase authentication, canonical `tend_user_state` persistence, and `PreviewAccountSync`. The separate `/classic/` fallback still uses the legacy shell and can write the same account row, so server compatibility protection applies to both clients. The `foundation-preview` directory name does not indicate that its React source is preview-only.

Local development uses the React app's synthetic host and does not connect to live account records. Its browser persistence is limited to the explicit synthetic envelope under `tend2:synthetic-preview`; this is not real-account persistence. The local envelope is schema v68, adding Snooze history, frozen score snapshots, and planning settings/plans. It accepts v1–v67 and preserves exact older source envelopes under their immutable recovery keys. A v67 recovery collision blocks the v68 write.

This checkout contains proposed application integration and unapplied SQL compatibility work. Production remains on its previously deployed v66 artifact until the migrations and application release are separately approved and deployed. The explicit older-backup upgrade flow is available only through the proposed upgrade-restore RPC; the existing ordinary restore continues to reject downgrades. Disposable tests do not constitute production approval or access.

Use Node 24 or newer. The preview is a self-contained package so its installation does not modify the legacy app's tracked root `node_modules`:

```sh
cd foundation-preview
npm ci
npm run dev -- --port 4173
```

Open `http://127.0.0.1:4173/app-preview.html` for the Tend-style Today view and its read-only Marriage sample (overview, foundations, Rhythms, and dated synthetic completion history), `http://127.0.0.1:4173/preview.html` for the component catalogue, or `http://127.0.0.1:4173/comparison.html` to compare Today against a static legacy-style reference. The comparison fixture uses equivalent synthetic content and loads neither the legacy app scripts nor account data. Its static card markup intentionally mirrors the sample only as a script-free visual reference; it is not a second application renderer. From `foundation-preview/`, run the local checks and static preview build:

```sh
npx playwright install chromium
npm run typecheck
npm test
npm run build:preview
```

`npm test` runs the lossless-reader tests, component tests, existing JavaScript regression tests, and browser-backed production CSS checks for the sign-in and Today views. The browser check builds a synthetic Pages artifact and verifies the React entries render without requesting the Classic stylesheet. The React views compose shared Rhythm, Goal, and Foundation cards; the catalogue demonstrates those components with Marriage and Finances examples. Finances examples are illustrative only; they do not finalize the category taxonomy.

The Cloudflare Pages production build uses `npm run build:pages` from the `foundation-preview` root and emits the authenticated React app at `/`, the same React entry at `/app-preview.html`, and the Classic fallback at `/classic/` in `dist/`. React entries own their app and Prayer styles and do not request `tend.css`; the Classic fallback continues to use `/classic/tend.css`. `npm run build:preview` retains the local multi-page app and component-catalogue build.

The legacy reader preserves original JSON text separately from parsed projections. It is read-only, does not invoke the legacy `ensureShape` migration, and is not a complete validator or a safe-to-publish export. Never read or write existing Tend state, account-cache, auth, calendar, or sync keys; add account data, secrets, a live Supabase connection, scoring formulas, or money movement. The synthetic preview storage adapter must remain confined to its versioned key and explicit validated envelope. Browser storage is local to the preview origin, may be cleared, and is not a backup substitute.
