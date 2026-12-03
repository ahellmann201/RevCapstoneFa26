# Host the Ciclopes frame-results API

The RevMetrix page runs ONNX in the browser and sends compact lane/ball
detections to `POST /laneballs/frame-results`. The API maps those detections to
lane coordinates and calculates the path and kinematics. It does not receive
video frames or load the YOLO/SAM models on this route.

This setup keeps the API origin private. Docker publishes it only on host
loopback, and the optional Cloudflare Tunnel makes an HTTPS hostname available
without opening an inbound server port.

## Local run

From `Ciclopes-API`:

```sh
docker compose -f docker-compose.frame-results.yaml up --build
```

The local API is at `http://127.0.0.1:8001`; `/health` should return
`{"ok":true}`. Stop it with `Ctrl+C` or `docker compose -f
docker-compose.frame-results.yaml down`.

## Private server and HTTPS hostname

This example uses a remotely managed Cloudflare Tunnel. It requires a domain
managed by Cloudflare and a tunnel token created in the Cloudflare dashboard.
The token is a credential: keep it in the server's ignored `.env` file or a
secret manager, never in GitHub Pages variables or frontend code.

1. On the server, install Docker and clone this repository. In
   `Ciclopes-API`, create the ignored environment file:

   ```sh
   cp .env.example .env
   ```

2. Edit `.env` and set:

   ```text
   CICLOPES_CORS_ORIGINS=https://ahellmann201.github.io
   CICLOPES_METRICS_TOKEN=<a-long-random-secret>
   CLOUDFLARE_TUNNEL_TOKEN=<the-tunnel-token>
   CICLOPES_TRUSTED_PROXY_IPS=172.30.8.2/32
   ```

   Generate the metrics secret with `openssl rand -hex 32`. The Compose file
   pins the tunnel container at `172.30.8.2` and trusts Cloudflare's visitor IP
   header only from that address. If `172.30.8.0/24` overlaps a network on your
   server, change the subnet and both fixed addresses in the Compose file and
   update `CICLOPES_TRUSTED_PROXY_IPS` to match.

3. In Cloudflare Zero Trust, create a remotely managed tunnel. Add a public
   hostname such as `ciclopes-api.your-domain.org` and route its service to
   `http://ciclopes-frame-results:8000`. The tunnel container and API share a
   private Docker network, so this service name resolves inside that network.

4. Start both containers:

   ```sh
   docker compose --profile tunnel -f docker-compose.frame-results.yaml up -d --build
   ```

   The API remains bound to `127.0.0.1:8001` on the host. Do not change that to
   `0.0.0.0`, and do not open port 8001 in the server firewall. The Tunnel
   connects outward and proxies HTTPS requests to the private container.

5. In the GitHub repository, add an **Actions variable** named
   `CICLOPES_API_BASE` with `https://ciclopes-api.your-domain.org`, then deploy
   the frontend. The Pages workflow injects it at build time. It is a public
   address, not a secret.

6. Check `https://ciclopes-api.your-domain.org/health`, then run an analysis
   from the deployed app. The app's origin must exactly match one of the
   `CICLOPES_CORS_ORIGINS` entries. CORS allows browsers from those origins; it
   does not authenticate callers or prevent command-line clients from using
   the API.

## Request protections

- `/laneballs/frame-results`: 20 requests per client IP per 60 seconds by
  default. Health checks allow 120 per minute; other paths allow 30 per minute.
- The frame-results JSON body is capped at 5 MiB before parsing. The schema
  also limits each request to 600 frames.
- The limiter uses the direct peer IP by default. Behind the configured Docker
  tunnel, it reads `CF-Connecting-IP` only when the connection came from the
  tunnel container's trusted address. The Render Blueprint opts into that
  header because Render's public ingress is Cloudflare-backed. Do not enable
  that Render setting on a service reachable outside that trusted ingress.
- Only exact HTTP/HTTPS origins are accepted; `*` is rejected. For production,
  set the Pages origin only. Add local origins only on a development instance.
- The frame-results endpoint is anonymous so the static Pages demo can call
  it. Rate limits and CORS reduce abuse but are not login/authentication. If
  this becomes a general public service, add RevMetrix session validation or a
  server-issued short-lived access token.

The rate counters are in-memory and reset when the API restarts. The API logs
request IDs, endpoint category, status, payload byte count, and duration. It
does not log request bodies or client IPs. For persistent alerting/cost
monitoring, use Cloudflare analytics or a hosted metrics/logging service.

## View usage

Set `CICLOPES_METRICS_TOKEN` in the server `.env` file. The token is never sent
to the browser. Then query the protected aggregate report from the server or
your admin machine:

```sh
curl -H "Authorization: Bearer $CICLOPES_METRICS_TOKEN" \
  https://ciclopes-api.your-domain.org/ops/usage
```

The report includes total and last-hour request counts, counts by endpoint and
HTTP status, received bytes, uptime, and average/maximum latency. It contains
no caller addresses and disappears when the process restarts. Without a
configured token, `/ops/usage` returns 404.

## Limits and deployment notes

- The deployed frontend and API both need HTTPS; an HTTPS Pages site cannot
  call an HTTP API from the browser.
- Keep the server's Docker/Cloudflare credentials outside source control.
- Rotate the tunnel token if it is exposed. Rotate the metrics token if it is
  exposed.
- The API's health endpoint is public and intentionally minimal. The usage
  endpoint requires its server-only bearer token.
- This lightweight container does not include full video inference. The
  existing full API in `main.py` still has separate model and storage
  requirements.

## Render free web service

The repository-root [`render.yaml`](../render.yaml) deploys only the lightweight
frame-results API as a Render Docker web service. The browser continues to run
ONNX; this service consumes the submitted detections and calculates lane-space
path and kinematics. It does not host the full YOLO/SAM video inference API.

1. Push this branch to GitHub, then in Render choose **New > Blueprint** and
   connect `ahellmann201/RevCapstoneFa26` on branch
   `ciclopes-api-hosting-test`. Render reads the root `render.yaml` and builds
   `Ciclopes-API/Dockerfile.frame-results`.
2. Deploy the Blueprint. It generates a secret `CICLOPES_METRICS_TOKEN` for
   the protected `/ops/usage` endpoint. Keep that value in Render; do not add it
   to GitHub Pages or the frontend.
3. Copy the HTTPS service URL from Render. It will be a stable `onrender.com`
   URL for that Render service. Set the GitHub repository Actions variable
   `CICLOPES_API_BASE` to that URL, then deploy the Pages frontend.
4. Check `<render-url>/health`, then run a browser analysis from the deployed
   page. If the free service has been idle, its first request can take about a
   minute while it wakes. Open `/health` shortly before the demo to warm it up.

The Blueprint allows only `https://ahellmann201.github.io` through CORS by
default. Add another exact origin to `CICLOPES_CORS_ORIGINS` in the Render
Dashboard only if the demo is served from a different origin. Render's ingress
passes requests through Cloudflare, so the Blueprint enables
`CICLOPES_TRUST_CF_CONNECTING_IP` for correct per-client rate limits. Keep this
setting disabled on deployments that are not behind Render's Cloudflare-backed
public ingress. Rate limits and usage counters remain in-memory and reset when
the free instance restarts or sleeps.

Render's free web services can sleep after 15 minutes without traffic and may
restart. Their filesystem is ephemeral; this API does not persist uploaded
videos or require a disk. See [Render's free-service limits](https://render.com/docs/free).

## RevMetrix production deployment

The production Pages workflow sets `VITE_CICLOPES_API_BASE` to
`https://api.revmetrix.io/ciclopes` explicitly. An older repository variable pointing
to Render is intentionally ignored. Local builds can still use their own environment
variable. The earlier variable-based setup above is an alternative deployment recipe.
The service runs separately from the bowling API on DigitalOcean, with port 8001
bound to host loopback. Nginx Proxy Manager routes `/ciclopes/` to the service and
strips that prefix. Its host configuration is persisted in Proxy Manager's advanced
configuration. Only the known proxy IP is trusted by Uvicorn for forwarded client
addresses; the proxy overwrites X-Forwarded-For rather than accepting a caller's value.
The service accepts the exact Pages origin and applies request-size and rate limits.
The service receives compact detection JSON, not original uploaded videos.
Live pose inference and video persistence between the analysis and saved sample pages
remain separate work. The optional metrics endpoint stays disabled unless configured.
