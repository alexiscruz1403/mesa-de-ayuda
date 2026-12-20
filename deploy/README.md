# Deploy

Soporte runs on the VPS shared by the three portfolio projects, with the same flow as gastronómico
and boletería: everything in Docker, deployed by GitHub Actions over SSH.

- **Shared infrastructure** (owned by the gastronómico repo, `deploy/infra/`): `portfolio-caddy`,
  `portfolio-postgres` and the Docker network `portfolio`. This repo never starts or redefines them.
- **This project** (Compose project `soporte`, [`docker-compose.yml`](docker-compose.yml)): `api`
  (Express) and `web` (Next.js standalone) on the `portfolio` network with aliases `soporte-api` and
  `soporte-web`, plus `migrate` (Prisma CLI, profile `tools`). No ports are published on the host.
- **Caddy**: [`caddy/soporte.caddy`](caddy/soporte.caddy) is copied to `~/portfolio/infra/sites/` on
  every deploy. `/api/*` and `/socket.io*` go to the API, the rest to the web.

## Files on the VPS (outside git, mode 600)

| File                          | Content                                                                                                                                                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `~/portfolio/secrets.env`     | Shared: `ACME_EMAIL`, R2 credentials for backups (`BACKUP_BUCKET`, `AWS_*`)                                                                                                                                                  |
| `~/portfolio/infra/.env`      | Shared: `PORTFOLIO_DIR`, `POSTGRES_PASSWORD`                                                                                                                                                                                 |
| `~/portfolio/soporte/api.env` | Created by `setup-vps.sh`: JWT secrets, `WEB_ORIGIN`, `R2_*`, `RESEND_API_KEY`, `MAIL_FROM`; `DATABASE_URL` is added by the first deploy. `APP_URL` (base of email links) is optional: it defaults to the first `WEB_ORIGIN` |

## First deploy (manual, over SSH as `deploy`)

```bash
git clone git@github-soporte:alexiscruz1403/sistema-soporte.git ~/apps/soporte
cd ~/apps/soporte
bash deploy/setup-vps.sh     # creates ~/portfolio/soporte/api.env with generated secrets
bash deploy/deploy.sh        # database + build + migrations + start + Caddy
curl https://soporte.alexis-cruz.website/api/v1/health
```

Backups (daily `pg_dump` of `helpdesk` to R2 `backups/soporte/`, 7 days), in the `deploy` user's
crontab:

```
45 4 * * * bash $HOME/apps/soporte/deploy/backup.sh >> $HOME/logs/backup-soporte.log 2>&1
```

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
| Variable | `PUBLIC_URL`          | `https://soporte.alexis-cruz.website`      |
| Variable | `DEPLOY_ENABLED`      | `true`, once the first manual deploy works |

Images are built on the VPS: avoid pushing to `main` of two projects at the same time.

## Useful commands

```bash
bash deploy/app.sh ps
bash deploy/app.sh logs -f api
bash deploy/app.sh run --rm migrate                          # prisma migrate deploy
bash deploy/app.sh run --rm migrate pnpm exec prisma db seed # reload demo data (deploy.sh already does it)
```
