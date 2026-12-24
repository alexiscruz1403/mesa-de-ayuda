# Mesa de ayuda

Customer support platform, like a small Zendesk: customers open tickets from a portal, a chat widget or by email, and agents answer them in real time from a shared inbox with priorities, SLA timers, routing rules and automatic assignment. Supervisors follow the team on a dashboard. The interface is in Spanish, for companies in Argentina.

**Demo:** [mesadeayuda.alexis-cruz.website](https://mesadeayuda.alexis-cruz.website) (the "Entrar como..." buttons in the login open each role with one click)

![Demo of a ticket: the customer opens it from the portal, it reaches the agent already assigned, the agent replies and resolves it, and the customer rates the service](.github/media/demo.gif)

One ticket across two screens: the customer opens it from the portal, the rules send it to a team and assign it, the agent replies and resolves it, and the customer rates the service. Nothing is reloaded: every change arrives over a socket.

## Stack

| Layer     | Technology                                                                                   |
| --------- | -------------------------------------------------------------------------------------------- |
| Web       | Next.js 16 (App Router), React 19, Tailwind CSS 4, TanStack Query, React Hook Form, Recharts |
| API       | Express 5, Prisma 7 (PostgreSQL 17), Redis 7 (ioredis), Zod, OpenAPI, node-cron, pino        |
| Real time | Socket.IO                                                                                    |
| Offline   | Custom service worker, IndexedDB (`idb-keyval`), TanStack Query persistence                  |
| Storage   | Cloudflare R2 (S3-compatible API, presigned URLs)                                            |
| Services  | Resend (emails in and out), Google Gemini (classification and suggested replies)             |
| Tests     | Vitest, Supertest, Testing Library, Playwright                                               |
| Tooling   | Strict TypeScript, pnpm workspaces, Turborepo, ESLint, Prettier                              |
| Infra     | Docker, Caddy, GitHub Actions, shared VPS                                                    |

## Features

- **Customer portal:** open tickets with attachments, follow the conversation live, mark a ticket as solved, reopen it within the configured window and rate the service from 1 to 5.
- **Agent console:** inbox with views (mine, unassigned, SLA at risk, breached), filters, public replies, internal notes, tags, activity log and the customer's other tickets. Duplicates can be merged.
- **Routing and assignment:** rules send new tickets to a team by category, channel, company or keywords, and each team assigns in turns, by load or by hand. Rules can be tried without creating a ticket.
- **SLA:** first response and resolution targets per priority, in business hours and with holidays. The clock stops while waiting for the customer. Tickets at risk or breached raise a notification, and breached urgent ones can move to another agent.
- **Chat widget:** any site adds it with one `<script>`, and each conversation is a ticket.
- **Tickets by email:** a message to the support address opens a ticket with its attachments, and replies in the thread add to it.
- **AI:** classifies new tickets before the rules run and drafts replies that the agent reviews before sending.
- **Search and canned responses:** full-text search in Spanish that ignores accents and word forms, and shared or personal replies with variables.
- **Dashboard:** created and resolved tickets, response times, SLA compliance, backlog, satisfaction and agent ranking against the previous period, with CSV export. Agents see their own numbers.
- **Administration:** users and roles, departments and teams, SLA and business hours, rules, categories, tags and company settings. Leaving a form with unsaved changes asks first.
- **Light and dark mode**, following the system by default.

### Gallery

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/inbox-dark.png">
        <img alt="Inbox with every ticket: status, priority, time left of the SLA and assigned agent" src=".github/readme/inbox-light.png">
      </picture>
      <p align="center">Inbox</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/ticket-dark.png">
        <img alt="Ticket in the console: the conversation with its activity log, the properties, the SLA and the customer" src=".github/readme/ticket-light.png">
      </picture>
      <p align="center">Ticket</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/dashboard-dark.png">
        <img alt="Dashboard with created and resolved tickets, response times, SLA compliance, satisfaction and backlog" src=".github/readme/dashboard-light.png">
      </picture>
      <p align="center">Dashboard</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/rules-dark.png">
        <img alt="Assignment rules in order, with their conditions and actions, and a form to try them" src=".github/readme/rules-light.png">
      </picture>
      <p align="center">Assignment rules</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/sla-dark.png">
        <img alt="SLA policies per priority with their response and resolution times, and the business hours" src=".github/readme/sla-light.png">
      </picture>
      <p align="center">SLA and business hours</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/widget-dark.png">
        <img alt="Site of a fictional shop with the chat widget open and a reply from support" src=".github/readme/widget-light.png">
      </picture>
      <p align="center">Chat widget</p>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/portal-tickets-dark.png">
        <img width="250" alt="Customer portal on a phone, with the open tickets and their status" src=".github/readme/portal-tickets-light.png">
      </picture>
      <p align="center">Portal: my tickets</p>
    </td>
    <td align="center" width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/portal-chat-dark.png">
        <img width="250" alt="Conversation of a ticket on a phone, between the customer and support" src=".github/readme/portal-chat-light.png">
      </picture>
      <p align="center">Portal: conversation</p>
    </td>
    <td align="center" width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/readme/agent-phone-dark.png">
        <img width="250" alt="Inbox of the agent on a phone, with filters and one card per ticket" src=".github/readme/agent-phone-light.png">
      </picture>
      <p align="center">Agent on a phone</p>
    </td>
  </tr>
</table>

The screenshots follow your GitHub theme. They are regenerated, like the GIF, with [`readme-screenshots.mjs`](e2e/scripts/readme-screenshots.mjs).

## Architecture

```mermaid
flowchart LR
  subgraph clients[Clients]
    portal[Customer<br/>portal]
    console[Staff<br/>console]
    site[Any site<br/>chat widget]
  end

  subgraph vps["VPS (Docker)"]
    caddy[Caddy<br/>HTTPS]
    web[Next.js 16<br/>web]
    subgraph api["Express 5 /api/v1"]
      rest[REST routes<br/>Zod + permissions]
      services[Domain services]
      jobs[Jobs<br/>SLA, assignment, email]
      bus((Event bus))
      ws[Socket.IO]
    end
    db[(PostgreSQL 17<br/>Prisma)]
    redis[(Redis 7<br/>read cache)]
  end

  r2[(Cloudflare R2<br/>attachments, backups)]
  resend[Resend<br/>emails in and out]
  gemini[Google Gemini]

  portal & console & site --> caddy
  caddy -- "/" --> web
  caddy -- "/api" --> rest
  caddy <-- "/socket.io" --> ws
  rest --> services
  jobs --> services
  services --> db
  services -. "optional cache" .-> redis
  services -- "after commit" --> bus --> ws
  services -- "presigned URLs" --> r2
  portal & console -. "direct upload and download" .-> r2
  bus --> resend
  resend -. "signed webhook" .-> rest
  services --> gemini
```

- **The domain knows nothing about sockets or emails:** services publish events such as `ticket.created` or `message.created`, and the gateway, the notifications and the emails subscribe to them.
- **One source of truth:** the Zod schemas in `packages/shared` validate the API requests and the web forms, and the OpenAPI document is generated from them.
- **Messages go through REST:** the socket only announces them, so a dropped connection never loses one.
- **SLA in business minutes:** due dates walk the business hours in their time zone, and pauses push them forward. The calculation is a pure module with its own tests.
- **Assignment without races:** choosing the next agent locks the team row with `SELECT … FOR UPDATE`, so two tickets arriving at once never read the same turn or load.
- **Repeatable jobs:** the SLA check, the assignment queue and the inbound emails run every minute without overlapping, and only touch the rows that still need it.
- **Webhooks are stored first:** the inbound email webhook checks the signature, saves a row and answers. The work happens later, with retries, and a repeated event never opens two tickets.
- **AI never blocks a ticket:** if Gemini fails or takes over 6 seconds, the ticket is created unclassified. Names, companies and internal notes are never sent.
- **Sessions:** a 15-minute JWT access token kept only in browser memory, and an opaque refresh token in an `httpOnly` cookie, stored as a hash and **rotated** on every use. Reusing a rotated token revokes every session.
- **A widget token opens one conversation:** nobody verified the email a visitor types, so the rest of the API rejects that token and the console flags the email.
- **Hardening:** permissions checked on every endpoint, rate limiting on login, widget, uploads and AI, Helmet, restricted CORS and a single error format, `{ error: { code, message, details } }`.

## Data model

The main entities. There are also tables for refresh and password tokens, read marks, notifications, canned responses, inbound emails and company settings.

```mermaid
erDiagram
  COMPANY |o--o{ CUSTOMER : ""
  CUSTOMER ||--o{ TICKET : opens
  DEPARTMENT ||--o{ TEAM : ""
  DEPARTMENT |o--o{ CATEGORY : "default for"
  TEAM ||--o{ TEAM_MEMBER : ""
  USER ||--o{ TEAM_MEMBER : ""
  TEAM |o--o{ TICKET : handles
  USER |o--o{ TICKET : "is assigned"
  CATEGORY |o--o{ TICKET : ""
  TICKET }o--o{ TAG : ""
  TICKET |o--o{ TICKET : "merged into"
  TICKET ||--o{ MESSAGE : ""
  TICKET ||--o{ TICKET_EVENT : "activity log"
  TICKET ||--o{ ATTACHMENT : ""
  MESSAGE |o--o{ ATTACHMENT : ""
  TICKET ||--o| CSAT_RATING : ""
  SLA_POLICY |o--o{ TICKET : ""
  BUSINESS_HOURS |o--o{ SLA_POLICY : ""
  BUSINESS_HOURS ||--o{ BUSINESS_HOUR_SLOT : ""
  BUSINESS_HOURS ||--o{ HOLIDAY : ""

  TICKET {
    bigint number "readable, from 1001"
    varchar subject
    ticket_status status
    ticket_priority priority
    ticket_channel channel
    timestamptz first_response_due_at
    timestamptz resolution_due_at
    timestamptz sla_paused_at
    sla_state sla_resolution_state
    tsvector search_vector "generated, in Spanish"
  }
  MESSAGE {
    author_type author_type "user, customer or system"
    text body "Markdown"
    boolean is_internal "staff only"
  }
  TICKET_EVENT {
    varchar type
    author_type actor_type
    jsonb data
  }
  TEAM {
    varchar name
    assign_strategy assign_strategy "in turns, by load or manual"
    uuid last_assigned_user_id
  }
  USER {
    citext email
    staff_role role "admin, supervisor or agent"
    presence_status presence
    int max_active_tickets
  }
  SLA_POLICY {
    ticket_priority priority
    int first_response_minutes
    int resolution_minutes
    boolean is_active
  }
  ASSIGNMENT_RULE {
    int position
    varchar match_mode "all or any"
    jsonb conditions
    jsonb actions
    boolean stop_processing
  }
```

PostgreSQL enforces the rules that matter, not only the API:

- A partial unique index allows a single active SLA policy per priority.
- `CHECK` constraints make the author of a message, an event or a file match its type, and each session belong to either a staff member or a customer.
- Others reject ratings outside 1 to 5, attachments over 10 MB, and business hours that end before they start.
- A GIN index serves the full-text search, and a partial index the queue of unassigned tickets of each team.

## Structure

```
apps/
  api/          Express: REST API, Socket.IO, jobs, Prisma, auth and live demo
    prisma/     schema, migrations and the files of the demo tickets
    src/        one module per feature (routes, service, repository)
    tests/      API tests against PostgreSQL
  web/          Next.js: portal (/portal), console (/app) and chat widget (/widget)
    public/     service worker, widget script and icons of the installable apps
packages/
  shared/       Zod schemas, enums, permissions, and real-time events and rooms
  config/       shared tsconfig and ESLint
e2e/            Playwright: tickets, chat widget, offline, installation and unsaved changes
  scripts/      generates the images in this README
deploy/         Docker Compose for the VPS, Caddy, deploy and backup scripts
Dockerfile      production images: api, migrate and web
```

## Installable apps (PWA)

Each role has its own app, with its name, home screen and shortcuts:

| App                          | For            | Opens at          | Manifest                |
| ---------------------------- | -------------- | ----------------- | ----------------------- |
| Mesa de ayuda Administración | Administrators | `/app/inbox`      | `/manifests/admin`      |
| Mesa de ayuda Supervisor     | Supervisors    | `/app/inbox`      | `/manifests/supervisor` |
| Mesa de ayuda Agente         | Agents         | `/app/inbox`      | `/manifests/agent`      |
| Mesa de ayuda Cliente        | Customers      | `/portal/tickets` | `/manifests/customer`   |

- A banner offers to install the app of the current role. **Instalar** opens the browser dialog; closing the banner hides it for 30 days on that device.
- The account menu also keeps an **Instalar la app** option.
- On iPhone and iPad, where a website cannot open the installation, the banner explains the steps.
- Installing grants no permissions: the API still controls access.

## Offline

| Without a connection                                      | What happens                                |
| --------------------------------------------------------- | ------------------------------------------- |
| Read recent and visited tickets, with their conversations | Works with the last saved data              |
| Reply, write an internal note or open a ticket            | Queued and sent when the connection returns |
| Attach files, change the status, reassign, merge or rate  | Needs a connection                          |
| Dashboard and administration                              | Needs a connection                          |

- Connectivity comes from `/api/v1/health`, not just the browser: a network that cannot reach the server also counts as offline.
- The app prepares itself while online: it saves the first 25 tickets of the person's list, unless the browser asks to save data. Up to 50 tickets stay in IndexedDB for 7 days or until sign-out.
- The queue sends in order and from a single tab. Each message or ticket carries its own id, so the API saves it once however many times it arrives.
- If the server rejects something, for example because the ticket was closed meanwhile, it stays in view to retry or discard.
- The service worker (`public/sw.js`) stores pages and their files. Nothing under `/api` is ever stored.

## Realtime

Socket.IO on the path `/socket.io`, same origin as the web.

| Room                | Who joins                                | Receives                                                      |
| ------------------- | ---------------------------------------- | ------------------------------------------------------------- |
| `user:{id}`         | Each staff member                        | `notification:new`, and changes in their tickets              |
| `customer:{id}`     | Each customer                            | `ticket:created` and `ticket:updated` of their tickets        |
| `team:{id}`         | The members of the team                  | Ticket and SLA events of the team                             |
| `tickets:any`       | Supervisors and administrators           | Ticket and SLA events of every team                           |
| `staff`             | All the staff                            | `presence:changed`                                            |
| `ticket:{id}`       | Whoever has the ticket open, if allowed  | `message:new`, `message:updated`, `message:read` and `typing` |
| `ticket:{id}:staff` | Staff with the ticket open               | Internal notes, and who is writing one                        |
| `widget:{id}`       | The visitor of that chat, with its token | `widget:updated` and `widget:typing`, without staff data      |

- The handshake validates the same JWT as the API, and joining a ticket checks its permissions again.
- Most events only say what changed. The web uses them to refresh TanStack Query data, and after a reconnection it asks for what it missed.
- Staff appear online while they have a tab open, and offline 30 seconds after closing the last one. Only online agents get tickets on their own.

## Cache

Redis keeps for a short time what is read often and changes little:

| Data                         | Kept for  |
| ---------------------------- | --------- |
| Company settings             | 5 minutes |
| Categories and tags          | 5 minutes |
| Departments and teams        | 5 minutes |
| Canned responses, per person | 5 minutes |
| Dashboard                    | 1 minute  |

- Every write to settings, categories, tags, departments, teams or canned responses drops its group, so the next read is up to date. The refresh button of each screen skips the cache.
- Tickets, messages, customers and notifications are never cached.
- It is optional: without `REDIS_URL`, or if Redis goes down, the API reads from PostgreSQL. `/api/v1/health` reports it in `cache` (`ok`, `down` or `off`).

## Live demo

With `DEMO_MODE=true`, the API simulates the customers and the staff (`modules/demo`). Every 15 seconds it does what is due, through the same services as the screens, so every action goes through permissions, stays in the activity log and arrives over the socket.

| Who         | What they do on their own                                                         |
| ----------- | --------------------------------------------------------------------------------- |
| Customers   | Open about 70 tickets on a weekday and 25 on a weekend day, reply and rate        |
| Agents      | Set the priority and tags, reply, write notes and resolve; some miss the SLA      |
| Supervisors | Send tickets without a team to one, reassign some and comment on the overdue ones |

- **When someone signs in, the simulation leaves that user alone**, and only that one. It takes over again on sign-out, or up to 20 minutes after the tab is closed. Administrators pause nothing.
- Delays and conversations derive from the id of each ticket, so a restart neither loses nor repeats a step.
- **Daily reset:** at midnight in Argentina all data and uploaded files are deleted and the seed is loaded again. If the API was off at that time, it does it on starting.

> `DEMO_MODE=true` deletes all the data of the database and the files in its R2 folder. Do not turn it on over data you want to keep.

## Local setup

Requirements: Node 22, pnpm 9 (`corepack enable`) and Docker.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
pnpm db:up          # PostgreSQL (helpdesk and helpdesk_test) and Redis in Docker
pnpm db:migrate     # applies the migrations
pnpm db:seed        # teams, rules, users and about 4,700 tickets from the last 90 days
pnpm dev            # web on http://localhost:3002, API on http://localhost:4002
```

- API docs: http://localhost:4002/api/v1/docs
- Healthcheck: http://localhost:4002/api/v1/health
- The ports (5434, 6380, 3002 and 4002) do not clash with the other portfolio projects.
- Running the seed again deletes everything and loads it from scratch.

Everything runs locally without external credentials:

| Without                                                                     | What happens                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------ |
| `R2_*`                                                                      | Attachments are disabled                         |
| `RESEND_API_KEY`                                                            | Emails are written to the API log                |
| Any of `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` or `INBOUND_EMAIL_ADDRESS` | Tickets by email are off                         |
| `GEMINI_API_KEY`                                                            | No automatic classification or suggested replies |
| `REDIS_URL`                                                                 | The API always reads from PostgreSQL             |

To see changes arrive live, open each screen in its own window, one of them private:

| Screen          | URL                                  | User          |
| --------------- | ------------------------------------ | ------------- |
| Customer portal | http://localhost:3002/portal/tickets | `cliente@`    |
| Agent console   | http://localhost:3002/app/inbox      | `agente@`     |
| Chat widget     | http://localhost:3002/demo           | None          |
| Every ticket    | http://localhost:3002/app/inbox      | `supervisor@` |

- `/demo` is the site of a fictional shop with the widget installed. Answer its chats as the supervisor, who sees every ticket.
- To reload pages offline, use the production build: `pnpm build`, then `pnpm --filter @helpdesk/api start` and `pnpm --filter @helpdesk/web start`.
- To watch the demo run on its own, set `DEMO_MODE=true` in `apps/api/.env`.

## Demo users

The login has one "Entrar como..." button per role. To sign in by hand, they all share the password `Demo1234!`.

| Role          | Email                         | Opens at                                                              |
| ------------- | ----------------------------- | --------------------------------------------------------------------- |
| Administrator | `admin@demo.mesadeayuda`      | `/app/inbox`, with everything                                         |
| Supervisor    | `supervisor@demo.mesadeayuda` | `/app/inbox`: every ticket, dashboard, teams, SLA and rules           |
| Agent         | `agente@demo.mesadeayuda`     | `/app/inbox`: the tickets of their teams (Nivel 1 and Cobranzas)      |
| Customer      | `cliente@demo.mesadeayuda`    | `/portal/tickets`; choose **Cliente** in the login to sign in by hand |

There are more accounts, such as `supervisor2@demo.mesadeayuda` or `agente2@` to `agente9@demo.mesadeayuda`, in other teams.

## Scripts

| Command                             | What it does                                                    |
| ----------------------------------- | --------------------------------------------------------------- |
| `pnpm dev`                          | Runs API and web in development mode                            |
| `pnpm build`                        | Production build                                                |
| `pnpm lint` / `pnpm typecheck`      | ESLint and TypeScript across the monorepo                       |
| `pnpm format` / `pnpm format:check` | Formats or checks with Prettier                                 |
| `pnpm test`                         | Unit and API tests (the API ones use `helpdesk_test`)           |
| `pnpm test:e2e`                     | Browser e2e tests over the seeded data; reuses `pnpm dev`       |
| `pnpm db:up` / `pnpm db:down`       | Starts or stops PostgreSQL and Redis in Docker                  |
| `pnpm db:migrate` / `pnpm db:seed`  | Migrations and demo data                                        |
| `pnpm db:reset`                     | Drops the development database and applies the migrations again |

Before the first e2e run, install the browser with `pnpm --filter @helpdesk/e2e exec playwright install chromium`.

## Testing and CI

- **Unit (Vitest):** business rules such as business hours, SLA, the rules engine, the demo simulation and email parsing, plus web components and logic, such as the offline queue.
- **API (Vitest and Supertest):** against a real PostgreSQL database, including sockets, permissions and assignment. The cache tests use a real Redis and are skipped without `REDIS_URL_TEST`.
- **Browser e2e (Playwright):** a ticket from the portal to the console and back, the chat widget, app installation, unsaved changes, and offline use and sync. The offline tests need the production build.
- **CI (GitHub Actions):** every pull request and every push to `main` runs the format check, lint, typecheck, tests, build and Playwright, with PostgreSQL and Redis as services.

## Deploy

Everything runs in Docker on a VPS shared with other portfolio projects, with Caddy handling HTTPS and a common PostgreSQL. Each push to `main` is deployed over SSH once the checks, tests and build pass: new images, migrations, fresh demo data and a final healthcheck. The database is backed up to R2 every day.

Details in [deploy/README.md](deploy/README.md).
