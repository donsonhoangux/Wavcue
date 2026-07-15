# WavCue — DJ Song Requests (SaaS)

Every DJ gets their own account and their own request page (`/dj/<your-slug>`). Guests search for a song
— or pick from your curated setlist — and send it straight to your live queue. No app for guests to
install, and no shared queue between different DJs anymore: each account's data is fully isolated.

## Pages

- **`/`** — marketing home page with features + pricing.
- **`/signup`** — create an account: DJ/page name, page URL (slug), email, password, plan.
- **`/login`** — log back in.
- **`/dashboard`** — your DJ dashboard (requires login). Queue tab (live requests, sorted by votes,
  mark played/skip) and Setlist tab (search, add, vibe-tag songs, import a Spotify playlist). Also has a
  QR/link button for your guest page and an account button (plan, log out).
- **`/dj/<slug>`** — your guest-facing request page: Search / Setlist / Live Queue tabs, plus a
  persistent Now Playing deck with a 🔥 hype button. This is the link/QR code you share with your crowd.

## Plans

- **Free** — your own page, live queue + voting, Now Playing + hype, QR sharing, up to 15 setlist songs.
- **Pro ($10/mo)** — everything in Free, plus unlimited setlist songs, one-click Spotify playlist import,
  and the analytics dashboard.

**Payments are mocked for now.** The "Upgrade to Pro" button in the dashboard's account panel just flips
your plan in the database instantly — no real card is charged. See "Wiring up real payments" below for
how to swap in real Stripe billing later.

## Run it

Requires Node.js 22.5+ (uses the built-in `node:sqlite` module — no `npm install` needed).

```
node server.js
```

Then open http://localhost:3000/ and sign up for an account. The startup log confirms the URLs and
which song-search provider is active.

## How it works

- `server.js` — zero-dependency Node HTTP server. Routes marketing/auth/dashboard/guest pages, exposes
  the JSON API, and proxies song search to Spotify (if configured) or iTunes. Also includes a lightweight
  in-memory rate limiter on sensitive endpoints (login, signup, search, guest requests/votes).
- `db.js` — the data layer, built on Node's built-in `node:sqlite`. Stores everything in `data.sqlite`
  (or wherever `SQLITE_PATH` points), scoped by `user_id` so each DJ's queue/setlist/now-playing is
  isolated from every other DJ's. Back this file up like any other file — restarting the server does
  **not** clear it.
- `auth.js` — password hashing (`scrypt`) and signed session cookies (HMAC-SHA256), with the `Secure`
  cookie flag set automatically when served over HTTPS. No third-party auth library — just Node's
  built-in `crypto`.
- `public/home.html` — marketing/pricing page.
- `public/signup.html` + `signup.js`, `public/login.html` + `login.js` — account creation and login.
- `public/dashboard.html` + `dashboard.js` — the authenticated DJ dashboard. Talks to `/api/my/*` and
  `/api/account/*`. Includes Events, Branding, Print designer links, and the Pro-only Analytics view.
- `public/guest.html` + `guest.js` — the per-DJ guest page. Reads the slug from the URL (`/dj/<slug>`)
  and talks to `/api/dj/<slug>/*`.
- `public/print.html` + `print.js` — printable flyer/table-tent/card designer for a DJ's QR code.

## API shape

- `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` — account.
- `POST /api/account/plan` — mock plan change (`{ "plan": "free" | "pro" }`).
- `GET /api/dj/:slug/info|queue|setlist|now-playing`, `POST /api/dj/:slug/queue|now-playing/hype` — public,
  guest-facing, scoped to one DJ by slug.
- `GET/POST/PATCH/DELETE /api/my/queue|setlist`, `GET /api/my/now-playing`, `GET /api/my/analytics`,
  `GET/POST/PATCH /api/my/events`, `POST /api/my/branding`, `POST /api/my/print-settings`,
  `POST /api/my/setlist/import-playlist` — authenticated, dashboard-facing, scoped to the logged-in DJ.
  Setlist writes enforce the 15-song Free cap; playlist import and analytics require Pro.
- `GET /api/search?q=` — global song search (not tied to any DJ).

## Data & accounts

- **SQLite file on disk** (`data.sqlite` by default, or `SQLITE_PATH` if set), created automatically on
  first run. Tables: `users`, `queue_items`, `setlist_items`, `now_playing`, `events`, `meta` (holds the
  session-signing secret so logins survive a restart). Delete the SQLite file to wipe everything and
  start fresh (useful in dev; **do not** do this in production).
- **Slugs** are the DJ's page URL segment (`/dj/mikespins`). Picked at signup, 3–30 chars, lowercase
  letters/numbers/hyphens. A handful of words are reserved (`api`, `admin`, `dashboard`, etc.) so they
  can't collide with the app's own routes.
- **Passwords** are hashed with `scrypt` + a random per-user salt — never stored in plain text.
- **Sessions** are a signed cookie (`userId.signature`), HttpOnly + SameSite=Lax (+ Secure over HTTPS),
  valid 30 days. No session table needed — validity is just an HMAC check against the secret in the
  database.

## Wiring up real payments later

Right now `POST /api/account/plan` just updates the `plan` column directly — that's the entire "payment
flow." To go live with real billing:

1. Create a [Stripe](https://stripe.com) account, add a Product + Price for the Pro plan.
2. Replace the mock upgrade button's request with a call to create a Stripe Checkout Session
   (`stripe.checkout.sessions.create`) and redirect the browser to the returned URL.
3. Add a webhook endpoint (e.g. `POST /api/stripe/webhook`) that listens for
   `checkout.session.completed` / `customer.subscription.deleted` and calls `db.setUserPlan()` based on
   the event — this replaces the direct client-triggered plan flip.
4. Store the Stripe customer/subscription ID on the `users` row so you can look up billing status later.

This keeps the zero-npm-dependency philosophy for everything except Stripe itself, which you'd add with
`npm install stripe` at that point (or call Stripe's HTTP API directly with `fetch` to avoid it).

## Switching search to Spotify

The server can search Spotify's full catalog instead of iTunes — no code changes needed, just add your
own free API keys.

**1. Create a Spotify app** (free, takes a couple minutes)
- Go to https://developer.spotify.com/dashboard and log in with any Spotify account.
- Click **Create app**, fill in any name/description.
- For **Redirect URI**, enter `http://127.0.0.1:3000/callback` — this app doesn't use redirects, but
  Spotify requires one to save the form. Use the literal `127.0.0.1`, not `localhost` — Spotify rejects
  plain `localhost` now.
- Agree to the Developer Terms, click **Save**, then open **Settings** to see your Client ID and Secret.

**2. Add the keys to your project**
- Copy `.env.example` to a new file named `.env` in the project folder.
- Fill in:
  ```
  SPOTIFY_CLIENT_ID=paste_your_client_id_here
  SPOTIFY_CLIENT_SECRET=paste_your_client_secret_here
  ```
- Keep `.env` private (already excluded via `.gitignore`).

**3. Restart the server.** The startup log confirms which provider is active. If the keys are missing or
wrong, it automatically falls back to iTunes instead of breaking.

## Known limitations

- **Mock payments.** No real money moves yet — see "Wiring up real payments later" above.
- **No password reset flow.** If a DJ forgets their password there's currently no self-serve recovery;
  you'd add an email-based reset flow (or manually update the database) for now.
- **Needs internet for a few visual bits.** The Rajdhani Google Font and the QR code image
  (api.qrserver.com) load from the internet at runtime; both degrade gracefully if offline.
- **Single-process SQLite.** Fine for one server instance. If you ever need multiple app servers behind
  a load balancer, you'll want to move to a networked database (Postgres, etc.) instead of a local file.
- **In-memory rate limiting.** Resets on restart and isn't shared across multiple instances — fine for a
  single-server deployment, which is what this is built for.

## Deploying

Deploy `server.js`, `db.js`, `auth.js`, and `public/` to any Node host that supports Node 22.5+ (Render,
Railway, Fly.io, a VPS, etc.).

1. Push this project to a GitHub repo.
2. On Railway (or similar): "New Project" → "Deploy from GitHub repo" → select your repo.
3. Add a persistent volume mounted at `/data` so your database survives redeploys#   W a v c u e - w i t h - T i p  
 