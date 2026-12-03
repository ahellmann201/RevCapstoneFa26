# RevMetrix

RevMetrix is a York College of Pennsylvania CS400 capstone project for recording
bowling games and tracking performance. The frontend uses HTML, CSS, JavaScript,
Vite, and Capacitor. FastAPI connects to SQL Server for shared use or SQLite for
local development and integration tests.

## Use the live website

**[Open RevMetrix](https://ahellmann201.github.io/RevCapstoneFa26/index.html)**

The website is hosted on **GitHub Pages**. Open the link on your computer or
phone; no installation, VS Code, local server, or SSH tunnel is needed to use it.

- **Frontend:** GitHub Pages serves the website. Successful deployments from
  `main` automatically update the live site.
- **API and database:** FastAPI and SQL Server run separately on DigitalOcean.
  Login, saving, and loading shared data require the hosted API to be online.
- **Ciclopes:** The browser detects lane and ball positions, then submits reviewed
  detection JSON to `https://api.revmetrix.io/ciclopes` for path and kinematics
  analysis. The original video stays on the device for this workflow. This
  separately hosted service does not perform live pose inference; the pose page
  still replays a saved sample.

Check [API health](https://api.revmetrix.io/health) or
[database connectivity](https://api.revmetrix.io/health/db) if shared features
are unavailable. The instructions below are for developing and testing locally.

## Local development: frontend with the shared backend

Install Node.js with npm (development currently uses Node.js 24), then run from
the repository root in macOS Terminal or Windows PowerShell:

**macOS (Terminal)**

```bash
cd /path/to/RevCapstoneFa26
npm install
npm run dev
```

**Windows (PowerShell)**

```powershell
cd C:\SCHOOL\capstone\RevCapstoneFa26
npm.cmd install
npm.cmd run dev
```

Use your own checkout path. Open [http://localhost:5173](http://localhost:5173).
Normal frontend startup calls **https://api.revmetrix.io** and needs no Python,
database credentials, ODBC driver, or personal SSH tunnel.

The hosted API accepts the GitHub Pages origin (`https://ahellmann201.github.io`),
localhost, and private IPv4 frontend origins on port 5173.
Preview servers on other ports and other public origins need CORS configuration.
If npm is not recognized, install Node.js and fully reopen VS Code.

## Run everything locally with SQLite

Install Python 3.10 or newer as well as Node.js. From the repository root:

**macOS (Terminal)**

```bash
npm run setup
npm run db:test:init
npm run dev:full:test
```

**Windows (PowerShell)**

```powershell
npm.cmd run setup
npm.cmd run db:test:init
npm.cmd run dev:full:test
```

Setup installs JavaScript dependencies and creates/reuses root `.venv` with
backend and test dependencies. It does not reset a database. Initialization
creates or upgrades `test_database/revmetrix_test.db` using the SQLite schema
and starter locations. The SQLite seed includes sample accounts and balls for testing. You can also
register your own test account in the UI. SQLite accounts and data are separate from SQL Server.

The combined launcher sets `VITE_API_BASE_URL=/api`. Vite forwards `/api/*` to
the local FastAPI service on port 8000, so the website uses the local database
without editing source files. SQLite mode binds to loopback by default.
Stop both processes with Ctrl+C in the launcher terminal.

## Run the app with Ciclopes

The Ciclopes-enabled launcher closes earlier RevCapstone/Ciclopes listeners on
the development ports, then starts the frontend, the local database API, and the
Ciclopes FastAPI service together. Ctrl+C stops all of them:

```bash
npm run dev:all
```

This is the one-command local development option. It uses the test database;
plain `npm run dev` remains frontend-only.

Initialize the local test database first with `npm run db:test:init`. Ciclopes
needs its own Python 3.11 environment and `.env` configuration; follow
[`Ciclopes-API/MACOS.md`](Ciclopes-API/MACOS.md). If that environment is outside
`Ciclopes-API/.venv`, set `CICLOPES_PYTHON` to its Python executable. Vite serves
the app on port 5173, the database API uses port 8000, and Ciclopes uses port
8001. Vite forwards `/ciclopes/*` to Ciclopes, so the browser uses the local
service without entering an API URL.

The checked-in `.env.test` contains **local-only test settings**, including a
public development signing key. Never use those settings on a public deployment.
No SQL credentials, SQL Server, system ODBC driver, or SSH tunnel is needed for
SQLite mode.

**macOS (Terminal)**

```bash
npm run db:test:status
```

**Windows (PowerShell)**

```powershell
npm.cmd run db:test:status
```

To erase local test records and recreate the test database, stop the app first:

**macOS (Terminal)**

```bash
npm run db:test:reset
```

**Windows (PowerShell)**

```powershell
npm.cmd run db:test:reset
```

Reset deletes data only at the dedicated local SQLite path. The manager refuses
other configured paths. `db:test:init` preserves existing records; it applies
missing establishment columns without deleting the database.

## Current workflows

- Register, log in, log out, and update the display name.
- Record a guest game locally, including strike, spare, gutter, and foul shortcuts.
- Use **Next Shot** to confirm shots in browser session storage.
- Use **Start saved game** to create a database game, or **Save shot** to create
  it and upload all confirmed shots. Authentication is required for database writes.
- Reload the saved game URL to retrieve database progress. Cached unuploaded shots
  remain available in the same browser session. Ambiguous saves block blind retries
  until progress is reconciled; an uncertain initial game creation may need manual
  inspection before retrying.
- Display cumulative scores, including tenth-frame bonus shots, in the scorecard.
- On Finish, guests can log in/sign up to preserve progress or discard the local
  game. Signed-in users must upload confirmed shots before finishing.
- Add and edit owned establishments, including nickname, type, phone, home-house,
  enabled status, lane count, and address.

Browser caching is **sessionStorage**, not an offline synchronization service.
Closing the browser session can lose unuploaded progress. Uploaded foul shots retain their **F** marker after reload and credit zero pins. Do not assume unuploaded shots are in SQL Server or SQLite.

Saved game URLs look like `http://localhost:5173/game.html?game_id=6`. Use an ID
owned by your application account and bookmark it while saved-game browsing is
unfinished. Application credentials are distinct from database credentials.

The Ball Arsenal lets signed-in users add and delete balls, search by name,
and filter by weight or core type. Deploy the updated API to enable server-side
filters on the hosted backend.

The sidebar also contains Events, Sessions, Stats, Ciclops, Smart
Dot, and Smart Watch destinations. Several are navigation placeholders, not
complete interfaces. Their presence does not imply the corresponding UI or device
integration is implemented. Stats calculations exist in the API; the Stats page
does not yet display them.

## Architecture and API selection

```text
Normal startup:
Browser → local Vite frontend → HTTPS api.revmetrix.io
                                    ↓
                           Nginx Proxy Manager
                                    ↓
                              FastAPI container
                                    ↓
                         SQL Server over private Docker network

Combined local startup:
Browser → Vite /api proxy → local FastAPI → SQLite or SQL Server
```

`frontend/js/api_client.js` defaults to `https://api.revmetrix.io` and supports a
non-secret `VITE_API_BASE_URL` override. The combined launcher selects `/api` for
local development automatically. `npm run dev` (`npm.cmd run dev` on Windows) alone always uses the hosted
default unless you explicitly provide an override. Vite environment values are
included in client code: never put database credentials or JWT signing secrets in
`VITE_*` values. Restart Vite after changing an override.

Existing entities/repositories remain in `Database/`. The current API also uses
parameterized SQL directly, with separate SQL Server and SQLite syntax where needed.
Ownership is validated through event → session → game → frame → shot. Shared
locations are authenticated read-only reference data. Other users' records return
404; linked-record conflicts return 409. Deletes can cascade to descendants.

## API documentation and statistics

- Hosted docs: https://api.revmetrix.io/docs
- Local docs: http://127.0.0.1:8000/docs when running a local API
- Health: `/health`; optional database check: `/health/db`

Registration hashes passwords using Argon2. Passwords must have 8–128 characters.
Login returns a JWT access token with a 30-minute expiry. Protected calls use
`Authorization: Bearer TOKEN`. In Swagger Authorize, paste the token without quotes
or the word Bearer. Log in again when changing backends; their signing keys/accounts
may differ. Browser logout clears local authorization but does not revoke issued tokens.

| Routes | Purpose |
| --- | --- |
| `POST /auth/register`, `POST /auth/login` | Application accounts and access tokens |
| `GET /auth/me`, `PUT /auth/me/display-name` | Authenticated profile |
| `/balls` | Owned bowling-ball CRUD |
| `/locations` | Authenticated reads of shared locations |
| `/establishments`, `/events` | Owned establishment/event CRUD |
| `/sessions`, `/games`, `/frames`, `/shots` | Owned bowling hierarchy CRUD |
| `GET /statistics` | Completed-game count, average, high score, and recent games |

Resource lists accept `limit`/`offset` with maximum page size 100. PUT replaces
editable fields. Statistics accept `recent_limit` from 1 to 100, default 10; it
limits only the recent list, not all-time totals. Scores are calculated from
recorded remaining pins, not editable score fields. Incomplete games are excluded;
invalid games are excluded and counted by `invalid_games`. Empty average/highest
are null, while completed zero games count normally. Recent games use session date
descending, then game ID; undated games are last. See [statistics notes](Statistics/README.md).

`/health` requires no database connection. `/health/db` runs SELECT 1 only if enabled
with `API_ENABLE_DB_HEALTH=true` at startup. A generic 503 means connectivity is
unavailable; 404 means the optional route is disabled. No raw database errors or
credentials are returned.

## Password recovery

The login dialog links to **Forgot password?**. Reset emails contain a 15-minute,
single-use link. The database stores only the token hash. A successful reset
replaces the password hash and invalidates previously issued access tokens.
Existing sessions from before this release also need to log in again once.

To enable recovery on the hosted deployment:

1. Back up SQL Server and run `python -m Database.scripts.migrate_password_reset`
   to preview the migration. Rerun with `--apply` using an authorized database
   administrator connection to create the table. For SQLite, run `db:test:init`
   instead; it preserves existing data.
2. Publish the built frontend over HTTPS, including `reset_password.html` and
   its assets. Allow the exact frontend origin in the API CORS configuration.
3. Configure the backend environment and restart the API:

   ```dotenv
   PASSWORD_RESET_URL=https://your-frontend.example/reset_password.html
   SMTP_HOST=smtp.your-provider.example
   SMTP_PORT=465
   SMTP_FROM=verified-sender@your-domain.example
   SMTP_USER=your-smtp-login
   SMTP_PASSWORD=your-smtp-password
   ```

Use a provider that supports implicit TLS and is reachable from the deployment.
Keep SMTP credentials in server configuration. Do not use `VITE_*` for secrets.
Apply request-rate limits at the reverse proxy before enabling public recovery;
the backend also limits reset emails to one per account every two minutes.
Recovery requests are unavailable until the reset URL and SMTP settings are set.
The configured URL must be HTTPS with no query or fragment; the app adds the
reset token in the fragment so it is not sent in the page request.

`npm run test` exercises recovery using a fake sender and a temporary database.
The opt-in SQL Server suite uses the same scenario and requires the reset table.
Verify delivery with a test mailbox after deployment.

## Test and build

After setup, run **all frontend, backend, statistics, and SQLite integration tests**:

**macOS (Terminal)**

```bash
npm run test
```

**Windows (PowerShell)**

```powershell
npm.cmd run test
```

The runner executes both suites once, streams console messages, shows Python
warning details, and exits unsuccessfully if either suite fails. It still runs
the backend tests after frontend failures. Warnings alone do not fail the command.

**macOS (Terminal)**

```bash
npm run test:frontend
npm run test:backend
npm run test:watch
npm run build
```

**Windows (PowerShell)**

```powershell
npm.cmd run test:frontend
npm.cmd run test:backend
npm.cmd run test:watch
npm.cmd run build
```

`test:js`/`test:python` are aliases for individual suites; `test:all` runs both.
No running server, SSH tunnel, credentials, or initialized persistent test database
is needed for tests. Backend unit tests block real pyodbc connections. SQLite
integration tests create temporary databases and exercise actual registration,
CRUD, scoring, account isolation, and deletion cascades. SQL Server syntax,
production constraints, and concurrency still require dedicated SQL Server
integration verification. Tests do not write to the hosted database.

For manual dependency setup:

**macOS (Terminal)**

```bash
python3 -m venv .venv
./.venv/bin/python -m pip install -r requirements-dev.txt
```

**Windows (PowerShell)**

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
```

Reuse `.venv` if it exists. The development requirements include pyodbc for SQL
Server mock tests; SQLite runtime itself does not import pyodbc.
Build type-checks source and emits all 13 HTML pages to root `dist/`, also used
by Capacitor. Backend test instructions are in [Database/tests/README.md](Database/tests/README.md).

To test against a dedicated remote SQL Server database, follow the [opt-in SQL Server integration instructions](Database/tests/README.md#remote-sql-server-integration-test).

The [integration test guide](Database/tests/README.md) also documents repeatable SQL Server migration checks, a browser foul save/reopen test, and a live recovery email smoke test.

## Optional local SQL Server development

Install [Microsoft ODBC Driver 18](https://learn.microsoft.com/en-us/sql/connect/odbc/download-odbc-driver-for-sql-server)
as a system dependency. Installing pyodbc with pip does not install this driver.
Use authorized development credentials in an ignored root `.env`:

```dotenv
DB_TYPE=sqlserver
DB_SERVER=127.0.0.1,14330
DB_NAME=replace_with_database_name
DB_USER=replace_with_database_user
DB_PASSWORD="replace_with_database_password"
JWT_SECRET=replace_with_generated_local_secret
API_ENABLE_DB_HEALTH=true
```

Generate a local signing secret (at least 64 characters) and keep it stable:

**macOS (Terminal)**

```bash
./.venv/bin/python -c "import secrets; print(secrets.token_hex(32))"
```

**Windows (PowerShell)**

```powershell
.\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(32))"
```

For access to the remote private database, keep an authorized tunnel running:

```bash
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -L 127.0.0.1:14330:DB_HOST:DB_PORT SSH_USER@SSH_HOST
```

Replace placeholders with administrator-provided values. The SQL destination is
reached from the SSH server. Leave the tunnel running and do not expose port 14330.

**macOS (Terminal)**

```bash
npm run dev:full:real
```

**Windows (PowerShell)**

```powershell
npm.cmd run dev:full:real
```

This starts both local processes and points the frontend at the local SQL-backed API.
`dev:full` defaults to the same mode. `dev:api`/`dev:python` start only
the local SQL-backed API; `dev:frontend` starts only Vite. Combined real mode allows
LAN access unless `-- --local` is supplied. Use `ipconfig`/Vite's Wi-Fi URL to share
port 5173; campus Wi-Fi/firewalls may block peer devices. The local proxy forwards
API calls, so participants need not connect directly to port 8000.

## Important SQL Server migration before deploying this merge

The establishment form now uses five additional columns: `nickname`, `type`,
`phone`, `home_house`, and `enabled`. Fresh schemas include these fields; an
existing SQL Server database needs the additive migration before the merged API
is deployed. Back up the intended database and confirm the configured target first.

**macOS (Terminal)**

```bash
./.venv/bin/python -m Database.scripts.migrate_establishments
./.venv/bin/python -m Database.scripts.migrate_establishments --apply
```

**Windows (PowerShell)**

```powershell
.\.venv\Scripts\python.exe -m Database.scripts.migrate_establishments
.\.venv\Scripts\python.exe -m Database.scripts.migrate_establishments --apply
```

The first command only describes the plan. `--apply` adds missing columns in a
transaction, preserves records, and can be repeated. It requires ALTER permission.
No schema modification occurs automatically at API startup. SQLite initialization
handles the equivalent migration with `npm run db:test:init` (`npm.cmd run db:test:init` on Windows).

**Merging/pushing main does not update the running DigitalOcean container or
apply its database migration.** Until deployment, hosted behavior remains at the
previous release; new establishment fields will not save through the old API.

## SQL Server migration for saved foul flags

Before deploying this API version, back up SQL Server and run
[`Database/scripts/migrate_shot_fouls.sql`](Database/scripts/migrate_shot_fouls.sql)
against the intended database using an authorized SQL administrator. The script
adds `shots.foul` without deleting records and can be run again safely. Existing
shots default to no foul; historical fouls cannot be distinguished from gutters.
For SQLite, rerun `db:test:init` to add the column without resetting your data.

## Server deployment

The server checkout is `/opt/revmetrix/RevCapstoneFa26`. Its Dockerfile and Compose
files currently live on the server rather than in a fresh clone. Nginx Proxy
Manager forwards HTTPS `api.revmetrix.io` to `revmetrix-fastapi:8000`; SQL Server
is on a private Docker network. The API host port remains loopback-only.

An authorized administrator must back up/migrate SQL Server as described above,
update the server checkout to **main**, and build the image. Using the current
server's older Docker/Compose installation:

```bash
git fetch origin main
git switch main
git pull --ff-only origin main
DOCKER_API_VERSION=1.43 docker build -f Dockerfile.api -t revmetrix-fastapi:dev .
```

Run the migration using the intended server database credentials, with a login
authorized for schema changes. Never copy local tunnel settings into the server
configuration. Only after migration and a successful image build, recreate the API:

```bash
DOCKER_API_VERSION=1.43 docker-compose -p revmetrix-fastapi -f docker-compose.fastapi.yml up -d --no-deps --force-recreate api
```

The Dockerfile must install `requirements-sqlserver.txt` and copy `Database/` and
`Statistics/`. Compose references a prebuilt image, so `docker-compose build` skips
it. Keep environment files out of the image. Verify health, authenticated saves,
establishments, and statistics after updating. The older .NET API container remains
available, but the public API hostname forwards to FastAPI.

## Repository layout

```text
frontend/                 HTML pages, CSS, public assets, JavaScript and JS tests
Database/api/             FastAPI routes and validation
Database/database/        Connections, SQL Server/SQLite schemas, SQLite seed data
Database/entities/        Domain data classes
Database/repositories/    Existing SQL Server repositories
Database/scripts/         Explicit schema and database lifecycle utilities
Database/tests/           Unit, schema, scoring, and isolated SQLite API tests
Statistics/               Pure scoring/statistics calculations
scripts/commands/         Development, test, build, and diagnostic launchers
test_database/            Generated local SQLite data, ignored by Git
legacy/                   Earlier API/SQLite starter and superseded game scripts
android/, ios/            Capacitor platform projects
dist/                     Generated frontend build, ignored by Git
```

Generated Gradle caches and build reports are ignored. Historical duplicate game
scripts are archived under `legacy/frontend-game/`; active game persistence lives
in `frontend/js/game_persistence.js`. The old `npm run cap` command was removed in
favor of the direct package scripts above. Root `.env`, `.venv`, and `node_modules`
stay local. Never commit real credentials, tokens, private keys, or database files.

## Remaining work and troubleshooting

Remaining work includes frontend statistics integration, saved-game browsing,
remote SQL Server integration tests, video analysis/mobile
validation, rate limiting, password recovery, and token revocation. Imported
Ciclopes notes/platform scaffolding do not mean end-to-end inference works.

| Problem | Check |
| --- | --- |
| npm is not recognized | Install Node.js and reopen VS Code. |
| API test dependencies missing | Run setup or install requirements-dev.txt in root .venv. |
| Test database missing | Run db:test:init before starting dev:full:test. |
| Changes seem saved to the wrong database | Check the launcher mode; normal dev uses hosted API, dev:full:test uses local SQLite. |
| Establishments return 422 or 503 on hosted API | Deploy the merged backend and apply the SQL Server migration first. |
| Protected calls return 401 | Log in again with that backend's application account. |
| CORS failure | Use port 5173 and an allowed origin; configure others explicitly. |
| Uncertain shot save | Reload/reconcile before resubmitting; do not blindly duplicate writes. |
| Empty statistics | Only complete legal games count; Stats UI is still a placeholder. |
| jsdom navigation messages in tests | The simulated browser does not navigate; inspect the test results separately. |

### Interface language

Choose Language in the sidebar or Account Settings. English, Spanish, French,
German, and Simplified Chinese are available. Guests keep their choice on this device. Signed-in users save their choice to
users.main_language and restore it after login or on another device. It applies to translated navigation, form labels, and page controls.
User-entered names and records keep their original text. Some generated messages
and server errors currently remain in English.

The frontend includes ball comparison, event archives, game details, a statistics
page, and the home page weekly event schedule. Run the frontend with your usual
development command. The updated backend must also be deployed for the new
game-setup and event-location endpoints.


Before deploying the account-language update to SQL Server, back up the database
and apply Database/scripts/migrate_user_language.sql using an administrator.
It adds main_language NVARCHAR(10) NOT NULL DEFAULT 'en' and restricts it to the
five supported language codes. Existing accounts start in English.
Apply this migration before rebuilding/restarting the API.
SQLite initialization upgrades existing users tables without resetting records.
The authenticated PUT /auth/me/language endpoint accepts
{"main_language": "es"} and updates only the current account.

### Mobile navigation

The home page weekly schedule scrolls vertically. On the game lane, swipe left
to confirm and advance the current shot using the same save flow as Next Shot.
Swipe right to review an earlier shot. While reviewing, swipe left to move
forward through recorded shots and return to the current shot. Previous Shot
and Next Shot buttons remain available. Swiping does not finish or leave a game.
The scorecard keeps native horizontal scrolling.

### Responsive layout

At viewport widths of 1100 CSS pixels or more, navigation stays visible in a
256-pixel left sidebar. Narrower windows use the hamburger drawer with a backdrop,
Escape-to-close, and keyboard focus containment. The active page is highlighted.
Lists and account settings adapt to the available width, and the wide game page
places its controls beside the lane. Shrinking the window restores the mobile
layout without reloading or clearing game state.

### Games navigation

Games lists all of the signed-in user's saved games with event/date context and
a search field. Selecting a game opens its saved scorecard for viewing or
continuing. Start Game opens the home page's event/establishment setup and starts
a fresh game. The menu omits the placeholder Sessions, Ciclops, Smart Dot, and
Smart Watch destinations.


### Interface translations

The shared language layer translates page text, buttons, titles, placeholders,
and accessibility labels automatically, including content added after loading.
It preserves the original English text when switching languages and leaves form
values, native language names, and elements marked `translate="no"` untouched.
No interface text or user records are sent to a translation service.

When adding or changing wording, add its English key and all five language values
in `frontend/js/translations.js`. Existing wording needs no per-element attributes.
Use `{name}` or `{count}` placeholders for changing messages; preserve placeholder
names in every language. Mark user-supplied names and other record values with
`translate="no"`, even if they happen to match interface words such as “Save”.
Existing `data-i18n` attributes remain supported.

Run `npm run check:translations` (Windows: `npm.cmd run check:translations`) to
find static page wording without dictionary coverage. Dynamic messages need
matching dictionary entries and regression tests. Unknown wording remains in
English until its translations are provided; it is not machine-translated.


### Game nicknames and home-page layouts

On **Games**, use the pencil button to name a saved game (up to 100 characters).
Clear the nickname to restore its game-number label. Nicknames appear in the
saved-game list and game details and are included in game searches. Only the
owning account may rename a game; nicknames do not affect scores or statistics.

In **Account Settings → Edit Home Page**, choose modules and save the layout.
Signed-in users save through `GET/PUT /auth/me/home-layout`, so their layout loads
on other devices. Guests use browser storage. Failed server saves leave the
editor open for retry; they are not reported as saved. Layouts are validated for
known modules, duplicates, grid bounds and overlapping cells.

SQL Server requires `Database/scripts/migrate_game_nicknames_home_layouts.sql`
**before deploying the updated API**. Back up the target database, then run this
idempotent migration using an authorized database administrator. It adds:

| Table | Field | SQL Server type / purpose |
| --- | --- | --- |
| games | nickname | NVARCHAR(100), nullable |
| user_home_layouts | user_id | INT, primary key and foreign key to users |
| user_home_layouts | layout_version | INT, currently 1 |
| user_home_layouts | layout_json | NVARCHAR(MAX), validated JSON module positions |
| user_home_layouts | updated_at | DATETIME2, server-generated UTC time |

The separate preferences table stores one layout per user; `users.user_id` is
unchanged. The API sends `layout_json` as a JSON array, while SQL Server stores
its serialized text. Layout rows cascade when a user is deleted.

For an existing local SQLite test database, `npm run db:test:init` (Windows:
`npm.cmd run db:test:init`) applies the additive schema updates without resetting
records. Restart the local API afterward. Remote SQL Server tests now require
this migration as well; regular `npm test` uses isolated local/mocked databases.


### Rearranging the home page

Hold a home widget or an empty home area for about half a second to enter
rearrange mode. You can also select **Edit Home Page** on Home or in Account
Settings. Slide tiles into different spots; neighboring tiles shift live to make room
while you drag. Near the screen edges, dragging scrolls the page.

Use **Add Module** in the top toolbar to add a widget to the next available
spot. Tap a tile for move/remove options, or use the arrow keys on a focused tile. **Done** saves through the existing account
layout API (or browser storage for guests). **Cancel** discards the draft;
invalid drops and interrupted drags do not change the saved layout. Reduced
motion preferences turn off the tile animation. No database migration is needed
for these interaction changes.


Stats, Games, and Ball Arsenal widgets have a corner resize handle in rearrange
mode. Drag outward to expand into a two-by-two preview, or inward to return to a
compact shortcut. The handle also supports arrow keys (right/down expands,
left/up compacts). Stats shows completed games, average and highest score; Games
shows recent saved games; Ball Arsenal shows up to three saved balls. Selecting
a widget opens its full page. Guests see a sign-in message instead of private
data, and failed loads show an error rather than made-up statistics.

Widget size is saved as an optional `size` value (`small`/`large`) within the
existing layout JSON. Deploy the updated API before saving expanded layouts;
no SQL schema migration is needed. Older layouts without sizes remain valid.


The merged account settings support **Auto** appearance, which follows the
system light/dark setting. Home widgets also support theme color presets through
the tile options; their preset names are validated and saved alongside sizes in
the existing layout JSON. Custom colors preserve readable text in both themes.

The shared game-start dialog can continue a recent matching session or start a
new session. The Games page can filter games by another game's session, while
retaining nicknames, rename/delete controls, and search. The shared dialog also
participates in automatic interface translations, including its dynamic content.


To choose a Stats widget's content, enter rearrange mode, select the Stats tile,
and choose **Choose statistics**. Select one to three metrics, apply the choices,
then select **Done** to save the layout. Available metrics are completed games,
average score, highest score, latest completed-game score, and invalid games.
The default remains completed games, average, and highest score. Selections are
stored in the Stats layout entry's optional `metrics` list; existing layouts
retain their defaults. This requires deploying the updated API, with no SQL
schema migration. The full statistics page is unchanged.


## GitHub Pages frontend

The frontend can be published at https://ahellmann201.github.io/RevCapstoneFa26/.
In the repository, open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**. Push the reviewed changes to `main`, or run **Deploy frontend to GitHub Pages** from the Actions tab. The workflow installs dependencies, checks translations, runs frontend tests, builds, and deploys only `dist/`.

The Pages site uses `https://api.revmetrix.io`; GitHub Pages does not run Python, SQL Server, or the Ciclopes API. Rebuild the hosted bowling API after this update so its CORS allowlist includes `https://ahellmann201.github.io` (origins contain no repository path). Keep database passwords and other server secrets on the server. `VITE_` variables are public build settings.

Vite uses relative asset paths, and frontend navigation stays within the repository subdirectory. To preview the built site locally, run `npm run build` then `npm run preview`. Use `npm.cmd` in Windows PowerShell if required.

Ciclopes browser inference is packaged with the frontend. Server-based video upload/analysis still requires a separately deployed HTTPS Ciclopes endpoint and its own CORS configuration; the local `/ciclopes` development proxy does not exist on Pages.


## Monthly event scheduling

Open **Events** (or **Plan month** on Home) to browse months, select a date, and choose **Schedule on this date**. Set an event date for a one-time event; leave it empty and choose a weekday for weekly recurrence. Home’s **This Week** lists only occurrences in the current Monday–Sunday week. Existing recurring events are preserved.

Before deploying this version of the bowling API to SQL Server, back up the database and run `Database/scripts/migrate_event_dates.sql` against `revmetrix-26`. This adds nullable `events.event_date DATE`; existing rows stay unchanged. Then rebuild the hosted API and publish the frontend. SQLite adds the column automatically during initialization.


### Saved 3D pose preview

The Ciclopes lane-analysis page links to **Saved 3D pose preview** (`pose-test.html`). This optional preview plays a bundled bowling clip alongside saved SAM 3D skeleton output, synchronized to video playback time. Drag the skeleton to rotate it. The page and bundled assets are included in the GitHub Pages build and require no bowling API or SQL schema changes.

This is **saved sample playback**, not live pose inference for uploaded videos. The current Ciclopes `/fourdbody/run` endpoint returns HTTP 501 because live Pose3D inference is disabled. The normal lane-analysis flow remains separate. See `frontend/POSE-TEST.md` for the integration handoff and API response format.

### Authentication security update

Before deploying this API version to an existing SQL Server, run
`Database/scripts/migrate_auth_security.sql` against the application database.
It adds `auth_login_limits` and `auth_revoked_tokens` without changing bowling records.
Fresh SQLite initialization and fresh SQL Server setup include these tables.
Deploy the migrated backend before publishing the updated logout UI.

Access tokens remain signed JWTs with a 30-minute expiry and password-change/reset
invalidation. Every new token has a random identifier. Logout stores only its SHA-256
digest until token expiry; a revoked token is rejected on subsequent authenticated requests.
Expired revocations are removed on logout. Failed sign-ins are limited across API
workers using database transactions: five failures per normalized username and thirty
per source address in a 30-minute window. A successful sign-in clears the account's
failure count; changing a client device ID does not bypass the limits. Expired limit
rows are removed on sign-in. The source address is `request.client.host`; configure
the deployment's trusted reverse proxies correctly, since a shared proxy address can
otherwise group users under one source limit. The application does not parse forwarded
headers itself. Network failure during logout retains the session and offers a retry.

Run `python -m pytest Database/tests/test_auth_security.py -q` for the isolated SQLite
security scenario. Hosted SQL Server migration/concurrency verification is a separate
deployment check; the offline scenario does not claim to exercise the hosted database.

### Pages deployment access

The production Pages workflow runs only for pushes to `main` by `ahellmann201`.
It has no manual dispatch trigger, and both build and deployment jobs check the
original actor and the actor requesting any rerun. Main must remain protected
against collaborator updates. In repository Settings > Environments > github-pages,
allow only the `main` branch (no tags), require `ahellmann201` as the sole reviewer,
and leave Prevent self-review disabled so the owner can approve their own updates.
That environment approval is also needed to protect against rerunning older workflow
versions that predate the actor checks. These environment settings are managed on
GitHub, not by this YAML file. Other branches can retain their own build/test workflows.
