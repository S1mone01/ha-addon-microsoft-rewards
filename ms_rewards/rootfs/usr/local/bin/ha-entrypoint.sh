#!/bin/sh
set -eu

APP_DIR="/usr/src/microsoft-rewards-script"
PERSIST_ROOT="/config"
ENV_FILE="/tmp/ha_env.sh"

log_info() {
    printf '[ha-entrypoint] INFO: %s\n' "$1"
}

log_error() {
    printf '[ha-entrypoint] ERROR: %s\n' "$1" >&2
}

# Create persistent directories under /config (mapped via addon_config:rw)
mkdir -p "${PERSIST_ROOT}/config" "${PERSIST_ROOT}/sessions" "${PERSIST_ROOT}/diagnostics"

# Symlink app directories to persistent storage idempotently
link_persistent_dir() {
    target_path="$1"
    persist_path="$2"

    if [ -L "$target_path" ]; then
        current_target="$(readlink "$target_path" || true)"
        if [ "$current_target" = "$persist_path" ]; then
            return 0
        fi
        rm -f "$target_path"
    elif [ -e "$target_path" ]; then
        rm -rf "$target_path"
    fi

    ln -s "$persist_path" "$target_path"
}

link_persistent_dir "${APP_DIR}/config" "${PERSIST_ROOT}/config"
link_persistent_dir "${APP_DIR}/sessions" "${PERSIST_ROOT}/sessions"
link_persistent_dir "${APP_DIR}/diagnostics" "${PERSIST_ROOT}/diagnostics"

log_info "Persistent symlinks ready (/config/config, /config/sessions, /config/diagnostics)"

# Sync /data/options.json -> /config/config/config.json and generate /tmp/ha_env.sh
node /usr/local/bin/ha-sync-config.mjs

if [ ! -f "$ENV_FILE" ]; then
    log_error "Missing generated environment file at ${ENV_FILE}."
    exit 1
fi

# Load generated environment variables (POSIX dot command)
# shellcheck disable=SC1090
. "$ENV_FILE"
rm -f "$ENV_FILE"

if [ "${HA_ACCOUNT_COUNT:-0}" -lt 1 ]; then
    log_error "No valid account email configured in Home Assistant add-on options."
    log_error "Add at least one account under 'accounts' in the add-on Configuration tab and restart."
    exit 1
fi

if [ "${API_MODE:-false}" = "true" ] && [ -z "${API_TOKEN:-}" ]; then
    log_error "Control API is enabled (api_mode: true) on 0.0.0.0:3000, which requires a non-empty 'api_token'."
    log_error "Set 'api_token' in the add-on Configuration tab (or disable 'api_mode') and restart."
    exit 1
fi

# Verify pre-loaded session database exists and has valid sessions (zero-browser policy)
SESSION_DB="${PERSIST_ROOT}/sessions/sessions.db"
if [ ! -s "$SESSION_DB" ]; then
    log_error "Pre-loaded session database not found or empty at ${SESSION_DB}."
    log_error "Interactive browser login is disabled on Home Assistant OS."
    log_error "Generate 'sessions/sessions.db' on an external PC using 'npm run manual-login -- <email> --platform both' and copy it to /addon_configs/<slug>/sessions/sessions.db."
    exit 1
fi

if ! node --input-type=module - "$SESSION_DB" <<'NODE'
import { DatabaseSync } from 'node:sqlite'

const dbPath = process.argv[2]
let db
try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const table = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sessions'")
        .get()
    if (!table) {
        console.error('[ha-entrypoint] ERROR: sessions.db does not contain a "sessions" table.')
        process.exit(1)
    }

    const rows = db
        .prepare("SELECT LOWER(email) AS email, platform, LENGTH(storage_state) AS len FROM sessions")
        .all()
        .filter(r => r.len && r.len > 2)

    if (rows.length === 0) {
        console.error('[ha-entrypoint] ERROR: sessions.db contains no saved session cookies.')
        process.exit(1)
    }

    const total = Number(process.env.HA_ACCOUNT_COUNT || 0)
    const missing = []
    for (let i = 1; i <= total; i++) {
        const email = (process.env[`ACCOUNT_${i}_EMAIL`] || '').trim().toLowerCase()
        if (!email) continue
        const found = rows.some(r => r.email === email)
        if (!found) missing.push(email)
    }

    if (missing.length > 0) {
        console.error(`[ha-entrypoint] ERROR: Missing pre-loaded session(s) in sessions.db for: ${missing.join(', ')}`)
        console.error('[ha-entrypoint] ERROR: Re-run manual-login on your PC for the missing account(s) and copy updated sessions.db.')
        process.exit(1)
    }

    console.log(`[ha-entrypoint] INFO: Verified ${rows.length} pre-loaded session row(s) in ${dbPath}`)
} catch (err) {
    console.error(`[ha-entrypoint] ERROR: Failed to inspect ${dbPath}: ${err.message}`)
    process.exit(1)
} finally {
    try { db?.close() } catch {}
}
NODE
then
    exit 1
fi

log_info "Starting Microsoft Rewards Script v5 (rewardsMode=api, api_mode=${API_MODE:-false}, port=${API_PORT:-3000})"
exec /usr/local/bin/entrypoint.sh "$@"
