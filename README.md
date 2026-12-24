# Mesa de ayuda

Customer support platform built as a portfolio project, a Zendesk/Freshdesk-style helpdesk at a
smaller scale. Customers open tickets from a portal and chat with the agent in real time; agents
work a shared inbox organized by departments and teams, with priorities, SLA timers and automatic
assignment; supervisors follow the team's performance on a dashboard.

**Live demo: <https://mesadeayuda.alexis-cruz.website>** · API docs:
[`/api/v1/docs`](https://mesadeayuda.alexis-cruz.website/api/v1/docs)

The UI is in Spanish (the target market is Argentina); code, API and docs are in English.

![Performance dashboard](docs/screenshots/dashboard.png)

| Agent inbox                                            | Ticket in the agent console                                    |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| ![Agent inbox](docs/screenshots/inbox.png)             | ![Agent ticket view](docs/screenshots/ticket-agent.png)        |
| **Customer portal**                                    | **Dark mode**                                                  |
| ![Customer ticket](docs/screenshots/ticket-portal.png) | ![Dashboard in dark mode](docs/screenshots/dashboard-dark.png) |

## Try it

The login page has one-click buttons for each role. The demo is alive: simulated customers and agents
open tickets, chat and miss an SLA now and then while you look. Sign in as one of them and that person
stops acting on their own until you sign out (the admin stops nobody). Everything is deleted and
seeded again every midnight, Argentina time.

| Role       | Email                         | Password    | What to look at                                  |
| ---------- | ----------------------------- | ----------- | ------------------------------------------------ |
| Admin      | `admin@demo.mesadeayuda`      | `Demo1234!` | Users, departments, SLA policies, business hours |
| Supervisor | `supervisor@demo.mesadeayuda` | `Demo1234!` | Dashboard, every team's tickets, routing rules   |
| Agent      | `agente@demo.mesadeayuda`     | `Demo1234!` | Inbox, replies, internal notes, SLA timers       |
| Customer   | `cliente@demo.mesadeayuda`    | `Demo1234!` | Portal: open a ticket and chat with the agent    |

Open the customer and the agent in two browser windows (one of them private) to watch messages,
typing indicators and status changes arrive live.

To try the chat widget as a visitor, open the [sample site](https://mesadeayuda.alexis-cruz.website/demo)
and answer from the console as the supervisor.

## Features

- **Customer portal**: open tickets with attachments, follow the conversation live, mark a ticket
  as solved, reopen it within the configured window.
- **Agent console**: inbox with saved views (mine, unassigned, SLA at risk, breached), filters,
  global search (`Ctrl K`), public replies and internal notes, set the status when sending,
  tags, activity log, customer profile with their other tickets.
- **Routing and assignment**: rules route new tickets by category, channel or keywords to a
  department and team; each team assigns round-robin, by load or manually.
- **SLA**: first-response and resolution targets per priority, measured in business minutes
  (the configured business hours), paused while waiting on the customer; a job flags tickets at risk
  and breached ones and notifies the assignee and supervisors.
- **Chat widget**: any site adds it with one `<script>`; visitors chat live and each conversation is
  a ticket. Typed emails are unverified, so the console flags them.
- **Tickets by email**: a message to the support address opens a ticket with its attachments, and
  writing again in the thread adds to it. Automatic replies and lists are ignored.
- **AI (Google Gemini)**: classifies new tickets before the routing rules run, and drafts a reply
  the agent reviews before sending.
- **Notifications**: in-app notifications in real time; emails only for ticket created, ticket
  resolved and password reset (replies are announced in-app, so long threads don't flood inboxes).
- **Dashboard**: created vs. resolved, first-response and resolution times, SLA compliance against
  a 90 % goal, backlog by status, agent ranking and SLA by priority and team, with the previous
  period for comparison. Agents see their own numbers.
- **Canned responses**: shared and personal replies with variables (`{{customer.firstName}}`,
  `{{ticket.number}}`…), inserted from the composer with a searchable picker.
- **Full-text search** in Spanish (accents and word forms don't matter), with the matches
  highlighted in the inbox.
- **Customer satisfaction**: customers rate a resolved ticket from 1 to 5; the average shows on the
  dashboard and per agent.
- **Ticket lifecycle**: resolved tickets close by themselves after a configurable number of days;
  urgent tickets that breach their SLA move to another agent of the team; duplicates can be merged
  into the customer's other ticket.
- **CSV export** of the period's tickets from the dashboard, and **holidays** in the business hours.
- **No lost work**: leaving a form with unsaved changes asks first, with the option to save; every
  screen has a refresh button and loads with skeletons shaped like its content.
- **Installable (PWA)**: each role installs its own app from a banner or the account menu.
- **Works offline**: without a connection a banner says so, recent and visited tickets stay readable,
  and replies, internal notes and new tickets wait on the device and are sent once, by themselves, on
  reconnection. The saved data expires after 7 days and is deleted on sign-out.
- **Roles**: admin, supervisor, agent and customer, checked by the API on every endpoint.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    Portal[Customer portal]
    Console[Agent console]
  end
  Caddy[Caddy<br/>TLS, reverse proxy]
  Web[Next.js<br/>App Router]
  API[Express API<br/>REST /api/v1]
  WS[Socket.IO]
  Jobs[node-cron jobs<br/>SLA check, assignment queue]
  DB[(PostgreSQL<br/>Prisma)]
  Cache[(Redis<br/>read cache)]
  R2[(Cloudflare R2<br/>attachments)]
  Mail[Resend<br/>emails in and out]
  AI[Google Gemini]
  Site[Any site<br/>widget.js]

  Portal & Console -->|HTTPS| Caddy
  Caddy -->|pages| Web
  Caddy -->|/api, /socket.io| API
  API --- WS
  API --- Jobs
  API --> DB
  API --> Cache
  API -->|presigned URLs| R2
  API --> Mail
  Mail -->|signed webhook| API
  API --> AI
  Site -->|iframe /widget| Caddy
  Portal & Console -.->|upload / download| R2
```

The API process holds Express, Socket.IO and the background jobs. Services publish domain events
(`ticket.created`, `message.created`, `ticket.resolved`, …) on an in-process event bus; realtime
broadcasts, notifications and emails subscribe to it, so the ticket logic knows nothing about them.

| Path              | What it holds                                                              |
| ----------------- | -------------------------------------------------------------------------- |
| `apps/web`        | Next.js (App Router), Tailwind CSS, TanStack Query, Recharts, Sonner       |
| `apps/api`        | Express 5, Prisma (PostgreSQL), Socket.IO, Zod, pino, node-cron, S3 client |
| `packages/shared` | Zod schemas, enums, permissions and types shared by web and API            |
| `packages/config` | Shared TypeScript and ESLint configuration                                 |
| `e2e`             | Playwright end-to-end tests                                                |
| `deploy`          | Docker Compose, Caddy site, deploy, backup and VPS setup scripts           |

## Technical decisions

- **Express instead of NestJS.** The domain is small enough that a module per feature (routes →
  service → repository) with explicit dependency wiring in `app.ts` is easier to read than a DI
  container, and every request goes through the same `authenticate` / `authorize` / `validate`
  middlewares.
- **One schema for both ends.** Request and response shapes live in `packages/shared` as Zod
  schemas: the API validates with them, the web forms use them with React Hook Form, and the
  OpenAPI document at `/api/v1/docs` is generated from them, so the docs can't drift.
- **Messages go through REST, Socket.IO only broadcasts.** Sending a message is a regular `POST`
  (validation, permissions, retries and errors behave like any other request); the socket only
  pushes the result to the ticket's room. A dropped socket never loses a message: the client
  refetches when it reconnects.
- **SLA in business minutes.** Due dates are computed by walking the business hours in their time
  zone, and the clock pauses in _pending_ and _on hold_. The calculation is a pure module with its
  own unit tests (weekends, DST changes, pauses across days).
- **Assignment without races.** Picking the next agent locks the team row with `SELECT … FOR
UPDATE`, so two tickets arriving at the same time never read the same round-robin pointer or
  agent load.
- **Idempotent jobs.** The SLA check and the assignment queue run every minute without overlapping;
  each run only acts on rows whose state still needs it, so a repeated or late run does no harm.
- **Reports in SQL.** The dashboard numbers are aggregated in PostgreSQL (`generate_series` for empty
  days, day buckets in the viewer's time zone) instead of loading tickets into memory.
- **An optional cache.** Redis keeps the reads that repeat a lot and change little (settings, catalog,
  teams, dashboard) and every write drops its group. If Redis is down the API reads from PostgreSQL;
  tickets and messages are never cached.
- **Short-lived access tokens.** A 15-minute JWT in memory plus a rotating refresh token in an
  `httpOnly` cookie; reusing a rotated refresh token revokes every session of its owner.
- **Shared storage, own prefix.** Attachments go to a Cloudflare R2 bucket shared with other
  projects; every key lives under `soporte/{env}/…` and uploads use presigned URLs, so files never
  pass through the API.

- **A widget token opens one ticket.** Anyone can type someone else's email in the chat, so the token
  works for that conversation only, the rest of the API rejects it, and answers never include stored
  customer data. The widget runs in an iframe on the API's origin, so CORS stays closed.
- **Webhooks are stored first.** The inbound email webhook checks the signature, saves a row and
  answers; the work happens later with retries, and closing the row in the ticket's transaction keeps
  a repeated event from opening two tickets.
- **A demo that plays itself.** With `DEMO_MODE=true` a cycle of a few seconds looks at the tickets and
  does what should have happened by now, through the same services as a real user. The story of each
  ticket and its delays derive from a hash of its id, so there is nothing to store, the seed and the
  simulator agree, and a restart neither loses nor repeats a step.
- **AI never blocks a ticket.** If Gemini fails, runs out of quota or takes over 6 seconds, the ticket
  is created unclassified. Google may use free-tier content to improve its products, so names,
  companies and internal notes are never sent, and emails and long numbers are masked.

## Local setup

Requirements: Node.js 22, pnpm 9 and Docker.

```bash
pnpm install
pnpm db:up                                  # PostgreSQL 17 on localhost:5434 and Redis on localhost:6380
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
pnpm db:migrate                             # applies the Prisma migrations to helpdesk
pnpm db:seed                                # demo users and ~4,700 tickets over the last 90 days
pnpm dev                                    # web on http://localhost:3002, API on http://localhost:4002
```

To see the demo move by itself, set `DEMO_MODE=true` in `apps/api/.env`. It deletes all the local data
and the files under `soporte/dev/` once a day.

API docs run locally at <http://localhost:4002/api/v1/docs>. Without `RESEND_API_KEY` emails are
written to the API log; without R2 credentials attachments are disabled.
AI needs `GEMINI_API_KEY`; tickets by email need `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and
`INBOUND_EMAIL_ADDRESS` (see [`deploy/README.md`](deploy/README.md)). Without them those features stay off.

| Script            | What it does                                                          |
| ----------------- | --------------------------------------------------------------------- |
| `pnpm dev`        | Runs web and API in watch mode                                        |
| `pnpm build`      | Builds every package                                                  |
| `pnpm lint`       | ESLint in every package                                               |
| `pnpm typecheck`  | TypeScript in every package                                           |
| `pnpm test`       | Vitest (the API tests run against `helpdesk_test`)                    |
| `pnpm test:e2e`   | Playwright against the seeded `helpdesk` database (reuses `pnpm dev`) |
| `pnpm format`     | Prettier                                                              |
| `pnpm db:up`      | Starts the development PostgreSQL and Redis containers                |
| `pnpm db:migrate` | Creates/applies migrations in development                             |
| `pnpm db:seed`    | Wipes the demo tables and loads the demo data                         |
| `pnpm db:reset`   | Drops the development database and re-applies migrations              |

Run `pnpm --filter @helpdesk/e2e exec playwright install chromium` once before the first E2E run.

## Testing and CI

- **Unit and integration tests** (Vitest): business-time and SLA calculations, permissions,
  assignment, and the API endpoints against a real PostgreSQL database.
- **End-to-end** (Playwright): the customer opens a ticket in the portal, the agent replies from the
  console, and the reply reaches the portal live without a reload; a visitor does the same from the
  chat widget. Also the unsaved changes warning, the refresh button, and working offline: that one
  needs the production build (`pnpm build`, then `start` in both apps), not `pnpm dev`.
- **GitHub Actions**: format, lint, typecheck, tests and build on every pull request; the E2E job
  seeds a database and runs against the production builds; pushes to `main` deploy to the VPS.

## Deployment

A VPS shared with other portfolio projects runs the app with Docker Compose behind Caddy: an API
image, a one-off `migrate` image for Prisma migrations and the seed, and the Next.js standalone
server and a small Redis of its own, with a PostgreSQL database and user of its own on the shared server and a daily backup to
R2. See
[`deploy/README.md`](deploy/README.md).
