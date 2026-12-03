# RevMetrix System Handoff

## What the system does

RevMetrix is a bowling game and performance-tracking application. Bowlers can
record games and shots, keep a personal ball arsenal, organize bowling activity,
and review performance data. The project also includes **Ciclopes**, a video
analysis service that detects the lane and bowling ball and estimates ball
motion from video. The main application is a web app that can also be packaged
for Android and iOS with Capacitor.

The system has three main parts:

1. **Frontend** — HTML, CSS, and JavaScript pages served by Vite. The same web
assets are used by the Capacitor mobile shells.
2. **RevMetrix API and database** — a FastAPI service for accounts, saved
bowling records, balls, and statistics. It can connect to SQL Server for shared
deployments or SQLite for local development.
3. **Ciclopes API** — a separate FastAPI service for video and sensor analysis.
It runs lane/ball segmentation and body-pose inference. An experimental
on-device ONNX lane-analysis path is also included for Android.

## Architecture and data flow

```text
Web browser / Capacitor app
          │
          ├── RevMetrix pages and JavaScript
          │       ├── RevMetrix API → SQL Server (hosted/shared use)
          │       └── RevMetrix API → SQLite (local development)
          │
          └── Ciclopes analysis page / mobile plugin
                  ├── Ciclopes API → YOLO lane and ball detection
                  │                 + SAM 3D Body pose inference
                  └── Android ONNX plugin → on-device lane/ball inference
```

In the ordinary frontend workflow, Vite serves the UI locally and it calls the
hosted RevMetrix API at `https://api.revmetrix.io`. For a fully local run, Vite
proxies `/api` to the local database API, which uses the test SQLite database.
The Ciclopes-enabled launcher starts the frontend, local database API, and
Ciclopes API together. It proxies `/ciclopes` to the Ciclopes service.

The RevMetrix API owns user accounts and saved records. Bowling records form a
hierarchy: events can contain sessions, sessions can contain games, and games
contain frames and shots. Parent records can be absent where supported. Records
are scoped to their owner; shared bowling locations are reference data. The
database layer supports both SQL Server and SQLite, with the SQLite schema
initialized locally by the project scripts.

Ciclopes is a separate analysis service and model runtime. Its video workflow
can retrieve a video using RevMetrix API credentials, extract and resize frames,
use sensor data to locate ball contact when available, detect lane and ball
masks, map image coordinates to lane coordinates, clean up the trajectory, and
calculate speed and acceleration by lane section. It also runs SAM 3D Body to
estimate a bowler skeleton over video frames. These inference models are loaded
when the Ciclopes API starts and require suitable model assets and compute
resources.

## Main user capabilities

- Register, log in, log out, and manage a display name.
- Enter a bowling game and record shots, including strikes, spares, gutters,
  and fouls; the scorecard calculates totals and tenth-frame bonuses.
- Save games and retrieve saved progress through the API.
- Add and manage a personal ball arsenal, with search and filtering.
- Maintain bowling establishments and their details.
- Use event, session, game, and statistics API routes to organize and summarize
  bowling data.
- Open the Ciclopes area for bowling video analysis and related demos.

Authentication uses a JWT bearer token. Passwords are hashed by the API. Browser
game progress that has not yet been uploaded is stored in session storage, not
in the database; it can be lost when the browser session ends. Saved data is
available through the API after a successful upload.

## Repository map

| Path | Responsibility |
| --- | --- |
| `frontend/` | User-facing HTML, CSS, JavaScript, pages, API clients, and UI logic |
| `Database/api/` | RevMetrix FastAPI routes for auth, bowling data, balls, and statistics |
| `Database/entities/` and `Database/repositories/` | Data models and repository layer |
| `Database/database/` | DB connections, schemas, seeds, and initialization |
| `Ciclopes-API/` | Video-analysis API, inference engine, model code, and mobile integration |
| `Statistics/` | Bowling score/statistics calculations and notes |
| `android/`, `ios/`, `capacitor.config.ts` | Capacitor native app shells and configuration |
| `docs/diagrams/` | Mermaid architecture and sequence diagrams |
| `scripts/` | Development, setup, build, status, and test command helpers |
| `dist/` | Built web assets; generated from the frontend during a build |
| `legacy/` | Earlier prototype code retained for reference |

## Running the project

### Frontend with the hosted API

Install Node.js and dependencies, then start Vite from the repository root:

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. This mode calls the hosted RevMetrix API and does
not start a local database or Python API.

### Fully local app using SQLite

Install Python 3.10+ and Node.js, then run:

```bash
npm run setup
npm run db:test:init
npm run dev:full:test
```

The local website uses the SQLite test database through the local FastAPI API.
The launcher serves Vite on port `5173` and the database API on port `8000`.

### Local app with Ciclopes

Initialize the test database first, configure the Ciclopes Python environment
and model access as described in `Ciclopes-API/MACOS.md`, then run:

```bash
npm run db:test:init
npm run dev:all
```

This starts Vite on port `5173`, the database API on port `8000`, and Ciclopes
on port `8001`. Ciclopes startup loads its models and may take several minutes.
The Ciclopes API also has standalone setup and hardware guidance in
`Ciclopes-API/README.md` and `Ciclopes-API/RUNNING.md`.

## Current scope and presentation notes

The core account, game entry, saved-record, ball-arsenal, and establishment
workflows are implemented. API routes and calculation support exist for
statistics, but the Stats page is not yet a complete user-facing dashboard.
Events and Sessions appear in navigation, but some of those pages are still
placeholders or incomplete. Smart Dot and Smart Watch destinations should be
presented as planned or partial integrations rather than finished hardware
features.

The Android ONNX lane/ball plugin is an additional development path. It can run
inference and provide lane-correction geometry, but full multi-frame tracking
and kinematics using the user correction are not complete. The Python Ciclopes
pipeline remains the reference analysis flow. Model quality, latency, and
memory use should be demonstrated only with representative bowling footage
and supported hardware.

For a short presentation flow, show the main navigation, enter a sample game,
record a few shots and explain scoring, then show the ball arsenal and the
Ciclopes analysis path. Clearly distinguish saved database records from
browser-only unuploaded progress, and call out incomplete pages as future work.

## Useful references

- [`README.md`](README.md) — detailed setup, API, database, and deployment notes.
- [`Ciclopes-API/README.md`](Ciclopes-API/README.md) — inference architecture,
  model requirements, tuning, and Ciclopes operation.
- [`Ciclopes-API/mobile/README.md`](Ciclopes-API/mobile/README.md) — Android
  ONNX side path and mobile integration status.
- [`Database/tests/README.md`](Database/tests/README.md) — test and database
  integration guidance.
- [`docs/diagrams/`](docs/diagrams/) — system and mobile-analysis diagrams.
