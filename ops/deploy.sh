#!/usr/bin/env bash
set -euo pipefail

# Retain releases for rollback; never change Identity or remove user notebooks.
PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
SITE_ROOT="${SITE_ROOT:-/var/www/note}"
[[ "$SITE_ROOT" =~ ^/var/www/[a-zA-Z0-9_-]+$ ]] || { echo 'SITE_ROOT must be a direct child of /var/www.' >&2; exit 1; }
command -v rsync >/dev/null
cd "$PROJECT_DIR"
npm ci --ignore-scripts
npm test
npm run build
test -f dist/web/index.html
test -f dist/web/sw.js
if [[ ! -d "$SITE_ROOT" ]]; then
  sudo install -d -m 755 -o "$(id -un)" -g "$(id -gn)" "$SITE_ROOT"
fi
test -w "$SITE_ROOT" || { echo 'The deployment user must own the site directory.' >&2; exit 1; }
RELEASE_DIR="$SITE_ROOT/releases/$(date -u +%Y%m%dT%H%M%SZ)-$$"
install -d -m 755 "$RELEASE_DIR"
rsync -r --chmod=D755,F644 dist/web/ "$RELEASE_DIR/"
NEXT_LINK="$SITE_ROOT/current.next.$$"
trap 'rm -f -- "$NEXT_LINK"' EXIT
ln -s "$RELEASE_DIR" "$NEXT_LINK"
mv -Tf -- "$NEXT_LINK" "$SITE_ROOT/current"
printf 'Deployed %s\n' "$RELEASE_DIR"
