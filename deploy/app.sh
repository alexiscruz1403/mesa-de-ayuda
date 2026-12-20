#!/usr/bin/env bash
# docker compose for the project with PORTFOLIO_DIR set. E.g.: bash deploy/app.sh logs -f api
set -euo pipefail
export PORTFOLIO_DIR="${PORTFOLIO_DIR:-$HOME/portfolio}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
exec docker compose -f deploy/docker-compose.yml "$@"
