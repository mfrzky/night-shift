#!/usr/bin/env bash
# Run on the server: pulls main, installs, restarts. The API key lives in /root/night-shift.env.
set -euo pipefail
cd /opt/night-shift
git pull -q --ff-only
npm ci --no-fund --no-audit --silent
ASTRO_TELEMETRY_DISABLED=1 npm run --silent build
set -a; . /root/night-shift.env; set +a
pm2 startOrRestart deploy/ecosystem.config.cjs --update-env >/dev/null
pm2 save >/dev/null
install -m 0644 deploy/nginx.conf /etc/nginx/sites-available/night-shift
ln -sfn /etc/nginx/sites-available/night-shift /etc/nginx/sites-enabled/night-shift
rm -f /etc/nginx/sites-enabled/default
nginx -t -q && systemctl reload nginx
git log -1 --format='deployed %h %s'
