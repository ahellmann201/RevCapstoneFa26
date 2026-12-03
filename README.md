# RevMetrix developer guide

## 1. Project overview

RevMetrix (RevCapstoneFa26) is a bowling game and performance tracking app. It combines a multi-page web frontend, a FastAPI account and bowling API, SQL Server for shared data, SQLite for local development, and the Ciclopes video-analysis service. Capacitor packages the frontend for Android and iOS.

The main app supports account sign-in, game scoring and saves, events and bowling sessions, ball and establishment records, home-page layouts, translations, and game statistics. The browser ONNX demo lets developers review lane and ball detections from a clip.

## 2. Command reference

Commands are the quickest way to work in this repository. Each entry includes its working directory and the key prerequisite or side effect. npm commands use the repository root unless another directory is shown. In Windows PowerShell, use `npm.cmd run ...` instead of `npm run ...`. Python commands assume the relevant virtual environment is active.

### Setup and dependencies

| Command | Run from | What it does |
| --- | --- | --- |
| `npm install` | Repository root | Installs JavaScript dependencies; requires Node.js/npm and network access, and creates or updates `node_modules/`. |
| `npm run setup` | Repository root | Installs npm and root Python development/SQL Server dependencies and creates or reuses `.venv`; requires Python 3.10+ and does not initialize the database. |
| `npm run setup:dev:all` | Repository root | Prepares root and Ciclopes dependencies, creates Ciclopes `.env` if missing, and initializes SQLite; requires Python 3.10+ and model access still needs configuration. |
| `source .venv/bin/activate` (PowerShell: `.\.venv\Scripts\Activate.ps1`) | Repository root | Activates the root Python environment for manual Python commands; requires setup and affects only the current shell. |
| `python3.11 -m venv .venv` | `Ciclopes-API/` | Creates the native macOS Ciclopes environment; requires Python 3.11. |
| `source .venv/bin/activate` | `Ciclopes-API/` | Activates the Ciclopes environment for the current shell. |
| `python -m pip install -r requirements-macos.txt` | `Ciclopes-API/` | Installs native macOS model dependencies; requires the activated environment and network access. |
| `cp -n .env.example .env` | `Ciclopes-API/` | Creates a Ciclopes config file only if absent; edit it to add credentials and model access. |

### Starting and stopping services

| Command | Run from | What it does |
| --- | --- | --- |
| `npm run dev` | Repository root | Starts Vite on port 5173 with the hosted API as the default; requires npm dependencies, listens on all interfaces, and app saves may write to the shared API. |
| `npm run dev:host` | Repository root | Starts Vite with explicit host binding on port 5173; requires npm dependencies. |
| `npm run dev:frontend` | Repository root | Starts only Vite through the project launcher; accepts local/LAN host flags and requires npm dependencies. |
| `npm run dev:frontend -- --local` / `npm run dev:frontend -- --lan` | Repository root | Starts only Vite bound to loopback or the LAN, respectively. |
| `npm run dev:full:test` | Repository root | Starts Vite and FastAPI using SQLite on ports 5173/8000; requires root `.venv`, `.env.test`, and an initialized DB, and writes local test data. Stop with Ctrl+C. |
| `npm run dev:full` / `npm run dev:full:real` | Repository root | Starts Vite and FastAPI against configured SQL Server; requires root `.venv`/`.env` and ODBC Driver 18, may write real DB data, and defaults to LAN binding. |
| `npm run dev:full:real -- --local` | Repository root | Runs the SQL Server stack bound to loopback; still may write real DB data. |
| `npm run dev:api` / `npm run dev:python` / `npm run dev:api -- --local` / `npm run dev:python -- --local` | Repository root | Starts only the SQL Server API on port 8000; defaults to LAN and the `-- --local` forms bind loopback, requires SQL config/ODBC Driver 18, and may write real DB data. |
| `npm run dev:all` | Repository root | Starts Vite, SQLite FastAPI, and Ciclopes on ports 5173/8000/8001; requires root `.venv`, `.env.test`, initialized SQLite, and Ciclopes setup, writes local DB data, and stops prior recognized project listeners. |
| `npm run dev:ciclopes` | Repository root | Starts the same three services with SQL Server by default; requires root SQL config and Ciclopes setup, closes prior recognized listeners, and may write real DB data. |
| Ctrl+C | Service terminal | Stops services started in that terminal; no separate root stop script exists. |
| `python main.py` | `Ciclopes-API/` | Starts standalone Ciclopes on port 8000; requires dependencies, config, and model access, and conflicts with RevMetrix FastAPI on that port. |
| `docker compose up --build` | `Ciclopes-API/` | Builds and starts the Ciclopes GPU stack; requires Docker Compose, NVIDIA host setup, and Ciclopes config. |
| `docker compose down` | `Ciclopes-API/` | Stops and removes the Ciclopes Compose services and network. |

### Frontend, build, and local API checks

| Command | Run from | What it does |
| --- | --- | --- |
| `npm run build` | Repository root | Type-checks and builds the multi-page frontend into `dist/`, replacing prior build output. |
| `npm run preview` | Repository root | Serves the existing `dist/` build; build first, and note it does not start an API. |
| `npm run check:translations` | Repository root | Checks static interface text and language dictionaries without changing files. |
| `npm run api:check:test` | Repository root | Checks local test-mode API health at port 8000; the API must already run with `.env.test` and DB health enabled. |
| `npm run api:check` | Repository root | Checks real-mode config and local API health; requires the API to be running and SQL settings present. |
| `npm run status` | Repository root | Reports local tool, dependency, config-file, and SQLite DB presence without printing env values or changing data. |

### Database initialization, migrations, and inspection

| Command or file | Run from | What it does |
| --- | --- | --- |
| `npm run db:test:init` | Repository root | Creates/upgrades `test_database/revmetrix_test.db` and applies repeatable seed data; requires root `.venv`/`.env.test` and preserves existing rows. |
| `npm run db:test:status` | Repository root | Checks local SQLite tables, integrity, and foreign keys without changing data; requires root `.venv` and initialized DB. |
| `python -m Database.scripts.migrate_establishments` | Repository root | Previews establishment columns to add without connecting to a database. |
| `python -m Database.scripts.migrate_establishments --apply` | Repository root | Adds missing SQL Server establishment columns; requires root `.env`, ODBC Driver 18, and ALTER permission, and changes the selected schema. |
| `python -m Database.scripts.migrate_password_reset` | Repository root | Prints the password-reset table definition without changing the schema. |
| `python -m Database.scripts.migrate_password_reset --apply` | Repository root | Creates SQL Server password-reset storage; requires root `.env`, ODBC Driver 18, and schema permission, and changes the selected schema. |
| `Database/scripts/migrate_optional_parents.sql` | Authorized SQL Server client | Backfills parentless-session/game ownership and makes game session links nullable; changes target schema and data. |
| `Database/scripts/migrate_event_details.sql` | Authorized SQL Server client | Adds event details and scheduling fields to the target schema. |
| `Database/scripts/migrate_game_nicknames_home_layouts.sql` | Authorized SQL Server client | Adds game nicknames and the user home-layout table. |
| `Database/scripts/migrate_shot_fouls.sql` | Authorized SQL Server client | Adds `shots.foul` with existing shots defaulted to not-foul. |
| `Database/scripts/migrate_user_language.sql` | Authorized SQL Server client | Adds and constrains `users.main_language`. |

SQL migration files are manual database-client operations, not shell commands. Back up and confirm the selected SQL Server database before applying any of them; API startup does not run SQL Server migrations.

### Capacitor and mobile development

After root npm dependencies are installed, build the web app before syncing or running a native target.

| Command | Run from | What it does |
| --- | --- | --- |
| `npm install` | `Ciclopes-API/mobile/capacitor-plugin/` | Installs local plugin dependencies and runs its prepare/build script; requires npm and network access. |
| `npm run build` | `Ciclopes-API/mobile/capacitor-plugin/` | Builds the local plugin TypeScript package into `dist/`; requires the plugin npm dependencies. |
| `npx cap sync android` | Repository root | Copies `dist/` and updates Android Capacitor plugins; requires a successful build and Android toolchain, and updates native project files. |
| `npx cap open android` | Repository root | Opens the Android native project; requires Android Studio or a configured native IDE. |
| `npx cap run android` | Repository root | Syncs, builds, and installs on an available Android device/emulator; requires Android SDK tooling. |
| `npx cap sync ios` | Repository root | Copies `dist/` and updates iOS Capacitor plugins; requires a successful build and macOS tooling. |
| `npx cap open ios` | Repository root | Opens the iOS project in Xcode; requires macOS and Xcode. |
| `npx cap run ios` | Repository root | Syncs, builds, and installs on an iOS target; requires Xcode and a simulator/device. |

### Ciclopes model export and API actions

| Command or action | Run from | What it does |
| --- | --- | --- |
| `python scripts/export_mobile_onnx.py --imgsz 640` | `Ciclopes-API/` | Exports ONNX and stages/replaces the Android plugin model asset; requires Ciclopes Python/model dependencies and writes model files. |
| `POST /videos/upload?folder=videos` | Ciclopes Swagger `/docs` | Uploads an original clip to RevMetrix storage; requires `API_BASE`, `API_USERNAME`, and `API_PASSWORD` and performs a remote write. |
| `POST /laneballs/run` | Ciclopes Swagger `/docs` | Runs server-side YOLO lane/ball analysis for a stored video key. |
| `POST /fourdbody/run` | Ciclopes Swagger `/docs` | Runs server-side SAM 3D Body analysis for a stored video key and gated model access. |
| `POST /agg/run` | Ciclopes Swagger `/docs` | Runs both server-side analysis pipelines for a stored video key. |
| `POST /laneballs/frame-results` | Ciclopes Swagger `/docs` | Analyzes client detections without rerunning YOLO; an optional save name stores the result, and the ONNX demo uses this route. |

### Tests and verification

| Command | Run from | What it does |
| --- | --- | --- |
| `npm run test` / `npm run test:all` | Repository root | Runs translation coverage, frontend tests, and backend tests; requires npm dependencies and root development Python packages. |
| `npm run test:frontend` / `npm run test:js` | Repository root | Runs translation coverage and frontend tests. |
| `npm run test:backend` / `npm run test:python` / `npm run test:database` | Repository root | Runs Python tests under `Database/tests`; requires root `.venv` and development requirements. |
| `npm run test:watch` | Repository root | Runs frontend tests in Vitest watch mode; stop with Ctrl+C. |
| `python -m Database.tests.browser_smoke foul` | Repository root | Runs the optional Playwright foul-save browser smoke test using temporary SQLite; requires Playwright/Chromium and free ports 5173/8000. |
| `python -m Database.tests.sqlserver_integration --config "$HOME/revmetrix-sql-test.env"` | Repository root | Runs the opt-in SQL Server scenario against `revmetrix_integration_test`; requires a dedicated DB and outside-repository config with `DB_SERVER`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`, plus ODBC Driver 18, and may leave records if interrupted. |
| `python -m Database.tests.sqlserver_integration --config "$HOME/revmetrix-sql-test.env" --check-migrations` | Repository root | Checks migrations only against an empty disposable integration DB with schema-change permission; the transaction rolls back. |
| `python -m Database.tests.browser_smoke email --api https://api.revmetrix.io --page https://YOUR-FRONTEND/reset_password.html --username recovery_test_demo --email YOUR-TEST-INBOX` | Repository root | Runs a live email recovery check for a dedicated account and inbox; prompts for credentials and **changes that account's password**. |

Backend fixtures still include JWT expectations while the current API uses device-scoped opaque tokens; these test commands are present, but their passing status is unknown.

### Cleanup and legacy maintenance

| Command | Run from | What it does |
| --- | --- | --- |
| `npm run clean` | Repository root | Removes generated `dist/` and test/Python caches; requires Node.js and preserves local databases, dependencies, and virtual environments. |
| `npm run db:test:reset` | Repository root | **Deletes all local test DB rows** and recreates schema/seed data; stop the app first and requires root `.venv`/`.env.test`. |
| `npm run legacy:api` | Repository root | Starts the older SQLite API; requires root `.venv`/`.env.test` and is incompatible with the current frontend login. |
| `npm run legacy:db:init` | Repository root | Initializes the legacy starter SQLite database; requires the root Python environment. |
| `npm run legacy:db:reset` | Repository root | **Deletes and recreates the legacy starter DB**; requires root `.venv` and does not reset the current `test_database/revmetrix_test.db`. |

## 3. Architecture and request flow

### Main application

The browser loads from Vite at port 5173. By default, the frontend API client calls `https://api.revmetrix.io`; the hosted FastAPI service reads and writes SQL Server. In local test mode, the browser calls Vite's `/api` proxy, which forwards to FastAPI on port 8000 and the SQLite file `test_database/revmetrix_test.db`.

<pre><code>Browser → Vite :5173 → hosted FastAPI → SQL Server
Browser → Vite :5173 → /api proxy → local FastAPI :8000 → SQLite
Browser → Vite :5173 → /ciclopes proxy → Ciclopes :8001
</code></pre>

The ONNX demo in `frontend/onnx-demo.html` samples frames and runs browser inference locally. After review/correction, it sends compact frame results to Ciclopes without uploading the original clip. Separate server-side upload and analysis operations use RevMetrix storage and model pipelines; see their entries in Command reference and inspect request models in Ciclopes `/docs`.

### Bowling sessions and authentication sessions

A **bowling session** is a database record in `sessions` that groups bowling context such as event, establishment, date, opponent, and games. An **authentication session** is the browser or native app sign-in: the client sends a device ID and opaque bearer token, stored against the account in `clients`. Logging out clears the device token. Sign-in state is separate from bowling records and does not create or finish a bowling session.

## 4. Repository map

| Path | Purpose |
| --- | --- |
| `frontend/` | HTML pages, CSS, browser JavaScript, public assets, and frontend tests. |
| `Database/api/` | Current FastAPI routes for auth, bowling records, password recovery, home layout, and statistics. |
| `Database/database/` | SQL Server and SQLite schemas, SQLite compatibility upgrades/seeds, and connection code. |
| `Database/entities/`, `Database/repositories/` | Domain entities and repository modules. |
| `Database/scripts/` | SQLite lifecycle helpers and explicit SQL Server migrations. |
| `Database/tests/` | Unit, API, SQLite integration, SQL Server, and browser smoke scenarios. |
| `Statistics/` | Pure score/statistics calculations; see [Statistics/README.md](Statistics/README.md). |
| `Ciclopes-API/` | Separate analysis API, inference code, model config, and video utilities. |
| `Ciclopes-API/mobile/` | Browser integration docs and Android bridge/plugin. |
| `scripts/` | Root launch, setup, build, diagnostics, translation, and database scripts. |
| `android/`, `ios/` | Capacitor native projects; `dist/` is their web asset source. |
| `capacitor.config.ts`, `vite.config.js` | Capacitor app identity/web directory; Vite pages, server, and API proxies. |
| `package.json`, `requirements*.txt` | npm scripts/dependencies and Python dependency manifests. |
| `legacy/` | Superseded API, SQLite starter, and frontend game code. |

## 5. Setup and configuration

### Prerequisites and local setup

Use Node.js 20+ and npm. The root API and test tools use Python 3.10+; the native macOS Ciclopes guide uses Python 3.11. A local SQL Server connection needs Microsoft ODBC Driver 18. Native Capacitor builds need the matching Android or iOS toolchain; iOS requires macOS/Xcode.

The root has no `.env.example`. The tracked `.env.test` configures local SQLite and is used by test-mode launchers. Create an ignored root `.env` for local SQL Server settings. The separate Ciclopes service uses `Ciclopes-API/.env`, with names and defaults documented in [Ciclopes-API/.env.example](Ciclopes-API/.env.example). Never put secrets in the README or Vite-prefixed values.

### Configuration variables

- **Root API/DB:** `DB_TYPE`, `DB_PATH`, `DB_SERVER`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `API_ENABLE_DB_HEALTH`. Real SQL Server mode needs the four connection values and ODBC Driver 18.
- **Password recovery:** `PASSWORD_RESET_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASSWORD` in the root API environment.
- **Frontend/launchers:** `VITE_API_BASE_URL`, `VITE_CICLOPES_API_BASE`, `VITE_PORT`, `CICLOPES_PORT`, `CICLOPES_PYTHON`, and diagnostic override `CAP_API_URL`. Vite-prefixed values ship in browser code and cannot hold secrets.
- **Ciclopes:** `API_BASE`, `API_USERNAME`, `API_PASSWORD`, `VERIFY_API`, `VERIFY_PRESIGNED`, `PRESIGN_TTL_SECONDS`, `HF_TOKEN`, `SAM3D_BODY_HF_REPO_ID`, `LANE_BALL_BATCH_SIZE`, `SAM3D_BODY_BATCH_SIZE`, `MAX_VIDEO_FRAMES`, `MAX_VIDEO_DIMENSION`, `LANE_BALL_MAX_VIDEO_DIMENSION`, `FORCE_LANE_BALL_START_FRAME`, and `MULTI_GPU`. Compose reads `COMPOSE_FILE`/`COMPOSE_PROFILES`; process environment controls `CICLOPES_CORS_ORIGINS`. The macOS guide mentions `INFERENCE_DEVICE`, but current source does not consume it.
- The current RevMetrix API uses device-scoped opaque bearer tokens; it does not read `JWT_SECRET`.

SQLite schema updates and seed data are applied by the database initialization command above. SQL Server schema changes are explicit; API startup does not apply SQL migrations.

## 6. Developer guide by component

### Frontend

Pages and CSS live under `frontend/`; browser modules and tests are in `frontend/js/`. The API request layer is `api_client.js`/`database.js`, saved game writes are orchestrated in `game_persistence.js`, and translation dictionaries live under `frontend/js/translations/`. Pending game work uses browser `sessionStorage` and is not an offline sync queue.

### RevMetrix API and database

The current API starts in `Database/api/main.py`. Route modules own validation and account scoping; schema sources are `Database/database/table_setup.py` for SQL Server and `Database/database/sqlite_schema.py` for SQLite. Update both schemas plus route models/queries when changing persisted fields. Existing SQL Server databases need the matching explicit migration. Backend guidance: [Database/tests/README.md](Database/tests/README.md).

### Scoring and statistics

Pure calculations are in `Statistics/statistics_calculations.py`; the authenticated endpoint is in `Database/api/statistics.py` and the UI in `frontend/js/stats.js`. See [Statistics/README.md](Statistics/README.md).

### Ciclopes

Ciclopes is a separate FastAPI service. `src/modules/` contains routes; `core/InferenceEngine/` and `core/LaneBalls/` contain the server pipeline. The browser demo uses local ONNX inference and sends reviewed results to the Ciclopes frame-results route. Server-side upload and model routes are separate. Ciclopes docs: [service guide](Ciclopes-API/README.md), [macOS setup](Ciclopes-API/MACOS.md), and [frame-results contract](Ciclopes-API/mobile/frame-results-api.md).

### Capacitor

`capacitor.config.ts` sets app ID `com.revmetrix.app`, app name `Revmetrix`, and web directory `dist`. The local `@revmetrix/ciclopes-lane-analysis` plugin has Android support; the browser demo uses the web inference path. Capacitor has no custom npm alias; use the CLI commands listed above.

## 7. Common developer workflows

- **Run locally with SQLite:** use the setup, DB initialization, and test-mode full-stack entries in Command reference, in that order.
- **Frontend work:** use the frontend-only server for hosted API access, or the local SQLite stack when account/game data is needed; edit pages, styles, and modules under `frontend/`.
- **Backend change:** use the local SQLite stack, edit the relevant `Database/api/` module, inspect the local FastAPI docs, and update tests/schemas as needed.
- **Schema change:** update both SQLite and SQL Server schemas, add a migration for existing SQL Server installations, then use the non-destructive SQLite initialization entry.
- **Mobile wrapper:** build the frontend, sync the chosen platform, then open or run its native project.
- **Ciclopes demo:** follow the Ciclopes setup and integrated-stack entries in Command reference, open `/onnx-demo.html`, review local detections, and submit the frame results. The original clip stays on-device in this browser workflow.

## 8. Troubleshooting

| Symptom | Check |
| --- | --- |
| npm is unavailable in PowerShell | Use `npm.cmd` or install Node.js/npm and reopen the terminal. |
| Root API cannot import Python packages | Set up the root `.venv` and confirm Python 3.10+. |
| Local SQLite API reports a missing DB | Initialize the dedicated test DB and verify `.env.test` points to it. |
| Data is in the wrong database | Test-mode full stack and integrated Ciclopes use SQLite; real mode uses configured SQL Server. |
| `/health/db` is unavailable | It is added only when `API_ENABLE_DB_HEALTH=true` at API startup. |
| Protected requests return 401 | Sign in against the same backend; local accounts differ from SQL Server accounts and tokens are device-scoped. |
| CORS rejects the frontend | Use the configured Vite port 5173; other origins need API CORS configuration. |
| Ciclopes fails to load models | Check its own config/dependencies and gated Hugging Face access; first startup may download model files. |
| Ciclopes Docker cannot find NVIDIA | The supplied Docker setup targets NVIDIA hosts; use the native macOS guide on a Mac. |
| Capacitor cannot find web assets | Build first so `dist/` exists. |

## 9. Further documentation

- [Backend tests and opt-in integrations](Database/tests/README.md)
- [Statistics rules and API behavior](Statistics/README.md)
- [Ciclopes inference and configuration](Ciclopes-API/README.md)
- [Ciclopes operations](Ciclopes-API/RUNNING.md)
- [Native macOS Ciclopes setup](Ciclopes-API/MACOS.md)
- [Ciclopes mobile integration](Ciclopes-API/mobile/README.md)
- [Frontend integration modules](Ciclopes-API/mobile/frontend-integration.md)
- [Frame-results API contract](Ciclopes-API/mobile/frame-results-api.md)
- [Android bridge contract](Ciclopes-API/mobile/android/bridge-contract.md)
- [Capacitor lane-analysis plugin](Ciclopes-API/mobile/capacitor-plugin/README.md)
- [Ciclopes diagrams](docs/diagrams/README.md)
- [ONNX demo asset notes](test-assets/README.md)

The repository does not include the server Docker/Compose files referenced by the previous deployment notes, so this guide documents development and migration commands present in the checkout only.
