#!/usr/bin/env bash
# First time (idempotent) VPS setup for soporte. Runs as the deploy user, without sudo.
# It does not touch the shared infrastructure (Caddy + Postgres): gastronómico owns it.
# Generates secrets without printing them.
set -euo pipefail
umask 077

PORTFOLIO_DIR="${PORTFOLIO_DIR:-$HOME/portfolio}"
API_ENV="$PORTFOLIO_DIR/soporte/api.env"
PUBLIC_URL="${PUBLIC_URL:-https://mesadeayuda.alexis-cruz.website}"

test -d "$PORTFOLIO_DIR/infra/sites" || {
  echo "Missing $PORTFOLIO_DIR/infra/sites: set up the shared infrastructure first (gastronómico repo)."
  exit 1
}
mkdir -p "$PORTFOLIO_DIR/soporte" "$HOME/logs"

if [[ ! -f "$API_ENV" ]]; then
  {
    echo "NODE_ENV=production"
    echo "PORT=4000"
    echo "WEB_ORIGIN=$PUBLIC_URL"
    echo "JWT_ACCESS_SECRET=$(openssl rand -hex 32)"
    echo "JWT_REFRESH_SECRET=$(openssl rand -hex 32)"
    echo "# Cloudflare R2, bucket shared by the portfolio projects (keys under soporte/prod/)."
    echo "# Fill in to enable attachments (see deploy/README.md):"
    echo "R2_PREFIX=soporte"
    echo "R2_ACCOUNT_ID="
    echo "R2_ACCESS_KEY_ID="
    echo "R2_SECRET_ACCESS_KEY="
    echo "R2_BUCKET="
    echo "# Email (Resend). Without a key the API only logs the emails:"
    echo "RESEND_API_KEY="
    echo "MAIL_FROM=soporte@alexis-cruz.website"
    echo "# Tickets by email (Resend receiving) and AI (Google AI Studio key). Empty = off:"
    echo "RESEND_WEBHOOK_SECRET="
    echo "INBOUND_EMAIL_ADDRESS="
    echo "GEMINI_API_KEY="
    echo "GEMINI_MODEL=gemini-3.5-flash-lite"
  } > "$API_ENV"
  echo "✓ Created $API_ENV (DATABASE_URL is added on the first deploy)"
fi

echo "Done. Next step: bash deploy/deploy.sh"
