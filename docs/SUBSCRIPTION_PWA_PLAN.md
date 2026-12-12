# EZ DTF Studio — Online-Only PWA & Monthly Subscription SaaS Plan (Philippines + Global)

> **Status:** Finalized Architecture & Implementation Plan (for later execution; no code changes applied yet).  
> **Target Markets:** Philippines (`PHP`: GCash, Maya, QR Ph, PH debit/credit cards, online banking) **and** Global (`USD/EUR` across 200+ countries: international cards, PayPal, Apple Pay, Google Pay, with global VAT/GST/sales tax compliance).

---

## 1. Executive Summary & Codebase Baseline

### Goals
1. **Installable Standalone PWA:** Users can install EZ DTF Studio via browser **"Install / Open in app"** into a dedicated desktop or mobile window with the EZ DTF Studio icon and theme-synced title bar.
2. **Strictly Online-Only Execution:** Refuses offline execution (network-only Service Worker + branded offline lock screen + server heartbeat + `no-store` Studio bundle headers) so the app cannot be used offline to bypass a monthly subscription.
3. **Dual-Market Monthly Subscription + Hybrid PH Support:** Accepts both global cards/wallets (via **Paddle** Merchant of Record) and Philippine local rails (**GCash, Maya, QR Ph, PH cards** via **PayMongo**, with **HitPay** / **Xendit** supported via the same adapter interface) while protecting customer drafts and monetizing AI endpoints.

### Current Codebase Baseline
- **Server (`server.ts`, 1,122 LOC):** Node `>= 22.18.0`, Express `^4.21.2`, global `express.json({ limit: '25mb' })`, in-memory `aiRateLog` Map & `activeAiRequests`, `GET /api/ai/status`, and 4 unauthenticated AI endpoints (`/api/ai/upscale`, `/api/ai/edit`, `/api/ai/vector`, `/api/ai/remove-bg`).
- **Build (`vite.config.ts`, `package.json`, `index.html`):** Vite `^8.3.0`, React `^19.0.1`, Tailwind CSS v4, `worker: { format: 'es' }` (`src/dtf/upscale.worker.ts`), `@pixagram/vtracer` WASM (`optimizeDeps.exclude`). `vite`, `@vitejs/plugin-react`, and `@tailwindcss/vite` are currently in `dependencies`.
- **Client Compute (`src/App.tsx`, `src/dtf/dtfEngine.ts`, `src/dtf/exporters.ts`):** DTF layer separation, halftone screening, prep tools, mockups, and 300 DPI PNG (`src/dtf/pngDpi.ts`) / layered PSD (`ag-psd`) / ZIP (`jszip`) exports currently run 100% client-side.
- **4 Export Paths Identified:**
  1. `runExport()` in `src/App.tsx` (Composite 300 DPI PNG, Layered PSD, Single Layer PNG, Design ZIP, Export All ZIP)
  2. `handleDownloadVectorSvg()` in `src/App.tsx`
  3. Mockup proof PNG export in `src/components/MockupPreviewStage.tsx`
  4. Prep / vector download in `src/components/PrepToolPopover.tsx`
- **Local Persistence & AI Config:**
  - `src/dtf/sessionStorage.ts`: IndexedDB `ez-dtf-studio-db` (`v1`, store `sessions`, single global `'last-session'` key storing artwork `Blob`s and studio state).
  - `src/dtf/byokSettings.ts` & `src/dtf/byokAiClient.ts`: Browser-direct BYOK stored in `sessionStorage`/`localStorage`.
  - `src/components/SettingsMenu.tsx`: Already contains a placeholder `User Profile` card and BYOK configuration panel.

---

## 2. Recommended Stack & Dual-Provider Billing Architecture

### Primary Stack
| Layer | Recommended Choice | Rationale |
| --- | --- | --- |
| **Auth & Database** | **Supabase Auth + Supabase Managed PostgreSQL** (`@supabase/supabase-js` server-only + `pg` / Drizzle) behind an **Express 4 BFF** | Auth (`auth.users`) and billing (`public.*`) share one Postgres DB synced by a `SECURITY DEFINER` trigger. Express issues opaque `HttpOnly` cookies (`__Host-ezdtf_sid`) so `/studio` and `/studio/assets/*` can be gated on the server before any Studio JS is served. Zero Supabase JWTs in browser `localStorage`. |
| **Global Billing (200+ countries)** | **Paddle** *(Merchant of Record)* | Natively supports **Philippine-based founders** (payouts via Payoneer or SWIFT wire), handles global **VAT / GST / US sales tax**, subscriptions, dunning, and customer portal. *(Avoid standard Stripe for PH entities—not natively available in PH and lacks GCash. Avoid Lemon Squeezy for new apps—closed to new stores and winding down into Stripe Managed Payments.)* |
| **Philippines Billing (`PHP`)** | **PayMongo** *(or **HitPay** / **Xendit PH**)* | Direct **PHP** payouts to your PH bank account, zero USD FX friction for local print shops. Supports Subscriptions API for PH Visa/Mastercard + Maya, and Checkout/Links for GCash, QR Ph, GrabPay, and online banking. *(Use **HitPay** if out-of-the-box GCash recurring authorization is the top Day-1 priority.)* |
| **Rate Limiting** | **Postgres** (single-instance MVP) → **Redis** (`rate-limit-redis` / Upstash) | Replaces the process-local `aiRateLog` Map in `server.ts`. |

### Unified `BillingProvider` Adapter & Hybrid PH Billing
Isolate all provider SDK/API calls behind a single backend interface so both markets share 100% of Auth, PWA, Studio gating, IndexedDB, and AI credit logic:

```text
server/billing/
├── provider.ts               # BillingProvider interface (createCheckout, confirmCheckout, createPortal, cancel, verifyWebhook)
├── router.ts                 # Region routing (GeoIP CF-IPCountry + user currency toggle)
└── providers/
    ├── paddle.ts             # Global USD/EUR MoR subscriptions
    └── paymongo.ts           # PH PHP subscriptions (cards/Maya) + prepaid passes (GCash/QR Ph)
```

- **Hybrid PH Billing (`billing_mode: 'auto_renew' | 'prepaid_pass'`):**
  1. **`auto_renew`** (Paddle Global, PH Visa/Mastercard debit & credit cards, Maya, or approved GCash auto-debit): Standard recurring subscription with webhooks, Smart Retries / dunning, and a 5-day `past_due` grace window.
  2. **`prepaid_pass`** (GCash, QR Ph, Online Banking): One-click 30-day / 90-day / 365-day pass checkout that extends `current_period_end` upon webhook settlement, paired with automated Day 25 / Day 28 / Day 30 renewal reminders (in-app banner + email) and a short grace window.
- **Anti-Arbitrage Rule:** If localized `PHP` pricing is lower than global `USD` pricing, restrict `PHP` checkout strictly to Philippine payment rails (GCash, Maya, QR Ph, or PH-issued cards) rather than relying solely on IP geolocation.
- **PH Operational Compliance Note:** All sandbox testing with PayMongo, HitPay, Xendit, and Paddle is free immediately; activating live PH production payouts and recurring e-wallet APIs requires **DTI/SEC registration, BIR Form 2303 (COR), and a PH bank account**.

---

## 3. Three-Layer Anti-Bypass Architecture (Zero Security Theater)

No JS obfuscation or client-only `if (!subscribed)` check can stop someone who already downloaded a full client-side bundle. Instead, apply **3-layer defense-in-depth**:

### Layer 1: Hard Public vs. Authenticated Studio Bundle & Route Split
A single Vite multi-entry build shares chunks into one `dist/assets/` folder and would leak Studio code publicly. Use **two isolated Vite build outputs** in `vite.config.ts`:

1. **Public Shell (`dist/public/`, `base: '/'`, entry `index.html` → `src/entries/public.tsx`):**
   - Routes: `/` (landing/pricing), `/login` (with strict relative-path `?next=` open-redirect guard: `p.startsWith('/') && !p.startsWith('//') && !p.includes('\\')`), `/billing`, `/billing/success`, `/billing/cancel`.
   - Static files (shipped in `dist/public/` **only**): `public/manifest.webmanifest`, `public/icons/*`, `public/favicon.png`, `public/logo.png`, `public/sw.js`, `public/offline.html`.
   - Caching: hashed `/assets/*` served `public, max-age=31536000, immutable`; HTML & `sw.js` served `no-cache`.
2. **Authenticated Studio (`dist/studio/`, `base: '/studio/'`, entry `studio.html` → `src/entries/studio.tsx` with `publicDir: false`):**
   - Contains `src/App.tsx`, `src/dtf/*`, `exporters.ts`, `upscale.worker.ts`, `@pixagram/vtracer` WASM, and workspace components. **Never** mounted under public `express.static`.
   - Express gates `GET /studio`, `GET /studio/*`, and `GET /studio/assets/*` behind `requireAuth` + `requireActiveSubscription`:
     - Unauthenticated `/studio` → `302 /login?next=/studio` (assets/API → `401 JSON`).
     - Authenticated but lapsed → `302 /billing?reason=subscription_required` (assets/API → `403 JSON`).
   - **Mandatory Headers on EVERY `/studio`, `/studio/*`, and `/studio/assets/*` response (HTML, JS, CSS, WASM, Worker):**
     ```http
     Cache-Control: private, no-store, no-cache, must-revalidate
     Pragma: no-cache
     Vary: Cookie
     ```
3. **Dev & Windows Build Parity:**
   - In `server.ts` dev mode (`NODE_ENV !== 'production'`), switch Vite middleware from `appType: 'spa'` to **`appType: 'custom'`** so Express enforces auth/entitlement on `/studio*` and `/src/dtf/*` before calling `vite.transformIndexHtml(req.originalUrl, studioHtml)` vs. `index.html`.
   - Use Windows-safe build scripts (`scripts/build.mjs` or `vite build --mode public` / `--mode studio`), compile `server.ts` via `tsup --format esm --platform node --target node22 --out-dir dist-server --external vite`, and move `vite`, `@vitejs/plugin-react`, and `@tailwindcss/vite` into `devDependencies` in `package.json`.

### Layer 2: Server-Backed Sessions, Entitlement Heartbeat, Export Gate & Device Caps
- **Cookies:**
  - `__Host-ezdtf_sid` (prod HTTPS) / `ezdtf_sid` (local HTTP): 32-byte CSPRNG opaque session token (`SHA-256` hashed in `active_sessions`).
  - `__Host-ezdtf_did` / `ezdtf_did`: server-issued device identifier.
  - Attributes: `HttpOnly`, `Secure` (prod), `SameSite=Lax` (preserves cookie across Paddle/PayMongo/OAuth full-page redirects), `Path=/`.
- **Canonical Entitlement Endpoint (`GET /api/auth/entitlement`, `Cache-Control: private, no-store`):**
  - `200` for any authenticated user (including lapsed):
    ```json
    {
      "authenticated": true,
      "entitled": true,
      "user": { "id": "uuid", "email": "shop@example.com", "displayName": "Shop Name" },
      "entitlement": {
        "access": "full",
        "planCode": "pro_monthly",
        "billingMode": "auto_renew",
        "provider": "paymongo",
        "currency": "PHP",
        "status": "active",
        "currentPeriodEnd": "2027-01-12T00:00:00.000Z",
        "gracePeriodEndsAt": null,
        "cancelAtPeriodEnd": false,
        "aiCredits": { "includedRemaining": 120, "topupRemaining": 0, "monthlyAllowance": 120 },
        "byokAllowed": true,
        "seatsUsed": 1,
        "maxConcurrentSessions": 3
      },
      "serverTime": "2026-12-12T07:37:00.000Z",
      "heartbeatIntervalSec": 300
    }
    ```
    (`access`: `'full' | 'grace' | 'readonly' | 'none'`; `entitled = access === 'full' || access === 'grace'`.)
  - `401` only for unauthenticated or revoked sessions:
    ```json
    {
      "authenticated": false,
      "code": "SESSION_REVOKED",
      "reason": "device_limit_evicted"
    }
    ```
    (`code`: `'UNAUTHENTICATED' | 'SESSION_REVOKED'`; `reason`: `'device_limit_evicted' | 'logout' | 'expired' | 'password_change'`.)
- **Pre-Export Authorization Gate (`POST /api/export/authorize`, `Cache-Control: private, no-store`):**
  - Returns `200` on `access ∈ {'full', 'grace'}`, `403 { code: 'SUBSCRIPTION_INACTIVE' }` on lapsed, `401` on unauthenticated/revoked.
  - Wired into **all 4 download paths**: `runExport()` (`src/App.tsx`), `handleDownloadVectorSvg()` (`src/App.tsx`), `MockupPreviewStage.tsx`, and `PrepToolPopover.tsx`.
- **Concurrent Device Cap:** On login, if live `active_sessions` (excluding same `device_id`) exceeds `max_concurrent_sessions` (Starter: `2`, Pro: `3`, Shop: `5`), **FIFO-evict** the oldest `last_seen_at` session (`revoke_reason = 'device_limit_evicted'`). Expose an **Active Devices** management list in `SettingsMenu.tsx`.

### Layer 3: High-Value Server-Side Anchoring (Honest Cost / Latency / UX)
- **Anchor A — Server-Metered Managed AI Proxy (`/api/ai/*`) [Launch in Phase 4]:** Gate existing AI endpoints with auth + entitlement + atomic credit metering. High recurring SaaS value with minimal infra overhead (I/O bound).
- **Anchor B — Server-Side 300 DPI Export Render [Optional Phase 5]:**
  - *Avoid packaging-only B1* (uploading client-rendered 300 DPI canvases just to inject `pHYs` is easily bypassed in DevTools).
  - *True B2 (if piracy telemetry warrants worker spend ~$25–$80/mo)*: Keep browser previews fast at `PREVIEW_WORKING_WIDTH = 1120`, extract pure pixel math from `src/dtf/dtfEngine.ts` into shared `src/dtf/dtfCore.ts`, and run 300 DPI PNG/PSD/ZIP generation on a dedicated Node worker (`POST /api/export/render` with `sharp`, `ag-psd`, `src/dtf/pngDpi.ts`) accepting artwork + compact JSON recipe (`HalftoneSettings`, `widthInches`, `layerOverrides`, `noHalftoneStrokes`, `manualHalftoneRules`).
- **Anchor C — Cloud Project Sync (S3/R2 + Postgres) [Optional Phase 5]:** Turns "online-only" into multi-device shop sync (design at office, print at press workstation).

---

## 4. Online-Only PWA & Multi-User IndexedDB Lifecycle

### Web App Manifest (`public/manifest.webmanifest`)
Serve with `Content-Type: application/manifest+json; charset=utf-8`:
```json
{
  "id": "/",
  "name": "EZ DTF Studio",
  "short_name": "EZ DTF",
  "description": "Direct-to-film transfer design studio with 300 DPI actual-size output, halftone softening, and garment proofs.",
  "start_url": "/studio?source=pwa",
  "scope": "/",
  "display": "standalone",
  "display_override": ["standalone", "minimal-ui"],
  "orientation": "any",
  "background_color": "#0e1014",
  "theme_color": "#151820",
  "categories": ["graphics", "design", "productivity", "business"],
  "launch_handler": {
    "client_mode": ["focus-existing", "auto"]
  },
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/icons/icon-maskable-192.png", "sizes": "192x192", "type": "image/png", "purpose": "maskable" },
    { "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```
- **Dedicated Icons (`public/icons/`):** Keep `public/favicon.png` for browser tabs; generate opaque `#0e1014` `icon-maskable-192.png` & `icon-maskable-512.png` (mark ≤ 72% width for Android 80% circular safe zone) and opaque `180×180` `apple-touch-icon.png` (no alpha so iOS never renders black borders).
- **Standalone Styling & Install Hook (`src/hooks/usePwaInstall.ts`):**
  - Update `index.html` & `studio.html` with `viewport-fit=cover`, `<link rel="manifest">`, `apple-touch-icon`, and dynamic `<meta name="theme-color">` synced to `theme` (`#151820` dark / `#ffffff` light) in `src/App.tsx`.
  - Add `@media (display-mode: standalone)` safe-area padding in `src/index.css`.
  - Capture `beforeinstallprompt` on Chromium + show iOS Safari manual *"Share → Add to Home Screen"* popover; hide when already standalone or on Firefox desktop.

### Minimal Network-Only Service Worker (`public/sw.js`) & `public/offline.html`
- **Install:** Caches **only** `/offline.html` (`CACHE_NAME = 'ez-dtf-offline-v1'`). Never caches `/studio`, HTML, JS, CSS, WASM, workers, or `/api/*`.
- **Activate:** Deletes all stale caches (`!== CACHE_NAME`) and calls `self.clients.claim()`.
- **Fetch:** Intercepts **only** `event.request.mode === 'navigate'`:
  - Attempts `fetch(event.request)` directly from network.
  - On network failure, returns `caches.match('/offline.html')`, falling back to an inline `new Response(INLINE_OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })` if Cache Storage was evicted.
  - All non-navigation requests return immediately without calling `event.respondWith()`.
- **Registration:** Only register `/sw.js` (`{ scope: '/', updateViaCache: 'none' }`) when `import.meta.env.PROD || import.meta.env.VITE_ENABLE_DEV_SW === 'true'` so local `localhost:3000` dev never interferes with Vite HMR or other local projects.

### Live Connectivity Heartbeat (`src/hooks/useOnlineEntitlement.ts` + `ConnectionLockOverlay.tsx`)
- Polls `GET /api/auth/entitlement` (`cache: 'no-store'`, 8s timeout) on mount, every `heartbeatIntervalSec` (`300s`) while visible, `visibilitychange` (>30s stale), `focus`, `online`, and `pageshow` (`e.persisted` bfcache guard).
- **Offline Grace Window:** `offline` event shows a non-destructive reconnecting banner for **10s** (absorbs brief Wi-Fi drops), runs 1 retry at +3s, and if still unreachable engages `ConnectionLockOverlay` (blocks canvas actions & exports while preserving in-memory state until `200 { entitled: true }`).

### Browser & Platform Quirks
1. **iOS Home Screen PWA Partition:** iOS standalone PWAs have a **separate cookie jar, `localStorage`, and IndexedDB** from Safari. Always provide **Email + Password** and **6-digit Email OTP** entered directly inside the PWA window (never magic-link-only, because Mail opens Safari).
2. **iOS Checkout Return (`SFSafariViewController`):** External checkout redirects to `/billing/success` or `/billing/cancel`, instructing the user to tap **Done** to return to the standalone PWA, where `visibilitychange` immediately refreshes `/api/auth/entitlement`.
3. **Origin Consistency in Dev:** `localhost:3000` and `127.0.0.1:3000` do not share cookies, IndexedDB, or SW registrations—standardize on `http://127.0.0.1:3000` (or `http://localhost:3000`) consistently. Testing on LAN `http://192.168.x.x` is not a secure context, so SW/install won't activate there.

### Multi-User IndexedDB Lifecycle (`src/dtf/sessionStorage.ts`)
- Upgrade `ez-dtf-studio-db` from `v1` → `v2`:
  - Key sessions by `session:${userId}` (using immutable `user.id` UUID, never email), add `expiresAt` (30-day local TTL pruned on open), `designCount`, and `hasSavedSessionMetadata(userId)`.
  - During `onupgradeneeded` (`v1 -> v2`), purge legacy unowned `'last-session'` so pre-auth/guest artwork never leaks into the first subscriber's account.
  - Handle `QuotaExceededError` with a visible toast instead of failing silently.
- **Zero Silent Data Loss:**
  - **On subscription lapse (`entitled: false`):** Flush one final `saveStudioSession(userId, ...)` before unmounting Studio and keep `session:${userId}` intact; display *"Your N local drafts on this device are safely preserved and will unlock when you renew"* on `/billing`.
  - **On Sign Out:** Always revoke `ownedBlobUrlsRef`, clear React/canvas state, and wipe `sessionStorage['ezdtf_byok_keys:<userId>']` + in-memory BYOK keys. Keep `session:${userId}` by default on personal devices, with an opt-in shared-PC checkbox (*"Also delete my saved local drafts & API keys from this browser"*) that wipes `session:${userId}` and `localStorage` BYOK keys.

---

## 5. PostgreSQL Schema, Subscription State Machine & AI Credit Metering

### Core PostgreSQL Schema (`public` schema)
> Sync `auth.users` → `public.users` via a `SECURITY DEFINER` Postgres trigger (`AFTER INSERT OR UPDATE OF email ON auth.users`) so `public.users` always exists before sessions or checkout calls.

```sql
CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  normalized_email text NOT NULL,
  display_name text,
  avatar_url text,
  billing_provider text CHECK (billing_provider IN ('paddle','paymongo','hitpay','xendit')),
  billing_customer_id text,
  has_used_trial boolean NOT NULL DEFAULT false,
  trial_card_fingerprint text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX idx_users_norm_email ON users (normalized_email);
CREATE INDEX idx_users_trial_fp ON users (trial_card_fingerprint) WHERE trial_card_fingerprint IS NOT NULL;

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('paddle','paymongo','hitpay','xendit')),
  provider_subscription_id text NOT NULL,
  provider_price_id text NOT NULL,
  plan_code text NOT NULL,
  currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD','PHP')),
  billing_mode text NOT NULL DEFAULT 'auto_renew' CHECK (billing_mode IN ('auto_renew','prepaid_pass')),
  status text NOT NULL CHECK (status IN (
    'incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused'
  )),
  current_period_start timestamptz NOT NULL,
  current_period_end timestamptz NOT NULL,
  trial_end timestamptz,
  grace_period_ends_at timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz,
  max_concurrent_sessions smallint NOT NULL DEFAULT 2,
  monthly_ai_credits integer NOT NULL DEFAULT 0,
  byok_enabled boolean NOT NULL DEFAULT false,
  latest_provider_event_ts bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subscription_id)
);
CREATE UNIQUE INDEX uq_sub_one_live_per_user
  ON subscriptions (user_id)
  WHERE status IN ('trialing','active','past_due','paused');
CREATE INDEX idx_sub_user_status ON subscriptions (user_id, status);

CREATE TABLE checkout_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  plan_code text NOT NULL,
  provider_session_id text NOT NULL UNIQUE,
  checkout_url text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_open_checkout_per_user
  ON checkout_attempts (user_id)
  WHERE status = 'open';

CREATE TABLE webhook_events (
  provider text NOT NULL,
  event_id text NOT NULL,
  event_type text NOT NULL,
  event_created_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing','processed','failed','ignored')),
  attempts integer NOT NULL DEFAULT 1,
  error_message text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX idx_webhook_status_time ON webhook_events (status, received_at);

CREATE TABLE ai_credit_wallets (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  cycle_start timestamptz NOT NULL,
  cycle_end timestamptz NOT NULL,
  included_remaining integer NOT NULL DEFAULT 0 CHECK (included_remaining >= 0),
  topup_remaining integer NOT NULL DEFAULT 0 CHECK (topup_remaining >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_usage_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES subscriptions(id) ON DELETE SET NULL,
  idempotency_key text UNIQUE,
  entry_type text NOT NULL CHECK (entry_type IN (
    'cycle_grant','cycle_expire','topup_grant','debit_reserve','debit_settle','debit_refund','admin_adjust'
  )),
  bucket text NOT NULL CHECK (bucket IN ('included','topup')),
  delta_credits integer NOT NULL,
  endpoint text,
  provider text,
  model text,
  resolution text,
  status text NOT NULL DEFAULT 'settled' CHECK (status IN ('reserved','settled','refunded')),
  upstream_cost_micros integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_ledger_user_time ON ai_usage_ledger (user_id, created_at DESC);
CREATE INDEX idx_ai_ledger_stale_reserved ON ai_usage_ledger (created_at) WHERE status = 'reserved';

CREATE TABLE active_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  device_id text NOT NULL,
  device_label text,
  ip_prefix text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoke_reason text CHECK (revoke_reason IN (
    'logout','device_limit_evicted','password_change','subscription_revoked','admin'
  )),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_sessions_user_live ON active_sessions (user_id, last_seen_at)
  WHERE revoked_at IS NULL;

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  ip_prefix text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

### Billing & Subscription Best Practices
1. **Webhook Signature Verification & Idempotency:** Mount `POST /api/billing/webhook/:provider` **before** `express.json()` using `express.raw({ type: 'application/json', limit: '2mb' })`. Verify provider signatures, insert `(provider, event_id)` idempotently (`ON CONFLICT DO NOTHING`), enforce `event_created_at >= latest_provider_event_ts` ordering, and run a nightly reconciliation job against Paddle/PayMongo APIs.
2. **Post-Checkout Redirect Race Condition:** On redirect to `/billing/success?session_id=...`, call `POST /api/billing/checkout/confirm`. The server fetches the checkout/transaction directly from the provider, verifies `user_id` ownership, and runs the exact same idempotent `syncSubscription()` + `grantCycleCredits()` logic as the webhook.
3. **Concurrent Checkout Lock:** Acquire `pg_advisory_xact_lock` on `user_id` inside `POST /api/billing/checkout` and enforce `uq_open_checkout_per_user` so double-clicking checkout never spawns duplicate subscriptions.
4. **Subscription State Machine:**
   - `trialing` → `access: 'full'`, capped at 15 trial AI credits.
   - `active` → `access: 'full'`; monthly `included_remaining` resets on cycle renewal; unused `included` expires while `topup_remaining` carries over; `cancel_at_period_end` keeps access until `current_period_end`.
   - `past_due` → **5-day grace window** (`access: 'grace'`, `grace_period_ends_at = now() + 5 days`): full Studio + exports remain unlocked while AI refills pause, showing an amber recovery banner + billing portal CTA.
   - `unpaid` / `paused` / `canceled` (past period end) / expired `prepaid_pass` → `access: 'readonly'` (live tabs soft-lock while preserving local drafts) or `access: 'none'` (fresh navigation redirects to `/billing`).
5. **Upgrades / Downgrades:** Upgrades apply immediately with proration + positive AI credit delta; downgrades schedule for `current_period_end` to avoid mid-cycle credit clawbacks.
6. **Split Trial Abuse Prevention:**
   - *Pre-checkout:* Require verified email, block disposable email domains, check `has_used_trial` on `user.id` and `normalized_email`.
   - *Post-checkout:* Record payment card fingerprint on settlement to flag repeat-card trial abuse (`trial_abuse_flagged` audit log + clamp trial AI credits to `0`).

### Monetizing the 4 AI Endpoints vs. Local Tools & BYOK
Calibrated at **₱64.5 / \$1** (`~\$0.05` / `₱3.225` average upstream OpenRouter/Gemini cost per credit; Paddle `5% + \$0.50`; PayMongo GCash/Maya `2.5%`):

| Tier | Global (`USD`) | Philippines (`PHP`) | Local DTF + 300 DPI Exports | Monthly Managed AI Credits | BYOK (`byokSettings.ts`) | Concurrent Devices |
| --- | --- | --- | --- | --- | --- | --- |
| **Starter** *(Core Studio)* | **\$6.99/mo** *(or \$69/yr)* | **₱399/mo** *(or ₱3,990/yr; floor: ₱349)* | Unlimited (online-verified) | **20 credits/mo** | Locked (upgrade CTA) | 2 |
| **Pro** *(Creator / Active Shop)* | **\$14.99/mo** *(or \$149/yr)* | **₱899/mo** *(or ₱8,990/yr)* | Unlimited (online-verified) | **120 credits/mo** | Unlocked (browser-direct) | 3 |
| **Shop** *(Multi-Station Shop)* | **\$29.99/mo** *(or \$299/yr)* | **₱1,799/mo** *(or ₱17,990/yr)* | Unlimited (online-verified) | **300 credits/mo** | Unlocked (browser-direct) | 5 *(priority AI queue)* |
| **Top-Up Packs** | **\$5.99** (60) / **\$14.99** (180) | **₱349** (60) / **₱899** (180) | — | Non-expiring while subscribed | — | — |

- **FX & Margin Safeguards (USD AI COGS vs. PHP Revenue):**
  - **FX baseline (`₱64.5/\$1`, `₱3.225/credit`):** **Starter** can stay generously localized at `₱399/mo` (~81.3% worst-case GCash margin, ~89.4% typical) because local browser DTF/mockup/300 DPI processing has `~₱0` marginal server cost. **Pro (`₱899/mo`)**, **Shop (`₱1,799/mo`)**, and **Top-Up Packs (`₱349` / `₱899`)** stay within ~7–10% of FX parity so heavy AI burn stays protected even if USD/PHP climbs to `₱68–₱70`.
  - **Dynamic config-driven PHP pricing:** Store PHP amounts in gateway plans and server config (never hardcoded in frontend UI) and review PHP tiers whenever USD/PHP moves by more than **±5–8%**.
  - **Annual plans & BYOK gating:** Offer annual billing (~2 months free: `\$69` / `\$149` / `\$299`, `₱3,990` / `₱8,990` / `₱17,990`) to cut Paddle's `\$0.50` fixed transaction fee from 12×/yr (`\$6.00`) to 1×/yr (`\$0.50`), and keep BYOK locked to **Pro / Shop** so heavy AI users upgrade rather than staying on Starter forever.
  - **Trial guidance at \$6.99 entry price:** Prefer an interactive public demo or a paid `\$1–\$2` 7-day starter pass instead of a free trial with free AI credits, avoiding trial abuse and upstream API burn.

- **Credit Costs:** `/api/ai/remove-bg` = **1**; `/api/ai/upscale` (`transparent` = **1**, 4K modes = **2**); `/api/ai/edit` (`1K` = **1**, `2K` = **2**, `4K` = **3**); `/api/ai/vector` (`basic` = **1**, `premium` = **2**). Local tools/exports = **0 credits**.
- **Atomic Reserve → Settle / Refund + Reaper:** Lock `ai_credit_wallets` (`SELECT ... FOR UPDATE`), deduct `included_remaining` then `topup_remaining` (inserting one `debit_reserve` row per touched bucket), settle on valid image/SVG output, or refund immediately on error/safety-block/abort. Run a background reaper every 2 minutes to auto-refund `status = 'reserved'` rows older than 10 minutes (safely exceeding `server.requestTimeout = 360_000`) if Node restarts mid-request.
- **BYOK Evolution (`src/dtf/aiClient.ts`, `src/dtf/byokSettings.ts`, `src/components/PrepToolPopover.tsx`, `src/components/SettingsMenu.tsx`):** Default all AI tools to `/api/ai/*`; enable browser-direct `byokAiClient.ts` only when `entitlement.byokAllowed && userPref === 'byok'`. Namespace `ezdtf_byok_keys:<userId>` and purge `sessionStorage`/in-memory keys on Sign Out. Tighten `GET /api/ai/status` so unauthenticated callers do not see internal provider details.

---

## 6. Production Hardening Checklist & Environment Variables

- **Headers & App-Accurate CSP (`helmet`):**
  - `script-src 'self' 'wasm-unsafe-eval'` (`@pixagram/vtracer` WASM)
  - `worker-src 'self' blob:` (`src/dtf/upscale.worker.ts`)
  - `img-src 'self' blob: data:`
  - `connect-src 'self' blob: data:` *(required by `fetch(blobUrl)` in `src/dtf/sessionStorage.ts`; add OpenRouter/Gemini origins only while Pro/Shop BYOK is enabled)*
  - `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, `font-src 'self' https://fonts.gstatic.com data:` *(self-host fonts in prod if possible)*
  - `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`
- **Proxy, CSRF & Body Limits:**
  - `app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1))` + HSTS + HTTPS redirect at reverse proxy.
  - Global `express.json({ limit: '100kb' })`; mount `express.json({ limit: '25mb' })` **only** on `/api/ai/*`; mount `express.raw({ limit: '2mb' })` on webhook routes before `express.json`.
  - Validate `Origin` (fallback `Referer`) matches `APP_ORIGIN` + custom `X-Requested-With: ez-dtf-studio` header on all state-changing `/api/*` routes (excluding signed webhooks).
- **Runtime Hygiene & Logging:**
  - `zod` fail-fast env config (`server/config.ts`). Hard crash on boot if `DEV_AUTH_BYPASS === 'true'` when `NODE_ENV === 'production'` or `HOST` is non-loopback.
  - Wrap all Express 4 async handlers in `asyncHandler` + centralized JSON error handler; sanitize error logs at `server.ts:458` so upstream SDK headers/keys never leak.
  - Structured `pino` logging (redacting cookies, auth headers, `imageDataUrl`, API keys), `audit_logs`, `keepAliveTimeout = 65_000`, `headersTimeout = 66_000`, `/healthz`, `/readyz`.
- **Canonical `.env.example` Additions:**
  - Core: `APP_ORIGIN`, `SESSION_SECRET`, `TRUST_PROXY_HOPS="1"`, `DEV_AUTH_BYPASS="false"`
  - Auth & DB: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `REDIS_URL`
  - Global Billing (Paddle): `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_ENV`, `PADDLE_PRICE_STARTER_USD`, `PADDLE_PRICE_PRO_USD`, `PADDLE_PRICE_SHOP_USD`, `PADDLE_PRICE_STARTER_ANNUAL_USD`, `PADDLE_PRICE_PRO_ANNUAL_USD`, `PADDLE_PRICE_SHOP_ANNUAL_USD`, `PADDLE_PRICE_TOPUP_60`, `PADDLE_PRICE_TOPUP_180`
  - PH Billing (PayMongo / HitPay): `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, `PAYMONGO_PLAN_STARTER_PHP`, `PAYMONGO_PLAN_PRO_PHP`, `PAYMONGO_PLAN_SHOP_PHP`, `PAYMONGO_PLAN_STARTER_ANNUAL_PHP`, `PAYMONGO_PLAN_PRO_ANNUAL_PHP`, `PAYMONGO_PLAN_SHOP_ANNUAL_PHP`, `PAYMONGO_PRICE_TOPUP_60_PHP`, `PAYMONGO_PRICE_TOPUP_180_PHP` *(or equivalent HitPay/Xendit keys)*

---

## 7. Phased Implementation Roadmap

### Phase 1 — Server Refactor, Hardening & Dual-Bundle Split
- Modularize `server.ts` into `server/config.ts`, `server/middleware/{security,auth,rateLimit,asyncHandler}.ts`, and `server/routes/{health,ai}.ts` (gating `/api/ai/*` behind auth/entitlement + adding safe `DEV_AUTH_BYPASS` + `/api/dev/mock-entitlement` for fast local dev).
- Split Vite builds in `vite.config.ts` (`dist/public/` vs `dist/studio/` with `publicDir: false`), create `studio.html`, `src/entries/public.tsx`, `src/entries/studio.tsx`, add Windows-safe `scripts/build.mjs` + `tsup` server build in `package.json`, and switch Express dev middleware to `appType: 'custom'`.
- **Verify:** Unauthenticated `GET /studio` redirects to `/login`; `GET /studio/assets/*` returns `401` with `Cache-Control: private, no-store`; CSP works cleanly with `@pixagram/vtracer` WASM, `upscale.worker.ts`, and `fetch(blob:)`.

### Phase 2 — Postgres Schema, Auth BFF & Dual-Provider Billing
- Provision Supabase Auth + Postgres tables + `auth.users` → `public.users` trigger.
- Implement `server/routes/auth.ts` (Email+Password, 6-digit Email OTP for iOS PWA, PKCE Google OAuth, opaque cookie sessions, FIFO device cap, `GET /api/auth/entitlement`, `POST /api/export/authorize`).
- Implement `server/billing/provider.ts` + primary billing adapter(s) (`providers/paymongo.ts` and/or `providers/paddle.ts` — can ship Wave A with your first market and plug in Wave B right after with zero core changes), `server/routes/billing.ts` (`/checkout`, `/checkout/confirm`, `/portal`), and `server/routes/webhooks.ts`.
- **Verify:** Checkout redirect race handled via `/checkout/confirm`, duplicate webhook replay is idempotent, concurrent checkout lock prevents double subscriptions, device cap evicts oldest session with `401 SESSION_REVOKED`.

### Phase 3 — Online-Only PWA, Entitlement Heartbeat & Multi-User Client State
- Add `public/manifest.webmanifest`, `public/icons/*` (`any`, `maskable`, opaque `apple-touch-icon.png`), `public/sw.js` (network-only navigate + inline fallback), and `public/offline.html`; update `index.html`, `studio.html`, `src/index.css`.
- Implement `src/hooks/usePwaInstall.ts`, `src/auth/EntitlementProvider.tsx`, `src/hooks/useOnlineEntitlement.ts`, and `src/components/ConnectionLockOverlay.tsx`.
- Gate all 4 export paths (`src/App.tsx`, `MockupPreviewStage.tsx`, `PrepToolPopover.tsx`) with `POST /api/export/authorize`.
- Upgrade `src/dtf/sessionStorage.ts` (`ez-dtf-studio-db` v2 with `userId` scoping, purge legacy `'last-session'`, preserve drafts on lapse, non-destructive Sign Out + shared-PC wipe option) and wire `SettingsMenu.tsx` (Profile, Billing Portal, Active Devices, Sign Out).
- **Verify:** Lighthouse/Chrome PWA installability passes; dropping network triggers `ConnectionLockOverlay` or `/offline.html` with zero Studio shell cached; switching accounts never exposes another user's IndexedDB blobs.

### Phase 4 — Managed AI Credit Metering, Observability & Security Audit
- Wire atomic `ai_credit_wallets` + `ai_usage_ledger` reserve/settle/refund + 2-minute stale-reservation reaper into `server/routes/ai.ts`.
- Add `src/dtf/aiClient.ts`, update `src/dtf/byokSettings.ts` (`userId` namespacing + Sign-Out purge), and update `PrepToolPopover.tsx` + `SettingsMenu.tsx` for Managed Credits vs. Pro/Shop BYOK mode.
- Enable Redis distributed rate limiting, `pino` structured logging + `audit_logs`, and automated tests for auth, CSP, CSRF, webhooks, and credit edge cases.

### Phase 5 *(Optional Post-Launch Scale)* — Server-Side 300 DPI Render Anchor & Cloud Sync
- Extract DOM-free pixel math from `src/dtf/dtfEngine.ts` into `src/dtf/dtfCore.ts` for a Node export worker (`POST /api/export/render`) and add S3/R2 + Postgres cloud project sync over `src/dtf/sessionStorage.ts`.
