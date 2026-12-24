# Deploy

Soporte runs on the VPS shared by the three portfolio projects, with the same flow as gastronómico
and boletería: everything in Docker, deployed by GitHub Actions over SSH.

- **Shared infrastructure** (owned by the gastronómico repo, `deploy/infra/`): `portfolio-caddy`,
  `portfolio-postgres` and the Docker network `portfolio`. This repo never starts or redefines them.
- **This project** (Compose project `soporte`, [`docker-compose.yml`](docker-compose.yml)): `api`
  (Express) and `web` (Next.js standalone) on the `portfolio` network with aliases `soporte-api` and
  `soporte-web`, plus `migrate` (Prisma CLI, profile `tools`) and `redis`, the API's read cache, on an
  internal network only the API shares. Redis keeps nothing on disk and uses 64 MB at most; `deploy.sh`
  empties it after reloading the demo data. No ports are published on the host.
- **Caddy**: [`caddy/soporte.caddy`](caddy/soporte.caddy) is copied to `~/portfolio/infra/sites/` on
  every deploy. `/api/*` and `/socket.io*` go to the API, the rest to the web.

## Files on the VPS (outside git, mode 600)

| File                          | Content                                                                                                                                                                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `~/portfolio/secrets.env`     | Shared: `ACME_EMAIL`, R2 credentials for backups (`BACKUP_BUCKET`, `AWS_*`)                                                                                                                                                                                                                |
| `~/portfolio/infra/.env`      | Shared: `PORTFOLIO_DIR`, `POSTGRES_PASSWORD`                                                                                                                                                                                                                                               |
| `~/portfolio/soporte/api.env` | Created by `setup-vps.sh`: JWT secrets, `WEB_ORIGIN`, `R2_*`, `RESEND_API_KEY`, `MAIL_FROM`, `RESEND_WEBHOOK_SECRET`, `INBOUND_EMAIL_ADDRESS`, `GEMINI_*`; `DATABASE_URL` is added by the first deploy. `APP_URL` (base of email links) is optional: it defaults to the first `WEB_ORIGIN` |

## First deploy (manual, over SSH as `deploy`)

```bash
git clone git@github-soporte:alexiscruz1403/sistema-soporte.git ~/apps/soporte
cd ~/apps/soporte
bash deploy/setup-vps.sh     # creates ~/portfolio/soporte/api.env with generated secrets
bash deploy/deploy.sh        # database + build + migrations + start + Caddy
curl https://mesadeayuda.alexis-cruz.website/api/v1/health
```

Backups (daily `pg_dump` of `helpdesk` to R2 `backups/soporte/`, 7 days), in the `deploy` user's
crontab:

```
45 4 * * * bash $HOME/apps/soporte/deploy/backup.sh >> $HOME/logs/backup-soporte.log 2>&1
```

## Optional: AI and tickets by email

`setup-vps.sh` does not touch an existing `api.env`: add these variables by hand, then restart the
API with `bash deploy/app.sh up -d api`.

- **AI**: create a key in [Google AI Studio](https://aistudio.google.com) and set `GEMINI_API_KEY`.
  On the free tier Google may use the content to improve its products.
- **Tickets by email**: in Resend, enable receiving, either with the `…@<id>.resend.app` address or on
  a subdomain of your own (its MX record takes over all the mail of that subdomain). Create a webhook
  for `email.received` pointing to `${PUBLIC_URL}/api/v1/webhooks/resend`, then set
  `RESEND_WEBHOOK_SECRET` (its signing secret) and `INBOUND_EMAIL_ADDRESS`. Received emails count
  towards the plan's quota.

## Live demo

`docker-compose.yml` starts the API with `DEMO_MODE=true`:

- Simulated customers and staff work on the tickets all day. An account somebody signed in with is left
  alone until they sign out, or up to 20 minutes after they close the tab.
- At midnight in Argentina every table is emptied and seeded again, which locks the database for about
  5 seconds. Every session ends: a page left open asks to sign in again within 15 minutes. The files under `soporte/prod/` in R2 without a row in the database are deleted. `backups/soporte/` and
  the other projects are never touched. If the API was down at midnight, it happens when it starts.
- Emails to the demo accounts are dropped; visitors still get theirs.

To turn it off, set `DEMO_MODE: 'false'` in the compose file and run `bash deploy/app.sh up -d api`. To
force a reset, run the last command of [Useful commands](#useful-commands).

## Next deploys (GitHub Actions)

The `deploy` job in `.github/workflows/ci.yml` runs after `ci`, only on pushes to `main` and when the
`production` environment variable `DEPLOY_ENABLED` is `true`. It updates the checkout over SSH, runs
`deploy/deploy.sh` and then polls `${PUBLIC_URL}/api/v1/health`.

| Type     | Name                  | Value                                      |
| -------- | --------------------- | ------------------------------------------ |
| Secret   | `VPS_SSH_KEY`         | Private key for Actions                    |
| Variable | `VPS_HOST`            | VPS IP                                     |
| Variable | `VPS_USER`            | `deploy`                                   |
| Variable | `VPS_SSH_FINGERPRINT` | Host key fingerprint                       |
| Variable | `PUBLIC_URL`          | `https://mesadeayuda.alexis-cruz.website`  |
| Variable | `DEPLOY_ENABLED`      | `true`, once the first manual deploy works |

Images are built on the VPS: avoid pushing to `main` of two projects at the same time.

## Useful commands

```bash
bash deploy/app.sh ps
bash deploy/app.sh logs -f api
bash deploy/app.sh exec redis redis-cli info memory          # cache usage
bash deploy/app.sh exec redis redis-cli FLUSHALL             # empty the cache
bash deploy/app.sh run --rm migrate                          # prisma migrate deploy
bash deploy/app.sh run --rm migrate pnpm exec prisma db seed # reload demo data (deploy.sh already does it)
```
