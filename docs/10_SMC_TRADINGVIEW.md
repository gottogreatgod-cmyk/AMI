# 10 — SMC + TradingView companion

## Scope and safety

The SMC extension adds a deterministic, closed-bar market-structure scanner and a separate TradingView Pine v6 strategy. It is a research/paper-trading feature. It does not connect to a broker, route orders, or arm live execution.

The canonical portfolio backtester in `src/lib/engine/backtest.ts` remains the source of truth for AMI strategy research: next-open fills, configured per-instrument costs, ATR/structural risk sizing, liquidation modelling, conservative stop-before-target ordering, and the existing robustness scoring. TradingView's broker emulator is a chart-side companion and can differ on intrabar sequencing.

## Added files and integration points

| Path | Purpose |
|---|---|
| `src/lib/engine/smc.ts` | Confirmed pivots, liquidity sweeps, BOS/CHoCH, MSS, displacement, FVG/OB zones, setup lifecycle and gross R statistics |
| `src/lib/engine/smc.test.ts` | Deterministic lifecycle tests |
| `pine/ami_smc_engine.pine` | Pine v6 overlay/strategy, drawings, dashboard, paper strategy orders and JSON alerts |
| `src/app/api/smc/route.ts` | Authenticated read-only SMC snapshot for the focused chart |
| `src/app/api/opportunities/route.ts` | Bounded cross-market SMC opportunity radar for up to eight selected symbols |
| `src/app/api/tv/token/route.ts` | Per-user TradingView webhook secret create/status/revoke |
| `src/app/api/tv/webhook/route.ts` | Authenticated-by-secret webhook ingress and per-user event tape |
| `prisma/schema.prisma` | TradingViewConnection and TradingViewEvent persistence |

The strategy registry adds `smc-xauusd-5m-sweep-mss-fvg` as a conservative starting profile. It uses 5m XAUUSD, a 1h EMA(20/50) gate, 0.5% base risk, a structural sweep-extreme stop with an ATR buffer, and a 2R target. It is a test configuration, not a claim that the rules have an edge.

## Unified live opportunity desk

The workstation now opens on the **LIVE** tab. It is the decision surface over the existing market feed and deterministic AMI engines; it does not replace the canonical backtester or create broker orders.

The Live desk reads these authenticated endpoints:

| Endpoint | Role |
|---|---|
| `GET /api/candles` | Closed OHLCV bars for the selected symbol/timeframe |
| `GET /api/smc` | Confirmed structure, liquidity, FVG/OB zones, and setup lifecycle |
| `GET /api/signals` | Current states from the user's saved AMI quant strategies |
| `GET /api/markets` | Provider quote snapshots and cross-market context |

The chart can show confirmed external swing high/low, equilibrium, unswept equal-high/equal-low pools, sweep/MSS/BOS/CHoCH/retest markers, and the selected setup's FVG boundaries, planned midpoint, structural invalidation and target. A cross-market radar scans a bounded core universe (XAUUSD, GC, NQ, BTC, ETH, PAXG and EURUSD by default) and lets a plan move focus to its symbol. The **WAITING ROOM** contains only active `WAITING`, `TRIGGERED` and simulated `OPEN` setups. Closed, invalidated and expired plans remain available in the detail view for audit context; they are not presented as opportunities awaiting entry.

### Entry-plan semantics

- **WAITING:** AMI has confirmed the sweep → opposite structure break → displacement → FVG sequence. The planned entry is the selected zone midpoint. The sweep-extreme stop is the structural invalidation level; the target is derived from the configured R multiple.
- **Quote inside zone:** this is proximity information only. A live/provider quote touching the FVG does not trigger an entry.
- **TRIGGERED:** the scanner observed a completed candle retesting the midpoint. The canonical model fill is the following candle open.
- **MODEL OPEN:** this is the historical OHLC lifecycle simulation, not a brokerage position or a live account position.
- **INVALIDATED / EXPIRED / TARGET / STOP:** terminal lifecycle outcomes remain in the history, not the active waiting queue.

The chart's price lines are visual references to the selected plan. Quant strategy states are shown as independent directional votes and HTF gate states; the UI does not turn them into an undocumented composite probability or score.

### Inter-market backdrop

The Live desk includes NQ continuous futures (`NQ=F`), VIX (`^VIX`) and Gold continuous futures (`GC=F`) price/change snapshots as context. These are not entry triggers and are not treated as interchangeable instruments. In particular, AMI does not hard-code a permanent inverse VIX/Nasdaq relationship: compare each instrument's own structure, levels, volatility and acceptance/rejection behaviour.

### Refresh and data freshness

The workstation requests the SMC, candles, saved signals, market snapshots and cross-market radar on a 30-second client polling interval. Market quote snapshots are cached for 30 seconds; short-horizon OHLC series (up to 7 requested days) are cached for 60 seconds by the data provider layer. This is periodic polling, **not a websocket tick feed**. Provider quotes may be delayed or stale, and are not executable broker prices. The scanner and setup confirmation are based on closed bars, and each panel displays the source/coverage and analysis timestamp where available. A quote entering a zone must never be confused with a confirmed closed-bar retest.

The existing **DESK**, **LAB**, **ANALYST** and **BRIDGE** tabs remain available. The Bridge tab is wired into the main workstation and continues to hold TradingView token management and inbound event history. TradingView remains an outbound signal/event companion; AMI's local engine is authoritative for AMI-side analysis.

## Scanner definitions

- **Swing points:** a pivot is published only after the configured number of right-hand bars have closed. The original pivot bar is retained for drawing, but the pivot is not actionable before confirmation.
- **Liquidity sweep:** price trades beyond the latest confirmed external swing and closes back through that level.
- **BOS / CHoCH:** a closed candle breaks a confirmed swing. The first break or continuation is BOS; a break opposite the tracked external trend is CHoCH.
- **MSS candidate:** a prior sweep is followed by a break in the opposite direction, a displacement candle, and a three-candle FVG on the same closed bar.
- **Displacement:** real body must exceed the configured ATR multiple and body/range fraction.
- **FVG:** bullish gap = current low above the high two bars earlier; bearish gap = current high below the low two bars earlier. Minimum size is ATR-normalized.
- **Order block:** first opposite-colour candle found in the configured lookback before displacement. Optional overlap requires the OB and FVG ranges to intersect.
- **Premium/discount:** optional directional restriction uses the latest confirmed external swing high/low midpoint. This range is an explicit approximation, not a universal ICT interpretation.
- **Retest:** a waiting setup signals when a later closed bar touches the FVG/selected-zone midpoint. AMI's backtester executes at the next bar open and rejects an open already beyond the structural stop.
- **Lifecycle:** WAITING → TRIGGERED → OPEN → TARGET_HIT / STOP_HIT, or INVALIDATED / EXPIRED. OHLC bars that touch both stop and target resolve as stop-first in the AMI scanner/backtester.

The TypeScript session filter currently uses explicit UTC windows (Asia 00:00–08:00, London 07:00–13:00, New York 13:00–21:00). It does not yet model DST in the server scanner. Pine uses the named TradingView time zones and session inputs, which do observe DST.

## Data support

The engine registry adds `5m` for Binance and Yahoo, and the `XAUUSD=X` Yahoo research symbol. Yahoo intraday coverage is limited; the 5m instrument profile is capped at approximately 60 days and the API reports provider coverage. Verify that the provider symbol is currently returning complete bars before relying on it.

`XAUUSD=X` is a provider research series, not a broker-specific CFD contract. Feed precision, point value, spread, commissions, and sessions vary by broker. The seeded 0.8 bps fee + 1.2 bps slippage is an initial research assumption and must be calibrated before comparing with a broker's TradingView chart. PAXGUSDT and GC=F remain separate gold proxies; their prices and trading sessions are not interchangeable.

## API usage

All routes require an authenticated AMI session except webhook POST, which uses the per-user token.

### SMC snapshot

`GET /api/smc?symbol=XAUUSD%3DX&tf=5m&days=30&pivotLength=3`

Returns structure, recent sweep, active FVG/OB zones, setup states, gross R summary, data-quality provenance and a research-only flag. The historical signal/stop vectors used by the backtester are intentionally omitted from the HTTP response.

### Cross-market opportunity radar

`GET /api/opportunities?tf=5m`

Returns active SMC setups across the default core research universe: `XAUUSD=X`, `GC=F`, `NQ=F`, `BTCUSDT`, `ETHUSDT`, `PAXGUSDT` and `EURUSD=X`. An optional comma-separated `symbols` parameter can select up to eight registered non-index instruments. Per-symbol provider failures are reported independently so one unavailable feed does not hide the other markets.

Each active plan includes its direction, lifecycle status, midpoint, FVG bounds, structural stop, target and distance from the latest closed-bar close. The radar has bounded provider concurrency and a 30-second response cache. Its distance ordering is only proximity to the planned entry, not a probability, profitability or strategy-quality ranking. The VIX index remains contextual and is intentionally excluded from entry scanning.

### TradingView token

- `GET /api/tv/token`: shows whether a secret is configured, its creation time, last-use time and revocation state. It never returns the secret.
- `POST /api/tv/token`: rotates/creates a 256-bit random hex secret. Copy it immediately; only its SHA-256 digest is stored, so the raw token cannot be retrieved later.
- `DELETE /api/tv/token`: revokes the current secret.

### Webhook

Set the Pine input **Per-user AMI webhook token** to the secret returned by `POST /api/tv/token`. Configure a TradingView alert using **Any alert() function call** and the AMI Pine strategy. Point the alert to the deployment's `/api/tv/webhook` URL.

Accepted event names include SIGNAL/ENTRY/EXIT/BIAS, SWEEP, EQUAL_HIGHS/EQUAL_LOWS, BOS, CHOCH, MSS, FVG, ORDER_BLOCK, FVG_TOUCHED/FVG_MITIGATED/FVG_INVALIDATED, OB_TOUCHED/OB_MITIGATED/OB_INVALIDATED, SETUP_CREATED, SETUP_TRIGGERED, TARGET_HIT, STOP_HIT, SETUP_EXPIRED and SETUP_INVALIDATED.

The webhook:
- enforces a 16 KB request cap and validates required numeric and string fields;
- maps the random secret hash to exactly one AMI user;
- rejects revoked, malformed or unknown tokens;
- stores events under that user with a per-user unique idempotency key;
- acknowledges duplicate retries without creating duplicate rows;
- returns only the current user's event history from authenticated GET requests.

Do not paste the webhook secret into public screenshots, shared Pine source, Git commits, or public issue trackers. Rotate it immediately if exposed.

## Persistence setup

The existing project scripts use Prisma SQLite. For an existing checkout, pull the feature branch, install dependencies, then run:

```bash
bun install
bun run db:generate
bun run db:push
bun run test:smc
bun run lint
bun run build
```

The added SQL migration records the two new tables, but this repository's existing schema has historically been managed with `prisma db push`; do not assume that running only `prisma migrate deploy` initializes an empty database. Back up the SQLite file before changing a populated database.

## TradingView installation

The branch keeps two separate Pine strategies:

- `pine/ami_bias_engine.pine` — existing AMI quantitative baseline with Donchian-break and TS-momentum presets, HTF gate, ATR stop/trail and risk dashboard. The named 1D and 4H presets enforce their chart timeframe; choose Custom for other intervals.
- `pine/ami_smc_engine.pine` — the SMC strategy with liquidity sweeps, structure shifts, FVG/OB retests and the setup lifecycle dashboard.

1. Open `pine/ami_smc_engine.pine` in the repository and copy the complete source into TradingView Pine Editor.
2. Save it as **AMI SMC Bias Engine** and add it to a chart. The intended starting chart is your broker's XAUUSD 5m feed; confirm the symbol and point value are correct.
3. Start with HTF bias = 1h EMA trend, fast 20 / slow 50; quant confirmation Off; session Any; OB overlap Off; premium/discount Off. Then add filters one at a time and measure the effect.
4. For TradingView broker-emulator costs, calibrate Strategy Properties to the instrument and broker. The script has an initial 0.02% commission assumption per side, aligned only approximately with the seeded AMI XAUUSD research cost model.
5. Add an alert with **Any alert() function call** and the webhook URL. The Pine input accepts only a 64-character hex token.
6. Compare Pine chart results with AMI's canonical strategy runs. Pine's limit/stop fill conventions and intrabar broker-emulator ordering are not identical to AMI's OHLC simulation.

## Known limitations / acceptance gates

- Pine source is not compiled by the AMI TypeScript build. It must be pasted into TradingView Pine Editor and compile-tested on the target symbol/timeframe before use.
- The TypeScript SMC setup scanner is a transparent baseline, not a claim to implement every proprietary or subjective ICT convention. OB selection, external dealing-range selection and MSS classification need explicit, testable definitions.
- TypeScript session filters are UTC windows and are not DST-aware; Pine named time zones are.
- The public Yahoo 5m XAUUSD feed, historical coverage and precision must be verified on the deployed environment.
- The SMC API's per-setup metrics are gross and do not replace strategy-level AMI net-of-costs runs, split-sample checks or robustness verdicts.
- The Pine strategy supports a single active setup/position at a time. It submits a paper market entry after the confirmed midpoint retest and, with `process_orders_on_close=false`, targets the next bar's open; the AMI scanner/backtester independently applies its canonical next-open fill. Multi-setup concurrency and cross-symbol portfolio risk remain AMI research-engine concerns.
- No live broker integration, order routing or automatic execution is introduced.
