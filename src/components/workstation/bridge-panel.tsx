"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Copy, ExternalLink, KeyRound, RefreshCw, ShieldCheck, ShieldOff, Webhook } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface TokenStatus {
  configured: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}
interface TradingViewEvent {
  id: string;
  eventKey: string;
  event: string;
  symbol: string;
  tf: string;
  preset: string | null;
  dir: number;
  price: number;
  stop: number | null;
  setupId: string | null;
  details: Record<string, unknown> | null;
  receivedAt: string;
}
interface EventResponse {
  events: TradingViewEvent[];
  total: number;
  generatedAt: number;
}
interface BarStreamResponse {
  symbol: string;
  tf: string;
  bars: Array<{ t: number; ct: number; o: number; h: number; l: number; c: number; v: number }>;
  quality: { coverage: string; bars: number; note?: string };
  latestReceivedAt: string | null;
  tvTicker: string | null;
}
interface SmcResponse {
  analysis: {
    asOf: number | null;
    structure: {
      trend: number;
      internalTrend: number;
      lastInternalSwingHigh: { price: number } | null;
      lastInternalSwingLow: { price: number } | null;
      lastSwingHigh: { price: number } | null;
      lastSwingLow: { price: number } | null;
      equilibrium: number | null;
      premium: boolean;
      discount: boolean;
    };
    recentSweep: { direction: string; price: number; time: number } | null;
    liquidityPools: Array<{ id: string; side: string; price: number; swept: boolean }>;
    activeFvgs: Array<{ id: string; direction: string; top: number; bottom: number; touched: boolean }>;
    activeOrderBlocks: Array<{ id: string; direction: string; top: number; bottom: number; touched: boolean }>;
    setups: Array<{ id: string; direction: string; status: string; entryPrice: number; stopPrice: number; targetPrice: number; resultR: number | null }>;
    metrics: { setups: number; wins: number; losses: number; active: number; winRate: number; profitFactor: number; expectancyR: number };
  };
  dataQuality: { coverage: string; bars: number; note?: string };
  researchOnly: boolean;
}

function fmtPrice(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "—" : value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 5 });
}
function fmtTime(value: string | number | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}
function eventTone(event: string): string {
  if (event.includes("TARGET") || event === "ENTRY" || event === "MSS" || event === "BOS") return "text-[#4bc39a]";
  if (event.includes("STOP") || event.includes("INVALID") || event === "CHOCH") return "text-[#ef777d]";
  if (event.includes("SWEEP") || event.includes("CREATED") || event.includes("TRIGGERED")) return "text-[#e7b86d]";
  return "text-[#8193a3]";
}

export function BridgePanel({ focusSymbol }: { focusSymbol: string }) {
  const [tokenStatus, setTokenStatus] = useState<TokenStatus | null>(null);
  const [events, setEvents] = useState<EventResponse | null>(null);
  const [smc, setSmc] = useState<SmcResponse | null>(null);
  const [barStream, setBarStream] = useState<BarStreamResponse | null>(null);
  const [oneTimeToken, setOneTimeToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [copyState, setCopyState] = useState("Copy secret");
  const [error, setError] = useState("");

  const refreshTokenStatus = useCallback(async () => {
    const response = await fetch("/api/tv/token", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load TradingView connection status.");
    setTokenStatus((await response.json()) as TokenStatus);
  }, []);

  const refreshEvents = useCallback(async () => {
    const response = await fetch("/api/tv/webhook?limit=40", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load TradingView events.");
    setEvents((await response.json()) as EventResponse);
  }, []);

  const refreshSmc = useCallback(async () => {
    const params = new URLSearchParams({ symbol: focusSymbol, tf: "5m", days: "2" });
    const response = await fetch("/api/smc?" + params.toString(), { cache: "no-store" });
    if (!response.ok) throw new Error("SMC snapshot unavailable for " + focusSymbol + ".");
    setSmc((await response.json()) as SmcResponse);
  }, [focusSymbol]);

  const refreshBarStream = useCallback(async () => {
    const params = new URLSearchParams({ symbol: focusSymbol, tf: "5m", days: "30", limit: "1000" });
    const response = await fetch("/api/tv/bars?" + params.toString(), { cache: "no-store" });
    if (!response.ok) throw new Error("TradingView bar stream status unavailable.");
    setBarStream((await response.json()) as BarStreamResponse);
  }, [focusSymbol]);

  const refreshAll = useCallback(async () => {
    setError("");
    try {
      await Promise.all([refreshTokenStatus(), refreshEvents(), refreshSmc(), refreshBarStream()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bridge refresh failed.");
    }
  }, [refreshTokenStatus, refreshEvents, refreshSmc, refreshBarStream]);

  useEffect(() => {
    void refreshAll();
    const timer = window.setInterval(() => {
      void Promise.all([refreshEvents(), refreshSmc(), refreshBarStream()]).catch((e) => {
        setError(e instanceof Error ? e.message : "Bridge refresh failed.");
      });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [refreshAll, refreshEvents, refreshSmc, refreshBarStream]);

  const generateToken = async () => {
    setBusy(true);
    setError("");
    setOneTimeToken("");
    try {
      const response = await fetch("/api/tv/token", { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not generate a token.");
      setOneTimeToken(body.token as string);
      await refreshTokenStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not generate a token.");
    } finally {
      setBusy(false);
    }
  };

  const revokeToken = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/tv/token", { method: "DELETE" });
      if (!response.ok) throw new Error("Could not revoke the TradingView token.");
      setOneTimeToken("");
      await refreshTokenStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not revoke token.");
    } finally {
      setBusy(false);
    }
  };

  const copyToken = async () => {
    if (!oneTimeToken) return;
    try {
      await navigator.clipboard.writeText(oneTimeToken);
      setCopyState("Copied");
      window.setTimeout(() => setCopyState("Copy secret"), 1800);
    } catch {
      setError("Clipboard access was blocked; select and copy the secret manually.");
    }
  };

  const analysis = smc?.analysis;
  const metrics = analysis?.metrics;
  const trendLabel = analysis?.structure.trend === 1 ? "BULLISH" : analysis?.structure.trend === -1 ? "BEARISH" : "NEUTRAL";

  return (
    <section className="panel flex-1 min-h-0 flex flex-col overflow-hidden" aria-label="TradingView bridge and SMC monitor">
      <header className="panel-head shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Webhook className="w-3.5 h-3.5 text-[#73a8e8]" />
          <span className="truncate">TRADINGVIEW BRIDGE</span>
          <span className="chip hidden sm:inline-flex">PER-USER TOKEN · PAPER ONLY</span>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void refreshAll()} className="h-6 w-7 px-0 text-[#8193a3]" aria-label="Refresh bridge">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto ami-scroll p-2 space-y-2">
        {error && (
          <div role="alert" className="rounded-md border border-[#5c2b31] bg-[#301919] px-3 py-2 text-[10px] text-[#ef9a9e]">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
          <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3 space-y-2" aria-label="TradingView webhook secret">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca]">
                <KeyRound className="w-3.5 h-3.5" /> WEBHOOK CREDENTIAL
              </div>
              <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px]", tokenStatus?.configured ? "border-[#2b5c48] bg-[#123025] text-[#4bc39a]" : "border-[#5c4a2b] bg-[#302719] text-[#e7b86d]")}>
                {tokenStatus?.configured ? <ShieldCheck className="w-3 h-3" /> : <ShieldOff className="w-3 h-3" />}
                {tokenStatus?.configured ? "CONNECTED" : "NOT CONFIGURED"}
              </span>
            </div>
            <p className="text-[10px] text-[#8193a3] leading-relaxed">
              Generate a private 256-bit secret for this AMI account. The raw value is shown once and only its SHA-256 hash is stored.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void generateToken()} disabled={busy} className="h-7 text-[10px] bg-[#25435c] hover:bg-[#315673]">
                <KeyRound className="w-3 h-3 mr-1" /> {tokenStatus?.configured ? "Rotate secret" : "Generate secret"}
              </Button>
              {tokenStatus?.configured && (
                <Button size="sm" variant="outline" onClick={() => void revokeToken()} disabled={busy} className="h-7 text-[10px] border-[#5c2b31] text-[#ef9a9e] hover:bg-[#301919]">
                  Revoke
                </Button>
              )}
            </div>
            {oneTimeToken && (
              <div className="space-y-1.5">
                <label className="text-[9px] text-[#e7b86d] font-bold">COPY NOW — THIS SECRET CANNOT BE RETRIEVED AGAIN</label>
                <div className="flex gap-1.5">
                  <Input type="text" readOnly value={oneTimeToken} className="h-8 text-[10px] font-mono bg-[#071019] border-[#34506a] text-[#e5edf4]" aria-label="One-time TradingView secret" />
                  <Button size="sm" variant="outline" onClick={() => void copyToken()} className="h-8 shrink-0 text-[10px] border-[#34506a]">
                    <Copy className="w-3 h-3 mr-1" /> {copyState}
                  </Button>
                </div>
              </div>
            )}
            <div className="border-t border-[#1f303d] pt-2 space-y-1 text-[9px] text-[#687e90]">
              <div>Created: <span className="text-[#aebdca]">{fmtTime(tokenStatus?.createdAt)}</span></div>
              <div>Last webhook: <span className="text-[#aebdca]">{fmtTime(tokenStatus?.lastUsedAt)}</span></div>
              <div>Webhook URL: <code className="text-[#73a8e8]">/api/tv/webhook</code></div>
            </div>
          </section>

          <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3 space-y-2" aria-label="TradingView installation">
            <div className="flex items-center gap-2 text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca]">
              <ExternalLink className="w-3.5 h-3.5" /> INSTALLATION
            </div>
            <ol className="space-y-1.5 text-[10px] text-[#aebdca] list-decimal pl-4">
              <li>For continuous confirmed OHLCV streaming, use <code className="text-[#73a8e8]">pine/ami_live_bridge.pine</code>. The larger quant/SMC logic then runs inside AMI, not Pine.</li>
              <li>For Pine-side strategy event alerts, the existing <code className="text-[#73a8e8]">ami_bias_engine.pine</code> and <code className="text-[#73a8e8]">ami_smc_engine.pine</code> remain available.</li>
              <li>Add the Live Data Bridge to the matching TradingView chart and set its AMI canonical symbol (for example XAUUSD=X) and timeframe.</li>
              <li>Paste the one-time secret into the input <b>Per-user AMI webhook token</b>, then create an alert using <b>Any alert() function call</b>.</li>
              <li>Use the public HTTPS webhook URL of your deployment or secure local tunnel. Stream status and received bars appear below. Keep the token private.</li>
            </ol>
            <div className="rounded-md border border-[#5c4a2b] bg-[#302719] p-2 text-[9px] leading-relaxed text-[#e7c58f]">
              The current per-user AMI bearer secret is included in the webhook JSON body for account routing. Keep the Pine input and alert private; never publish screenshots or share the configured script. TradingView advises against sending sensitive credentials in webhook bodies. Rotate the secret immediately if exposed. Certificate-verified ingress is a separate security-hardening step and is not enabled yet.
            </div>
            <div className="rounded-md border border-[#263746] bg-[#0a141d] p-2 text-[9px] text-[#8193a3]">
              TradingView's broker emulator is not AMI's portfolio backtester. Use AMI Lab runs for cost-aware results, split-sample robustness and canonical stop-first OHLC accounting.
            </div>
          </section>
        </div>

        <section className="rounded-lg border border-[#34506a] bg-[#0d1822] p-3 space-y-2" aria-label="TradingView live bar stream">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] font-extrabold tracking-[0.08em] text-[#c1d3e2]">LIVE BAR STREAM · {focusSymbol} · 5m</div>
            <span className={cn("rounded border px-1.5 py-0.5 text-[9px]", (barStream?.bars.length ?? 0) >= 1 ? "border-[#2b5c48] bg-[#123025] text-[#4bc39a]" : "border-[#5c4a2b] bg-[#302719] text-[#e7b86d]")}>
              {(barStream?.bars.length ?? 0) >= 1 ? "BUFFERED" : "WAITING"}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[9px]">
            <div><div className="text-[#687e90]">BUFFERED BARS</div><div className="text-[12px] font-bold text-[#d5e0e9]">{barStream?.quality.bars ?? 0}</div></div>
            <div><div className="text-[#687e90]">COVERAGE</div><div className="text-[12px] font-bold text-[#d5e0e9]">{barStream?.quality.coverage ?? "—"}</div></div>
            <div><div className="text-[#687e90]">CHART SOURCE</div><div className="text-[12px] font-bold text-[#d5e0e9]">{barStream?.tvTicker ?? "—"}</div></div>
            <div><div className="text-[#687e90]">LAST RECEIVED</div><div className="text-[12px] font-bold text-[#d5e0e9]">{fmtTime(barStream?.latestReceivedAt)}</div></div>
          </div>
          <p className="text-[9px] text-[#8193a3]">{barStream?.quality.note ?? "Waiting for the first confirmed TradingView bar. Activate an alert on the AMI Live Data Bridge indicator."}</p>
          <p className="text-[8px] text-[#687e90]">The stream starts when the TradingView alert is activated; Pine alerts do not backfill historical candles. Select TV STREAM in the LIVE desk to analyze these bars locally.</p>
        </section>

        <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3 space-y-2" aria-label="SMC structure snapshot">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca]">
              <Activity className="w-3.5 h-3.5" /> SMC SNAPSHOT · {focusSymbol} · 5m
            </div>
            <span className={cn("rounded border px-1.5 py-0.5 text-[9px]", analysis?.structure.trend === 1 ? "border-[#2b5c48] bg-[#123025] text-[#4bc39a]" : analysis?.structure.trend === -1 ? "border-[#5c2b31] bg-[#301919] text-[#ef777d]" : "border-[#2b3e4d] bg-[#152330] text-[#8193a3]")}>
              {analysis ? trendLabel : "LOADING"}
            </span>
          </div>
          {analysis && metrics ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-9 gap-1.5">
                {[
                  ["Setups", String(metrics.setups)],
                  ["Wins", String(metrics.wins)],
                  ["Losses", String(metrics.losses)],
                  ["Win rate", metrics.winRate.toFixed(1) + "%"],
                  ["Profit factor", metrics.profitFactor >= 99 ? "∞" : metrics.profitFactor.toFixed(2)],
                  ["Expectancy", metrics.expectancyR.toFixed(2) + "R"],
                  ["Active", String(metrics.active)],
                  ["FVG / OB", analysis.activeFvgs.length + " / " + analysis.activeOrderBlocks.length],
                  ["Liquidity pools", String(analysis.liquidityPools.length)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded border border-[#1b2a35] bg-[#0a121a] p-2 min-w-0">
                    <div className="text-[8px] text-[#687e90]">{label}</div>
                    <div className="text-[12px] font-bold text-[#d7e2ec] tnum truncate">{value}</div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-[9px] text-[#8193a3]">
                <div>Last swing high <span className="text-[#e5edf4] tnum">{fmtPrice(analysis.structure.lastSwingHigh?.price)}</span></div>
                <div>Last swing low <span className="text-[#e5edf4] tnum">{fmtPrice(analysis.structure.lastSwingLow?.price)}</span></div>
                <div>Internal trend <span className="text-[#e5edf4]">{analysis.structure.internalTrend === 1 ? "BULLISH" : analysis.structure.internalTrend === -1 ? "BEARISH" : "NEUTRAL"}</span></div>
                <div>Equilibrium <span className="text-[#e5edf4] tnum">{fmtPrice(analysis.structure.equilibrium)}</span></div>
                <div>Internal high / low <span className="text-[#e5edf4] tnum">{fmtPrice(analysis.structure.lastInternalSwingHigh?.price)} / {fmtPrice(analysis.structure.lastInternalSwingLow?.price)}</span></div>
                <div>Liquidity pools <span className="text-[#e5edf4]">{analysis.liquidityPools.filter((pool) => !pool.swept).length} active / {analysis.liquidityPools.filter((pool) => pool.swept).length} swept</span></div>
                <div>Latest sweep <span className="text-[#e5edf4]">{analysis.recentSweep?.direction ?? "—"}</span></div>
              </div>
              {analysis.setups.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-[9px]">
                    <thead className="text-[#687e90] border-b border-[#1f303d]">
                      <tr><th className="text-left py-1">SETUP</th><th className="text-left">STATE</th><th className="text-right">ENTRY</th><th className="text-right">STOP</th><th className="text-right">TARGET</th><th className="text-right">R</th></tr>
                    </thead>
                    <tbody>
                      {analysis.setups.slice(-8).reverse().map((setup) => (
                        <tr key={setup.id} className="border-b border-[#141f2a]">
                          <td className={cn("py-1 font-semibold", setup.direction === "bullish" ? "text-[#4bc39a]" : "text-[#ef777d]")}>{setup.direction.toUpperCase()}</td>
                          <td className="text-[#aebdca]">{setup.status}</td>
                          <td className="text-right tnum">{fmtPrice(setup.entryPrice)}</td>
                          <td className="text-right tnum">{fmtPrice(setup.stopPrice)}</td>
                          <td className="text-right tnum">{fmtPrice(setup.targetPrice)}</td>
                          <td className="text-right tnum">{setup.resultR == null ? "—" : setup.resultR.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-[9px] text-[#687e90]">No SMC setups in this returned data window.</p>}
              <div className="text-[8px] text-[#687e90]">
                Data: {smc?.dataQuality.coverage} · {smc?.dataQuality.bars.toLocaleString()} closed bars · {smc?.dataQuality.note ?? "No provider warning"}
              </div>
            </>
          ) : <p className="text-[10px] text-[#687e90]">Loading confirmed-bar structure and setup states…</p>}
          <p className="text-[8px] text-[#687e90]">SMC snapshot metrics are gross per-setup research statistics, not net-of-costs portfolio results.</p>
        </section>

        <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3 space-y-2" aria-label="TradingView event tape">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca]">TRADINGVIEW EVENT TAPE</div>
            <span className="text-[9px] text-[#687e90] tnum">{events?.total ?? 0} stored events · refreshes every 15s</span>
          </div>
          {events?.events.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[9px]">
                <thead className="text-[#687e90] border-b border-[#1f303d]">
                  <tr><th className="text-left py-1">RECEIVED</th><th className="text-left">EVENT</th><th className="text-left">SYMBOL</th><th className="text-left">TF</th><th className="text-left">SETUP</th><th className="text-right">PRICE</th><th className="text-right">STOP</th></tr>
                </thead>
                <tbody>
                  {events.events.map((event) => (
                    <tr key={event.id} className="border-b border-[#141f2a]">
                      <td className="py-1 text-[#687e90] whitespace-nowrap">{fmtTime(event.receivedAt)}</td>
                      <td className={cn("font-bold whitespace-nowrap", eventTone(event.event))}>{event.event}</td>
                      <td>{event.symbol}</td>
                      <td>{event.tf}</td>
                      <td className="max-w-[180px] truncate text-[#8193a3]">{event.setupId ?? "—"}</td>
                      <td className="text-right tnum">{fmtPrice(event.price)}</td>
                      <td className="text-right tnum">{fmtPrice(event.stop)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[10px] text-[#687e90]">No TradingView alerts received yet. After the Pine strategy sends its first confirmed event, it will appear here.</p>
          )}
        </section>
      </div>
    </section>
  );
}
