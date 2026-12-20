# ApnaStay

ApnaStay is India's zero-brokerage rental and co-living platform. This repository is the **frontend**: a Next.js (App Router) web app that tenants and property owners use to browse listings, manage bookings and visits, and list properties. All data and authentication come from the headless WordPress backend in the companion repo, [`amannex/apnastay-cms`](https://github.com/amannex/apnastay-cms).

## Tech stack

| Area | Technology |
| :--- | :--- |
| Framework | Next.js 16 (App Router, webpack for dev/analyze), React 19, TypeScript 5 |
| Styling | Tailwind CSS 3, `clsx`, `tailwind-merge` |
| Animation / 3D | Framer Motion, GSAP, Lenis (smooth scroll), Three.js with `@react-three/fiber` and `drei` |
| Maps | Leaflet (OpenStreetMap) by default; Google Maps / Places when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set |
| Icons | `lucide-react` |
| Linting | Oxlint |
| Hosting | Vercel |

## Getting started

Requirements: Node.js 20 or newer and npm.

```bash
git clone https://github.com/amannex/apnastay.git
cd apnastay
npm install
cp .env.example .env.local   # then adjust values
npm run dev
```

The dev server runs on [http://localhost:3000](http://localhost:3000). For full functionality, run the CMS locally as well (the defaults expect it on `http://localhost:8888`) or point the `NEXT_PUBLIC_*` URLs at `https://cms.apnastay.in`.

### Scripts

| Command | What it does |
| :--- | :--- |
| `npm run dev` | Start the Next.js dev server (`next dev --webpack`) |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | Run Oxlint |
| `npm run analyze` | Production build with the bundle analyzer (`ANALYZE=true`) |

There is no `test` script. The property-engine test files under `src/features/properties/__tests__/` are not wired into an npm script or test runner.

## Environment variables

Copy `.env.example` to `.env.local`. Names only are listed here; see `.env.example` and `src/config/site.ts` for defaults.

| Variable | Purpose |
| :--- | :--- |
| `NEXT_PUBLIC_SITE_URL` | Canonical frontend URL. Falls back to the Vercel URL, then `https://apnastay.in` in production, then `http://localhost:3000` |
| `NEXT_PUBLIC_WP_API_URL` | WordPress REST base (`.../wp-json`). Defaults to `https://cms.apnastay.in/wp-json` in production, `http://localhost:8888/wp-json` in dev |
| `NEXT_PUBLIC_APNASTAY_API_URL` | ApnaStay custom API base. Defaults to `<WP_API_URL>/apnastay/v1` |
| `NEXT_PUBLIC_WP_ADMIN_URL` | WordPress admin URL (admins are redirected here after login) |
| `WP_WEBHOOK_SECRET` | Shared secret for the `/api/revalidate-blog` webhook. **Set this explicitly in every deployed environment**: the code falls back to a hard-coded default if it is unset |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Optional. Enables Google Maps and Places autocomplete instead of Leaflet/OpenStreetMap |
| `MAINTENANCE_MODE` | Set to `true` to enable maintenance mode (see below) |
| `NEXT_PUBLIC_MAINTENANCE_MODE` | Alternative to `MAINTENANCE_MODE`; either one being `true` enables it |
| `MAINTENANCE_BYPASS_TOKEN` | Token for the maintenance bypass link. If unset, a built-in default is used, so set your own in production |

`MAINTENANCE_MODE`, `NEXT_PUBLIC_MAINTENANCE_MODE` and `MAINTENANCE_BYPASS_TOKEN` are read by `src/middleware.ts` but are not listed in `.env.example`.

## Relationship with the CMS (`apnastay-cms`)

The CMS is a WordPress install with the ApnaStay core plugin. The frontend talks to it over REST:

- **ApnaStay API** (`/wp-json/apnastay/v1`): auth (`/auth/login`, `/auth/register`, `/auth/logout`, `/auth/me`, `/auth/switch-role`, password reset), users, properties, and owner dashboard data. Used from `src/features/auth/api.ts` and `src/features/properties/`.
- **WordPress REST API** (`/wp-json`): journal/blog posts, fetched in `src/services/wordpressCms.ts` with 60-second ISR revalidation and static fallback articles if the CMS is unreachable.
- **Cache purge webhook**: the CMS calls `POST /api/revalidate-blog` with the header `x-apnastay-webhook-key` set to `WP_WEBHOOK_SECRET`. This revalidates `/journal` and `/journal/[slug]`.
- **Images**: `next.config.ts` allows remote images from `cms.apnastay.in`, `images.unsplash.com`, local CMS ports `8888`, and any other HTTPS host.

## Authentication and session cookies

- Auth requests use `credentials: 'include'`. The CMS issues the real **HttpOnly** `apnastay_session` cookie on its own host (`cms.apnastay.in`).
- The frontend host cannot see that cookie, so after `/auth/me` confirms a session, `src/lib/auth/session.ts` sets a non-secret **marker cookie** named `apnastay_session` (value `1`, 14 days, `SameSite=Lax`, `Secure` on HTTPS) on the frontend host. It only drives routing and UI; the CMS authorizes every API call.
- The marker is cleared on logout, and when `/auth/me` returns 401/403 or no user.
- `src/middleware.ts` and the server layouts for `(tenant)`, `(owner)` and `/list-apnastay` treat a user as signed in if `apnastay_session` is present (and not `deleted`) or a `wordpress_logged_in_*` cookie exists.
- Unauthenticated visits to `/dashboard/*` or `/owner/*` redirect to `/login?redirect=<path>` (or to `/register?role=property_owner` for `/properties/new`). Short aliases such as `/favorites`, `/my-visits`, `/profile` and `/owner/properties` redirect to their dashboard pages.
- After login, the role decides the landing page: tenants go to `/properties`, owners to `/owner/dashboard`, administrators to the WordPress admin.

## Maintenance mode

Set `MAINTENANCE_MODE=true` (or `NEXT_PUBLIC_MAINTENANCE_MODE=true`) and redeploy or restart. Behaviour, from `src/middleware.ts`:

- Pages redirect (307) to `/maintenance`.
- `/api/*` returns HTTP 503 JSON with `Retry-After: 3600`.
- Visit any URL with `?bypass=<MAINTENANCE_BYPASS_TOKEN>` to set a 24-hour HttpOnly bypass cookie (`apnastay_maintenance_bypass`) for yourself. Use `?bypass=off` or `?bypass=clear` to remove it.
- With maintenance mode off, `/maintenance` redirects to `/` outside development.

`NEXT_PUBLIC_MAINTENANCE_MODE` is inlined at build time for client code, so changing it needs a new build; the middleware also reads `MAINTENANCE_MODE` at runtime.

## Project structure

```
src/
├── app/                 # App Router routes
│   ├── (public)/        # properties, [city], [city]/[slug], about
│   ├── (auth)/          # login, register, forgot/reset password
│   ├── (tenant)/        # /dashboard/* (server-side auth guard)
│   ├── (owner)/         # /owner/dashboard/* (server-side auth guard)
│   ├── journal/         # CMS-backed blog
│   ├── api/revalidate-blog/  # ISR webhook for the CMS
│   ├── maintenance/     # maintenance page
│   └── cities, how-it-works, why-apnastay, who-we-are, list-apnastay, admin, ...
├── components/          # UI: hero, sections, layout, properties, auth, dashboard, ai, search
├── features/
│   ├── auth/            # API client, permissions, types
│   └── properties/      # property engine (Property > Unit > Bed), listing wizard, detail views, tests
├── lib/auth/            # session sync, role helpers, route guards
├── services/            # WordPress CMS client with fallbacks
├── config/site.ts       # single source of truth for URLs and env resolution
├── context/             # AppContext, AuthContext
├── data/, types/, views/, styles/, assets/
└── middleware.ts        # maintenance mode, route aliases, auth redirects
docs/                    # production checklist and property engine guide
```

## Deployment (Vercel)

The app is deployed on Vercel as a standard Next.js project (no `vercel.json`). Production serves from `https://apnastay.in`, with the CMS at `https://cms.apnastay.in`.

1. Import the repo in Vercel; the Next.js framework preset needs no custom build settings (`npm run build`).
2. Set the environment variables above in the Vercel project settings, especially `NEXT_PUBLIC_WP_API_URL`, `NEXT_PUBLIC_APNASTAY_API_URL`, `NEXT_PUBLIC_WP_ADMIN_URL`, `NEXT_PUBLIC_SITE_URL` and `WP_WEBHOOK_SECRET`.
3. Toggle `MAINTENANCE_MODE` there to take the site down or bring it back.
4. Configure the CMS webhook to call `https://<frontend-host>/api/revalidate-blog` with the secret header.
5. Because the CMS and frontend are on different hosts, the CMS must allow credentialed CORS requests from the frontend origin for cookie auth to work.

## Contributing

Work on a feature branch rather than `main`, and run `npm run lint && npm run build` before opening a pull request. See `.agents/AGENTS.md` for the repository's agent rules and `docs/` for deeper guides.

## License

© 2026 ApnaStay. All rights reserved.
