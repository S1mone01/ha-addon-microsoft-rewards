# Microsoft Rewards Script (v5 API) — Home Assistant OS Add-on

Add-on nativo per **Home Assistant OS** (`aarch64` / `amd64`) basato su [`TheNetsky/Microsoft-Rewards-Script`](https://github.com/TheNetsky/Microsoft-Rewards-Script/tree/v5) (branch `v5`, immagine `ghcr.io/thenetsky/microsoft-rewards-script:5`).

- **Zero browser su Raspberry Pi**: esegue esclusivamente in modalità HTTP/API (`rewardsMode: "api"`). Non avvia mai Chromium/Playwright.
- **Sessione pre-caricata**: legge il database SQLite `sessions/sessions.db` da `/config/sessions` (mappato su `/addon_configs/<slug>_ms_rewards/sessions`). Se la sessione manca o è vuota, l'add-on fallisce subito con un errore chiaro nei log senza tentare login interattivi.
- **Configurazione completa da UI**: account multipli, CRON, ritardi, attività, Control API (`3000/tcp`) e notifiche (Discord, Telegram, ntfy).

---

## 1. Installazione in Home Assistant OS

1. Carica questo repository su GitHub (oppure usa l'URL del tuo fork).
2. In Home Assistant apri **Impostazioni → Componenti aggiuntivi → Raccolta add-on**.
3. Clicca sul menu **⋮** (in alto a destra) → **Repository**.
4. Incolla l'URL del repository GitHub e clicca **Aggiungi**.
5. Cerca **Microsoft Rewards Script (v5 API)** nella raccolta e clicca **Installa**.

> **Nota sulle ricerche giornaliere:** nella `v5` di `Microsoft-Rewards-Script` il numero di ricerche Desktop e Mobile viene letto automaticamente dalla quota reale dell'account Microsoft; puoi abilitare/disabilitare `do_desktop_search`, `do_mobile_search`, `do_bonus_searches` e impostare `max_bonus_searches` (oltre ai ritardi in secondi).

---

## 2. Generare la sessione da PC (prima configurazione)

L'autenticazione Microsoft richiede un browser la prima volta e va eseguita **su un PC esterno** (Windows, macOS o Linux):

1. Clona il branch `v5` sul tuo PC e installa le dipendenze (Node.js ≥ 24):
   ```bash
   git clone -b v5 https://github.com/TheNetsky/Microsoft-Rewards-Script.git
   cd Microsoft-Rewards-Script
   npm ci
   npm run install:browser
   ```
2. Crea il file `.env` da `env.example` e inserisci almeno `ACCOUNT_1_EMAIL=tua@email.com` (più eventuali `ACCOUNT_2_EMAIL`, ecc.).
3. Esegui il login manuale per generare le sessioni Desktop e Mobile:
   ```bash
   npm run manual-login -- tua@email.com --platform both
   ```
   Completa il login nella finestra del browser che si apre; al termine verrà creato il file:
   `sessions/sessions.db`
4. Copia `sessions/sessions.db` su Home Assistant OS dentro la cartella persistente dell'add-on (es. tramite Samba o SSH):
   ```text
   /addon_configs/<id_repository>_ms_rewards/sessions/sessions.db
   ```
   *(Ad esempio `/addon_configs/1234abcd_ms_rewards/sessions/sessions.db`. Puoi avviare e fermare l'add-on una prima volta per far creare automaticamente la cartella `sessions/`).*
5. Nella scheda **Configurazione** dell'add-on su Home Assistant:
   - Imposta almeno un account in `accounts` con la stessa email usata per `manual-login`.
   - Imposta un `api_token` sicuro (obbligatorio se `api_mode: true`, es. generato con `openssl rand -hex 32`).
   - Avvia l'add-on e verifica i log.

---

## 3. Sensore `rest` in Home Assistant (Control API)

Con `api_mode: true` l'add-on espone la Control API v5 sulla porta `3000`.
Aggiungi questo blocco al tuo `configuration.yaml` (sostituendo `IL_TUO_API_TOKEN`):

```yaml
rest:
  - resource: http://localhost:3000/points
    scan_interval: 300
    headers:
      Authorization: "Bearer IL_TUO_API_TOKEN"
    sensor:
      - name: "Microsoft Rewards Points"
        unique_id: ms_rewards_points_balance
        value_template: "{{ value_json.balance | default(0) }}"
        unit_of_measurement: "pts"
        icon: mdi:microsoft
        json_attributes:
          - state
          - collected
          - pointsKnown
          - currentAccount
          - accountsTotal
          - accountsSeen
          - updatedAt
          - accounts
```

> Se la Control API è su un host diverso da Home Assistant, sostituisci `localhost` con l'IP del tuo Raspberry Pi / server Home Assistant.

### Automazione di esempio (avvio manuale via `rest_command`)

```yaml
rest_command:
  ms_rewards_start:
    url: "http://localhost:3000/start"
    method: POST
    headers:
      Authorization: "Bearer IL_TUO_API_TOKEN"
      Content-Type: "application/json"
    payload: "{}"
```
