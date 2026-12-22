#!/usr/bin/env bash
# Deploy on the VPS (GitHub Actions runs it over SSH after updating the checkout).
# Checks the shared infrastructure, builds the images, migrates, reloads the demo data and restarts.
# The seed truncates and reloads its tables: this is a demo, so every deploy starts clean.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PORTFOLIO_DIR="${PORTFOLIO_DIR:-$HOME/portfolio}"
API_ENV="$PORTFOLIO_DIR/soporte/api.env"
cd "$REPO_DIR"

app() { bash deploy/app.sh "$@"; }

echo "→ Shared infrastructure (owned by the gastronómico repo)"
docker network inspect portfolio >/dev/null 2>&1 || {
  echo "✗ Docker network 'portfolio' not found. Deploy the shared infrastructure first."
  exit 1
}
for c in portfolio-postgres portfolio-caddy; do
  [[ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" == "true" ]] || {
    echo "✗ Container $c is not running. Deploy the shared infrastructure first."
    exit 1
  }
done
test -f "$API_ENV" || { echo "✗ Missing $API_ENV. Run bash deploy/setup-vps.sh first."; exit 1; }

echo "→ Project database"
bash deploy/bootstrap-project-db.sh helpdesk helpdesk_app "$API_ENV" DATABASE_URL

echo "→ API secrets"
# Generated once and never printed.
for var in JWT_ACCESS_SECRET JWT_REFRESH_SECRET; do
  if ! grep -q "^${var}=..*" "$API_ENV"; then
    (umask 077 && echo "${var}=$(openssl rand -hex 32)" >> "$API_ENV")
    echo "✓ Generated ${var}"
  fi
done

echo "→ Build images"
app --profile tools build

echo "→ Migrations"
app run --rm migrate

echo "→ Demo data (truncates and reloads)"
app run --rm migrate pnpm exec prisma db seed

echo "→ Redis, API and web"
app up -d --wait --remove-orphans redis api web
# The reload gave every row a new id: drop what the previous version cached.
app exec -T redis redis-cli FLUSHALL >/dev/null

echo "→ Caddy"
install -m 644 deploy/caddy/soporte.caddy "$PORTFOLIO_DIR/infra/sites/soporte.caddy"
docker exec portfolio-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile

docker image prune -f >/dev/null
echo "✓ Deploy finished: $(git rev-parse --short HEAD)"
