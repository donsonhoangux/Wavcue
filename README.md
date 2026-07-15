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
- **Pro ($9/mo)** — everything in Free, plus unlimited setlist songs and one-click Spotify playlist import.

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
  the JSON API, and proxies song search to Spotify (if configured) or iTunes.
- `db.js` — the data layer, built on Node's built-in `node:sqlite`. Stores everything in `data.sqlite`
  in the project folder, scoped by `user_id` so each DJ's queue/setlist/now-playing is isolated from
  every other DJ's. This file is your entire database — back it up like any other file. Restarting the
  server does **not** clear it (this is the big change from the original single-tenant prototype).
- `auth.js` — password hashing (`scrypt`) and signed session cookies (HMAC-SHA256). No third-party auth
  library — just Node's built-in `crypto`.
- `public/home.html` — marketing/pricing page.
- `public/signup.html` + `signup.js`, `public/login.html` + `login.js` — account creation and login.
- `public/dashboard.html` + `dashboard.js` — the authenticated DJ dashboard (was `dj.html`/`dj.js` in the
  old single-tenant version). Talks to `/api/my/*` and `/api/account/*`.
- `public/guest.html` + `guest.js` — the per-DJ guest page (was `index.html`/`app.js`). Reads the slug
  from the URL (`/dj/<slug>`) and talks to `/api/dj/<slug>/*`.

## API shape

- `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` — account.
- `POST /api/account/plan` — mock plan change (`{ "plan": "free" | "pro" }`).
- `GET /api/dj/:slug/info|queue|setlist|now-playing`, `POST /api/dj/:slug/queue|now-playing/hype` — public,
  guest-facing, scoped to one DJ by slug.
- `GET/POST/PATCH/DELETE /api/my/queue|setlist`, `GET /api/my/now-playing`,
  `POST /api/my/setlist/import-playlist` — authenticated, dashboard-facing, scoped to the logged-in DJ.
  Setlist writes enforce the 15-song Free cap; playlist import requires Pro.
- `GET /api/search?q=` — global song search (not tied to any DJ).

## Data & accounts

- **SQLite file on disk** (`data.sqlite`), created automatically on first run. Tables: `users`,
  `queue_items`, `setlist_items`, `now_playing`, `meta` (holds the session-signing secret so logins
  survive a restart). Delete `data.sqlite` to wipe everything and start fresh (useful in dev; **do not**
  do this in production).
- **Slugs** are the DJ's page URL segment (`/dj/mikespins`). Picked at signup, 3–30 chars, lowercase
  letters/numbers/hyphens. A handful of words are reserved (`api`, `admin`, `dashboard`, etc.) so they
  can't collide with the app's own routes.
- **Passwords** are hashed with `scrypt` + a random per-user salt — never stored in plain text.
- **Sessions** are a signed cookie (`userId.signature`), HttpOnly + SameSite=Lax, valid 30 days. No
  session table needed — validity is just an HMAC check against the secret in `data.sqlite`.

## Migrating from the old single-tenant version

If you were running the earlier prototype (`index.html`/`app.js` guest page, `dj.html`/`dj.js` dashboard,
one shared queue for everyone): those files have been replaced by the slug-based, multi-account versions
above and are no longer served. There's no data migration path from the old in-memory queue — it reset on
every restart anyway, so there's nothing to carry over. Sign up for a fresh account and you're good to go.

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
  you'd add an email-based reset flow (or manually update `data.sqlite`) for now.
- **No per-guest rate limiting.** Anyone can upvote/hype repeatedly from the same browser — fine for a
  casual party, add simple limits if you want it more airtight.
- **Needs internet for a few visual bits.** The Rajdhani Google Font and the QR code image
  (api.qrserver.com) load from the internet at runtime; both degrade gracefully if offline.
- **Single-process SQLite.** Fine for one server instance. If you ever need multiple app servers behind
  a load balancer, you'll want to move to a networked database (Postgres, etc.) instead of a local file.

## Deploying

Deploy `server.js`, `db.js`, `auth.js`, and `public/` to any Node host that supports Node 22.5+ (Render,
Railway, Fly.io, a VPS, etc.) with persistent disk so `data.sqlite` survives deploys/restarts. Point your
domain at it and DJs can sign up and share their `/dj/<slug>` links from anywhere.
#   W a v c u e  
 