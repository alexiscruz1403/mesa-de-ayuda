# HelpDesk

Customer support platform (portfolio project): a customer portal to open tickets and chat in real
time, an agent console organized by departments and teams, SLA tracking with business hours and
automatic ticket assignment.

> Work in progress. This is **stage 0** of the roadmap: the monorepo foundation. The full README
> (screenshots, architecture diagram, demo credentials) arrives with the MVP.

## Stack

- **apps/web**: Next.js (App Router), Tailwind CSS, shadcn/ui, TanStack Query, Sonner.
- **apps/api**: Express 5 + TypeScript, Prisma (PostgreSQL), Zod, pino, Cloudflare R2 (S3 API).
- **packages/shared**: Zod schemas, enums and types shared by web and API.
- **packages/config**: shared TypeScript and ESLint configuration.
- Tooling: pnpm workspaces, Turborepo, Vitest, ESLint, Prettier, Husky + commitlint, GitHub Actions.

## Local setup

Requirements: Node.js 22, pnpm 9 and Docker.

```bash
pnpm install
pnpm db:up                                  # PostgreSQL 17 on localhost:5434 (helpdesk + helpdesk_test)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
pnpm db:migrate                             # applies the Prisma migrations to helpdesk
pnpm dev                                    # web on http://localhost:3002, API on http://localhost:4002
```

Check the API with `curl http://localhost:4002/api/v1/health`.

| Script            | What it does                                             |
| ----------------- | -------------------------------------------------------- |
| `pnpm dev`        | Runs web and API in watch mode                           |
| `pnpm build`      | Builds every package                                     |
| `pnpm lint`       | ESLint in every package                                  |
| `pnpm typecheck`  | TypeScript in every package                              |
| `pnpm test`       | Vitest (the API tests run against `helpdesk_test`)       |
| `pnpm format`     | Prettier                                                 |
| `pnpm db:up`      | Starts the development PostgreSQL container              |
| `pnpm db:migrate` | Creates/applies migrations in development                |
| `pnpm db:reset`   | Drops the development database and re-applies migrations |

R2 credentials are optional in development: without them attachments are disabled. When set, every
object key lives under `soporte/dev/` in the bucket shared with the other portfolio projects.
