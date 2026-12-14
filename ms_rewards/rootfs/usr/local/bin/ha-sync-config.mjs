#!/usr/bin/env node
/**
 * Idempotently synchronizes Home Assistant add-on options (/data/options.json)
 * into /config/config/config.json (preserving advanced user fields) and writes
 * POSIX-safe environment exports to /tmp/ha_env.sh.
 */
import fs from 'node:fs'
import path from 'node:path'

const OPTIONS_PATH = process.env.HA_OPTIONS_PATH || '/data/options.json'
const CONFIG_PATH = '/config/config/config.json'
const ENV_OUT_PATH = '/tmp/ha_env.sh'

function readJsonSafe(filePath) {
    if (!fs.existsSync(filePath)) return null
    const raw = fs.readFileSync(filePath, 'utf8').trim()
    if (!raw) return null
    return JSON.parse(raw)
}

function isPlainObject(val) {
    return typeof val === 'object' && val !== null && !Array.isArray(val)
}

function deepMergeDefaults(target, defaults) {
    const out = isPlainObject(target) ? { ...target } : {}
    for (const [key, defVal] of Object.entries(defaults)) {
        if (out[key] === undefined) {
            out[key] = structuredClone(defVal)
        } else if (isPlainObject(defVal) && isPlainObject(out[key])) {
            out[key] = deepMergeDefaults(out[key], defVal)
        }
    }
    return out
}

function secDelay(minSec, maxSec, label) {
    const min = Math.max(0, Number(minSec) || 0)
    let max = Math.max(0, Number(maxSec) || 0)
    if (max < min) {
        console.warn(`[ha-sync] ${label}: max (${max}s) < min (${min}s), clamping max to ${min}s`)
        max = min
    }
    return { min: `${min}sec`, max: `${max}sec` }
}

function shQuote(value) {
    const str = String(value ?? '')
    return `'${str.replace(/'/g, `'\\''`)}'`
}

const DEFAULT_CONFIG = {
    sessionPath: 'sessions',
    headless: true,
    clusters: 1,
    rewardsMode: 'api',
    errorDiagnostics: false,
    ensureStreakProtection: true,
    autoClaimPunchcardRewards: false,
    continueOnBotWarning: false,
    skipNonPointTasks: true,
    accountDelay: { min: '60sec', max: '180sec' },
    taskDelay: { min: '15sec', max: '30sec' },
    workers: {
        doDailySet: true,
        doClaimBonusPoints: true,
        doMorePromotions: true,
        doPunchCards: true,
        doAppPromotions: true,
        doDesktopSearch: true,
        doMobileSearch: true,
        doBonusSearches: false,
        doDailyCheckIn: true,
        doReadToEarn: true,
        doActivateSearchPerk: true,
        doVisualSearch: false
    },
    activities: {
        urlReward: true,
        searchOnBing: true
    },
    searchOnBingLocalQueries: false,
    globalTimeout: '30sec',
    searchSettings: {
        scrollRandomResults: false,
        clickRandomResults: false,
        runOnZeroPoints: false,
        maxBonusSearches: 110,
        maxSearchOnBingAttempts: 3,
        parallelSearching: true,
        clusterSearch: true,
        useAccountLocale: true,
        queryEngines: ['google', 'local', 'wikipedia', 'rss.googleNews'],
        searchResultVisitTime: '10sec',
        searchDelay: { min: '30sec', max: '60sec' },
        readDelay: { min: '30sec', max: '60sec' }
    },
    experimental: {
        blockMedia: false,
        edgeBrowsing: false,
        browserSearchApiReport: false
    },
    debugLogs: false,
    consoleLogFilter: {
        enabled: false,
        mode: 'whitelist',
        levels: ['error', 'warn'],
        keywords: ['starting account', 'Fraud_UserWarning_BotScore_UX'],
        regexPatterns: []
    },
    proxy: {
        queryEngine: true,
        ignoreCertificateErrors: false
    },
    webhook: {
        discord: { enabled: false, url: '' },
        telegram: { enabled: false, botToken: '', chatId: '' },
        ntfy: {
            enabled: false,
            url: '',
            topic: '',
            token: '',
            title: 'Microsoft-Rewards-Script',
            tags: ['bot', 'notify'],
            priority: 3
        },
        webhookLogFilter: {
            enabled: false,
            mode: 'whitelist',
            levels: ['error'],
            keywords: ['starting account', 'select number', 'collected', 'Fraud_UserWarning_BotScore_UX'],
            regexPatterns: []
        }
    }
}

function main() {
    const options = readJsonSafe(OPTIONS_PATH)
    if (!options) {
        console.error(`[ha-sync] ERROR: Cannot read Home Assistant options at ${OPTIONS_PATH}`)
        process.exit(1)
    }

    let existing = null
    try {
        existing = readJsonSafe(CONFIG_PATH)
    } catch (err) {
        console.warn(`[ha-sync] WARNING: Existing ${CONFIG_PATH} is invalid JSON (${err.message}); rebuilding from defaults.`)
    }

    const cfg = deepMergeDefaults(existing, DEFAULT_CONFIG)

    // Hard-enforce zero-browser API mode constraints
    cfg.sessionPath = 'sessions'
    cfg.rewardsMode = 'api'
    cfg.headless = true

    // General & performance
    cfg.clusters = Number(options.clusters ?? 1)
    cfg.debugLogs = Boolean(options.debug_logs ?? false)
    cfg.errorDiagnostics = Boolean(options.error_diagnostics ?? false)
    cfg.ensureStreakProtection = Boolean(options.ensure_streak_protection ?? true)
    cfg.autoClaimPunchcardRewards = Boolean(options.auto_claim_punchcard_rewards ?? false)
    cfg.skipNonPointTasks = Boolean(options.skip_non_point_tasks ?? true)
    cfg.continueOnBotWarning = Boolean(options.continue_on_bot_warning ?? false)
    cfg.globalTimeout = `${Math.max(5, Number(options.global_timeout_sec ?? 30))}sec`

    // Delays
    cfg.accountDelay = secDelay(options.account_delay_min_sec ?? 60, options.account_delay_max_sec ?? 180, 'accountDelay')
    cfg.taskDelay = secDelay(options.task_delay_min_sec ?? 15, options.task_delay_max_sec ?? 30, 'taskDelay')

    // Workers (keep doVisualSearch false for pure API mode)
    cfg.workers.doDailySet = Boolean(options.do_daily_set ?? true)
    cfg.workers.doMorePromotions = Boolean(options.do_more_promotions ?? true)
    cfg.workers.doClaimBonusPoints = Boolean(options.do_claim_bonus_points ?? true)
    cfg.workers.doPunchCards = Boolean(options.do_punch_cards ?? true)
    cfg.workers.doAppPromotions = Boolean(options.do_app_promotions ?? true)
    cfg.workers.doDesktopSearch = Boolean(options.do_desktop_search ?? true)
    cfg.workers.doMobileSearch = Boolean(options.do_mobile_search ?? true)
    cfg.workers.doBonusSearches = Boolean(options.do_bonus_searches ?? false)
    cfg.workers.doDailyCheckIn = Boolean(options.do_daily_checkin ?? true)
    cfg.workers.doReadToEarn = Boolean(options.do_read_to_earn ?? true)
    cfg.workers.doActivateSearchPerk = Boolean(options.do_activate_search_perk ?? true)
    cfg.workers.doVisualSearch = false

    // Activities
    cfg.activities.urlReward = Boolean(options.activity_url_reward ?? true)
    cfg.activities.searchOnBing = Boolean(options.activity_search_on_bing ?? true)

    // Search settings
    cfg.searchSettings.maxBonusSearches = Number(options.max_bonus_searches ?? 110)
    cfg.searchSettings.maxSearchOnBingAttempts = Number(options.max_search_on_bing_attempts ?? 3)
    cfg.searchSettings.runOnZeroPoints = Boolean(options.run_on_zero_points ?? false)
    cfg.searchSettings.useAccountLocale = Boolean(options.use_account_locale ?? true)
    cfg.searchSettings.parallelSearching = Boolean(options.parallel_searching ?? true)
    cfg.searchSettings.clusterSearch = Boolean(options.cluster_search ?? true)
    cfg.searchSettings.searchResultVisitTime = `${Math.max(1, Number(options.search_result_visit_time_sec ?? 10))}sec`
    cfg.searchSettings.searchDelay = secDelay(options.search_delay_min_sec ?? 30, options.search_delay_max_sec ?? 60, 'searchDelay')
    cfg.searchSettings.readDelay = secDelay(options.read_delay_min_sec ?? 30, options.read_delay_max_sec ?? 60, 'readDelay')

    // Webhooks
    cfg.webhook.discord.enabled = Boolean(options.discord_enabled ?? false)
    cfg.webhook.discord.url = String(options.discord_url ?? '')

    cfg.webhook.telegram.enabled = Boolean(options.telegram_enabled ?? false)
    cfg.webhook.telegram.botToken = String(options.telegram_bot_token ?? '')
    cfg.webhook.telegram.chatId = String(options.telegram_chat_id ?? '')

    cfg.webhook.ntfy.enabled = Boolean(options.ntfy_enabled ?? false)
    cfg.webhook.ntfy.url = String(options.ntfy_url ?? '')
    cfg.webhook.ntfy.topic = String(options.ntfy_topic ?? '')
    cfg.webhook.ntfy.token = String(options.ntfy_token ?? '')
    cfg.webhook.ntfy.title = String(options.ntfy_title ?? 'Microsoft-Rewards-Script')
    cfg.webhook.ntfy.priority = Math.min(5, Math.max(1, Number(options.ntfy_priority ?? 3)))

    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true })
    const tmpConfig = `${CONFIG_PATH}.tmp`
    fs.writeFileSync(tmpConfig, `${JSON.stringify(cfg, null, 4)}\n`, 'utf8')
    fs.renameSync(tmpConfig, CONFIG_PATH)

    // Build POSIX-safe environment export script
    const envLines = [
        `export TZ=${shQuote(options.timezone || 'Europe/Rome')}`,
        `export CRON_SCHEDULE=${shQuote(options.cron_schedule || '0 7 * * *')}`,
        `export RUN_ON_START=${shQuote(Boolean(options.run_on_start ?? true))}`,
        `export SKIP_RANDOM_SLEEP=${shQuote(Boolean(options.skip_random_sleep ?? false))}`,
        `export MIN_SLEEP_MINUTES=${shQuote(Math.max(0, Number(options.min_sleep_minutes ?? 5)))}`,
        `export MAX_SLEEP_MINUTES=${shQuote(Math.max(0, Number(options.max_sleep_minutes ?? 50)))}`,
        `export CONFIG_REWARDS_MODE='api'`,
        `export CONFIG_HEADLESS='true'`,
        `export FORCE_HEADLESS='1'`,
        `export API_MODE=${shQuote(Boolean(options.api_mode ?? true))}`,
        `export API_HOST='0.0.0.0'`,
        `export API_PORT='3000'`
    ]

    if (options.api_token) {
        envLines.push(`export API_TOKEN=${shQuote(options.api_token)}`)
    }

    const defaultGeo = String(options.country || 'IT').trim() || 'IT'
    const defaultLang = String(options.language || 'it-IT').trim() || 'it-IT'
    const accounts = Array.isArray(options.accounts) ? options.accounts : []

    let idx = 0
    for (const acc of accounts) {
        const email = String(acc?.email ?? '').trim()
        if (!email) continue
        idx += 1
        envLines.push(`export ACCOUNT_${idx}_EMAIL=${shQuote(email)}`)
        if (acc.password) envLines.push(`export ACCOUNT_${idx}_PASSWORD=${shQuote(acc.password)}`)
        if (acc.totp_secret) envLines.push(`export ACCOUNT_${idx}_TOTP_SECRET=${shQuote(acc.totp_secret)}`)
        if (acc.recovery_email) envLines.push(`export ACCOUNT_${idx}_RECOVERY_EMAIL=${shQuote(acc.recovery_email)}`)
        envLines.push(`export ACCOUNT_${idx}_GEO_LOCALE=${shQuote(acc.geo_locale || defaultGeo)}`)
        envLines.push(`export ACCOUNT_${idx}_LANG_CODE=${shQuote(acc.lang_code || defaultLang)}`)
    }

    envLines.push(`export HA_ACCOUNT_COUNT=${shQuote(idx)}`)

    fs.writeFileSync(ENV_OUT_PATH, `${envLines.join('\n')}\n`, { mode: 0o600 })
    console.log(`[ha-sync] Synced ${CONFIG_PATH} (rewardsMode=api, accounts=${idx})`)
}

main()
