# 12 — TradingView live data bridge to AMI

## Architecture

TradingView Pine is a thin, outbound-only adapter. The new ami_live_bridge.pine script sends one JSON BAR_CLOSE event for each live, confirmed chart bar. The AMI server validates the OHLCV packet, stores it under the authenticated AMI user's TradingView connection, exposes the bars from GET /api/tv/bars, and can run the existing TypeScript SMC engine over the received series.

Pine is not the place for the full AMI quant/SMC engine. The larger algorithms, confluence profiles, trace ledger, scans and research services execute on AMI's server. Pine does not pull the server's code or settings into its runtime, and AMI cannot remotely rewrite the inputs of a saved TradingView script.

## Data flow

1. Generate a per-user secret in AMI → BRIDGE.
2. Add pine/ami_live_bridge.pine to the corresponding TradingView chart.
3. Set the exact AMI canonical instrument identifier and timeframe in the indicator inputs. For example, an OANDA XAUUSD chart can be mapped to AMI XAUUSD=X.
4. Paste the one-time per-user secret into the indicator input.
5. Create one TradingView alert with **Any alert() function call** and the AMI webhook URL.
6. AMI receives confirmed BAR_CLOSE packets, stores OHLCV and makes the stream available in the LIVE desk's TV STREAM feed selector.

## Credential warning and ingress hardening

The current adapter includes the per-user AMI bearer token in the JSON alert body because the existing webhook maps that token hash to one AMI account. Treat the token, Pine input and alert configuration as private: do not publish or share them, and rotate the token from AMI → BRIDGE if exposed.

TradingView's webhook guidance advises against putting sensitive credentials in webhook bodies. This implementation preserves the existing per-user token contract for compatibility, but it is a documented security trade-off, not the strongest possible ingress design. TradingView also documents HTTPS certificate information that the receiving application can verify. A production hardening follow-up should validate TradingView's HTTPS client certificate at the public ingress and redesign account routing so that the Pine payload does not need to carry a reusable bearer credential. That certificate verification is not implemented in this PR.

The existing ami_bias_engine.pine and ami_smc_engine.pine remain available for Pine-side strategy events. They are separate from the bar-stream adapter; enabling the bar adapter is what gives AMI's larger server-side engines the TradingView chart's own confirmed candles.

## Local development URL

TradingView cannot post a webhook to localhost, a private LAN address or an arbitrary development port. Its webhook sender requires a public, reachable endpoint, and TradingView documents localhost/private-IP failures and its accepted port restriction. Use HTTPS on port 443.

For temporary local testing, run the AMI app on the local machine (default Next.js development port 3000), then start a Cloudflare Quick Tunnel in another terminal:

    cloudflared tunnel --url http://localhost:3000

Copy the generated https://....trycloudflare.com hostname and set the TradingView alert's webhook URL to:

    https://YOUR-QUICK-TUNNEL-HOST/api/tv/webhook

Keep the AMI app and tunnel process running while the alert is active. The temporary hostname changes when a Quick Tunnel is restarted. Quick Tunnels are for development/testing only and have no uptime guarantee; use a named Cloudflare Tunnel or the deployed AMI HTTPS domain for a persistent endpoint.

## Bar format and validation

The adapter sends:
- AMI canonical symbol and the TradingView ticker identifier
- canonical AMI timeframe
- bar open and close timestamps in Unix milliseconds
- open, high, low, close and volume
- a confirmed=true flag
- an idempotency key based on symbol, timeframe and close timestamp

The webhook rejects malformed bars, non-positive prices, negative volume, invalid high/low relationships, mismatched close prices and unconfirmed packets. Duplicate webhook retries are acknowledged without creating duplicate events. The default event tape excludes BAR_CLOSE snapshots so bar frequency does not hide strategy events.

Bars are retained per user, symbol and timeframe. Old stream rows are pruned periodically after the buffer grows beyond the configured retention window. The API returns at most 2,000 bars for the workstation and 10,000 bars for server-side SMC analysis.

## Important limits

- The alert starts streaming from activation time. Pine's realtime alerts do not backfill historical candles. The stream may need to warm up before the SMC scanner has enough bars for stable pivots and setup lifecycle calculations.
- The LIVE desk can switch between AMI provider data and the TradingView stream. Radar remains on AMI provider feeds and is not changed by the focused chart's feed selection.
- The TradingView stream is only as fresh as completed TradingView bars and webhook delivery. It is not tick data.
- The script does not read webhook acknowledgements. AMI verifies receipt by polling the user-authenticated bars API.
- The generated one-time token is a bearer secret. Keep it private, do not paste it into public screenshots or source control, and rotate it from AMI → BRIDGE if it is exposed.
- One active alert per canonical symbol/timeframe is recommended. Multiple chart venues mapped to the same canonical AMI symbol/timeframe would collide on the same unique bar event key.

## API

- POST /api/tv/webhook accepts BAR_CLOSE along with the existing strategy events.
- GET /api/tv/bars?symbol=XAUUSD%3DX&tf=5m&limit=500&days=30 returns the authenticated user's recent TradingView OHLCV series.
- GET /api/candles?symbol=XAUUSD%3DX&tf=5m&source=tradingview returns the stream for the LIVE chart.
- GET /api/smc?symbol=XAUUSD%3DX&tf=5m&days=2&source=tradingview runs the SMC engine using the TradingView bars and records its results in the user's SMC trace ledger.

No broker connection or order-routing path is added.
