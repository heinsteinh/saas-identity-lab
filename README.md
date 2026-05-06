# SaaS Identity Lab

A hands-on reference implementation of a **multi-tenant SaaS identity stack**, end to end. It shows how a real product authenticates a user in the browser, propagates that identity through a backend-for-frontend layer, and finally calls an internal gRPC service — with all the usual production concerns wired in: PKCE, audience-scoped tokens, role-based access control, tenant isolation, server-side sessions, and a custom-branded login experience.

The stack is intentionally small enough to read in an evening, but covers the moving parts you'd actually wrestle with on a real platform.

```
┌──────────────┐    OIDC + PKCE     ┌──────────────────┐
│  React SPA   │ ─────────────────► │     Keycloak     │
│  (web, 5173) │ ◄───── access ──── │    (8080)        │
└──────┬───────┘        token       └──────────────────┘
       │ Bearer JWT                          ▲
       │ (aud: saas-bff)                     │ JWKS
       ▼                                     │
┌──────────────┐  Bearer JWT       ┌──────────────────┐
│ Fastify BFF  │ ────────────────► │  gRPC Weather    │
│  (3000)      │  + x-tenant-id    │  Service (50051) │
└──────┬───────┘                   └──────────────────┘
       │ session id
       ▼
┌──────────────┐
│    Redis     │
│   (6379)     │
└──────────────┘
```

---

## What this project demonstrates

This is **not** a starter template — it's a concrete walkthrough of a few interlocking patterns that are easy to read about but tricky to wire together correctly the first time.

### 1. The Backend-for-Frontend (BFF) pattern with Keycloak

The browser never talks to the gRPC API directly. It authenticates against Keycloak (a public OIDC client with PKCE), then sends the access token to a Fastify BFF, which:

- verifies the JWT signature against Keycloak's JWKS endpoint;
- validates `iss`, `aud`, and `exp`;
- enforces role and tenant authorization;
- forwards the request to the gRPC service with the user's identity attached as gRPC metadata.

This is the layered model most modern SaaS products use: a thin browser client, an opinionated edge that knows about sessions and CORS, and stateless internal services that only trust short-lived JWTs.

### 2. OIDC done correctly for a public SPA

The React app uses [`keycloak-js`](https://www.npmjs.com/package/keycloak-js) configured for the **Authorization Code flow with PKCE (S256)** — no client secret, no implicit flow, no localStorage tokens that you'd later regret. Tokens are auto-refreshed by `keycloak.updateToken(30)` before each backend call.

### 3. Audience-scoped tokens (the right way)

Keycloak issues a single access token, but it carries **multiple audiences**:

```json
"aud": ["saas-bff", "saas-grpc-api"]
```

Each downstream service validates **its own** audience, so a token minted for the BFF is also accepted by the gRPC API but would be rejected by some unrelated future service. This is implemented with **Audience protocol mappers** on the `saas-web` client in `infra/keycloak/realm-export.json`.

### 4. Multi-tenant claims

Each user has a `tenant_id` Keycloak user attribute. A `oidc-usermodel-attribute-mapper` lifts it into the access token as a claim. Both BFF and gRPC API enforce tenant isolation: the BFF refuses requests with a missing tenant, and the gRPC service throws `PERMISSION_DENIED` if the requested tenant doesn't match the caller's claim.

### 5. Role-based access control across two boundaries

Realm roles (`tenant_admin`, `tenant_billing`, `tenant_viewer`) are emitted in `realm_access.roles` on the JWT. Both the BFF (`requireRole`) and the gRPC service (`assertAnyRole`) check them independently — defense in depth.

### 6. Session-backed BFF (Redis)

Even though the browser holds the JWT, the BFF keeps a Redis-backed session for things you don't want to read out of a token on every request (cached profile, feature flags, tenant settings). The BFF is the only thing that talks to Redis.

### 7. gRPC with auth metadata propagation

The BFF acts as a gRPC client, attaching `authorization: Bearer <token>` and `x-tenant-id: <id>` as gRPC metadata. The server reads them off `call.metadata`, verifies the JWT against the same JWKS, and re-checks the tenant — never trusting the BFF blindly.

### 8. Custom Keycloak login theme

A minimal CSS-only theme (`infra/keycloak/themes/saas-platform`) extends `keycloak.v2`, hot-reloads in dev, and matches the SPA's slate/blue Tailwind palette so the login page feels like part of the same product.

---

## Key learning points

If you work through this lab, here's what should click into place:

- **Why a public SPA never gets a client secret.** PKCE replaces it; the proof of possession comes from the code verifier, not a shared secret your dev tools can trivially leak.
- **Why `aud` matters.** A token without an audience claim is technically valid but tells you nothing about *who it's for*. Most painful auth bugs in microservice systems come from sloppy audience handling. This lab shows the correct fix.
- **The difference between `azp` and `aud`.** `azp` is the client that requested the token (`saas-web`). `aud` is the resource it's intended for (`saas-bff`, `saas-grpc-api`). Validate the right one.
- **Why role checks belong in every service**, not just at the edge. The BFF is not a security boundary; the network is. The gRPC service must verify the same JWT.
- **How JWKS rotation works.** Both services use `createRemoteJWKSet` from `jose` so they pick up Keycloak's signing key rotation automatically — no manual key copying.
- **Realm-as-code.** The realm definition lives in `infra/keycloak/realm-export.json` and is imported on first container init. This makes the identity setup reproducible — but means schema changes require a Keycloak DB volume wipe (or an admin-API call) to take effect.
- **Theme inheritance vs forking.** Extending `keycloak.v2` and shipping only an override stylesheet is far less brittle than copying the parent theme and chasing upstream changes.
- **Token-lifecycle plumbing in the SPA.** `keycloak.updateToken(30)` before each backend call is the simple pattern that prevents 401s on long-lived tabs.
- **Monorepo discipline with pnpm workspaces.** Three apps (`web`, `bff`, `grpc-api`) plus a `packages/shared` slot, all driven from a single `pnpm dev:*` command at the root.

---

## Tech stack

| Layer | Tech |
|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS v4, `keycloak-js` |
| BFF | Fastify 5, `@fastify/session`, `@fastify/cookie`, `@fastify/cors`, `jose`, ioredis, `@grpc/grpc-js` |
| Internal API | gRPC (`@grpc/grpc-js`), proto-loader, `jose` |
| Identity | Keycloak 26 with custom realm import + custom login theme |
| Storage | Postgres 16 (Keycloak DB), Redis 7 (BFF sessions) |
| Dev workflow | pnpm workspaces, `tsx watch`, Docker Compose |

---

## Project structure

```
saas-identity-lab/
├── apps/
│   ├── web/                          # React + Vite SPA (port 5173)
│   │   ├── src/
│   │   │   ├── App.tsx               # profile + weather UI
│   │   │   ├── keycloak.ts           # keycloak-js config
│   │   │   ├── main.tsx              # bootstrap + keycloak.init
│   │   │   └── index.css             # Tailwind entry
│   │   └── vite.config.ts            # @tailwindcss/vite plugin
│   ├── bff/                          # Fastify backend-for-frontend (port 3000)
│   │   └── src/
│   │       ├── server.ts             # Fastify routes (/api/me, /api/weather)
│   │       ├── auth.ts               # JWT verification + role checks
│   │       └── grpc-client.ts        # gRPC client to weather service
│   └── grpc-api/                     # gRPC weather service (port 50051)
│       ├── src/
│       │   ├── server.ts             # gRPC server
│       │   └── auth.ts               # JWT verification + tenant/role checks
│       └── proto/
│           └── weather.proto         # service definition
├── infra/
│   └── keycloak/
│       ├── realm-export.json         # realm-as-code (clients, roles, users, mappers)
│       └── themes/
│           └── saas-platform/        # custom login theme
│               └── login/
│                   ├── theme.properties
│                   └── resources/css/theme.css
├── packages/
│   └── shared/                       # reserved for cross-app types/utilities
├── docker-compose.yml                # Keycloak + Postgres + Redis
├── pnpm-workspace.yaml
└── package.json                      # root scripts: dev:web, dev:bff, dev:grpc
```

---

## Setup for new contributors

### Prerequisites

- **Node.js 22.x** (tested with v22.20). Use `nvm` if you juggle versions.
- **pnpm 10.x** — `corepack enable && corepack prepare pnpm@10.33.2 --activate`
- **Docker Desktop / OrbStack** with Compose v2
- **A free port 50051** on macOS. If you have Multipass installed, it claims this port via launchd. Either pick a different `GRPC_PORT` or temporarily unload it:
  ```bash
  sudo launchctl unload /Library/LaunchDaemons/com.canonical.multipassd.plist
  # later, to restore:
  sudo launchctl load /Library/LaunchDaemons/com.canonical.multipassd.plist
  ```

### 1. Clone and install

```bash
git clone <repo-url> saas-identity-lab
cd saas-identity-lab
pnpm install
```

### 2. Start the infrastructure

```bash
docker compose up -d
```

This brings up:

| Service | Host port | Purpose |
|---|---|---|
| `keycloak` | 8080 | Identity provider (admin console at `/admin`, admin/admin) |
| `keycloak-db` | 5433 | Postgres for Keycloak |
| `redis` | 6379 | BFF session store |

The `saas-platform` realm is imported on first start from `infra/keycloak/realm-export.json`, including:

- Three OIDC clients: `saas-web` (public, PKCE), `saas-bff` (confidential), `saas-grpc-api` (bearer-only)
- Three realm roles: `tenant_admin`, `tenant_billing`, `tenant_viewer`
- Two seeded users (see below)
- Audience and tenant-id protocol mappers on `saas-web`
- The custom login theme

> **Heads-up:** the realm is only imported when the Keycloak DB is empty. To re-apply changes to `realm-export.json`, run `docker compose down -v && docker compose up -d` (this drops the `keycloak_db_data` volume). Alternatively, edit the realm via the admin console or admin API and skip the wipe.

### 3. Run the three dev servers

Each in its own terminal (or `&` them in the background):

```bash
# Terminal 1 — gRPC weather service
pnpm dev:grpc

# Terminal 2 — Fastify BFF
pnpm dev:bff

# Terminal 3 — React SPA
pnpm dev:web
```

All three use `tsx watch` / Vite, so saves trigger an auto-restart.

### 4. Try it in the browser

Open <http://localhost:5173/>.

You'll see the SPA's landing card. Click **Login with Keycloak** — you'll be redirected to the themed login page.

Sign in with one of the seeded users:

| Username | Password | Role | Tenant |
|---|---|---|---|
| `admin@example.com` | `Password123!` | `tenant_admin` | `tenant_a` |
| `viewer@example.com` | `Password123!` | `tenant_viewer` | `tenant_a` |

After login the SPA shows your profile (email, subject, tenant, roles) and a **Get current weather** button that calls `BFF /api/weather → gRPC GetCurrentWeather`. Both users have access to weather; if you remove their roles or change `tenantId`, you'll see the corresponding 403 / `PERMISSION_DENIED`.

---

## Useful commands

| Task | Command |
|---|---|
| Tail BFF logs | `docker compose logs -f keycloak` (similar pattern for others; dev servers log to your terminal) |
| Re-import realm (destructive) | `docker compose down -v && docker compose up -d` |
| Inspect what's on a port | `lsof -i :PORT` (or `sudo lsof -i :PORT` for launchd-owned sockets) |
| Get an admin API token | `curl -s -X POST http://localhost:8080/realms/master/protocol/openid-connect/token -d grant_type=password -d client_id=admin-cli -d username=admin -d password=admin` |
| Live-edit Keycloak theme | Edit `infra/keycloak/themes/saas-platform/login/resources/css/theme.css` and hard-refresh the login page (no restart needed; `start-dev` disables the theme cache) |

---

## Configuration knobs

| Variable | Default | Where it's read |
|---|---|---|
| `GRPC_PORT` | `50051` | Both `apps/grpc-api/src/server.ts` (bind) and `apps/bff/src/grpc-client.ts` (connect target fallback) |
| `GRPC_TARGET` | `localhost:${GRPC_PORT}` | `apps/bff/src/grpc-client.ts` — full host:port override for pointing the BFF at a remote gRPC instance |

There is intentionally no `.env` file in this lab; both services read `process.env.*` directly. Add a dotenv loader or shell-level exports if you want to change defaults.

---

## Where to go next

Good follow-up exercises if you want to extend the lab:

- Add a `tenant_b` user and a `/api/admin` route that requires `tenant_admin` to prove the role check works.
- Wire up Keycloak's **client scopes** so the `tenant_id` claim is only included when an explicit `tenant` scope is requested.
- Add **token introspection** to the gRPC API for revocation checks (instead of just verifying the JWT signature).
- Replace `keycloak-js` with [`oidc-client-ts`](https://github.com/authts/oidc-client-ts) to see what a vendor-agnostic OIDC client looks like.
- Containerize the three apps and run them inside the same Compose network as Keycloak, switching internal URLs from `localhost` to service names.
- Add a second tenant and demonstrate cross-tenant request rejection in the gRPC layer.
- Add Playwright tests that drive the full login → API call flow.

---

## License

This project is published as a learning artifact. Use it, fork it, learn from it.
