"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, Crosshair, Radar, RefreshCw, Settings2, ShieldAlert, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Bar, Timeframe } from "@/lib/engine/types";
import { MiniChart, type ChartMarker, type ChartPriceLevel } from "./mini-chart";
import { fmtPrice, fmtTime, usePolling } from "./hooks";
import { cn } from "@/lib/utils";
import { DEFAULT_WORKSPACE_SETTINGS, type WorkspaceSettings } from "@/lib/settings/confluence";
import { LiveSettingsSheet } from "./live-settings";

const TIMEFRAMES: Timeframe[] = ["5m", "15m", "45m", "1h", "3h", "4h", "1d", "1w"];

interface MarketOption {
  symbol: string;
  name: string;
  decimals: number;
}
interface MarketRow extends MarketOption {
  price: number | null;
  changePct: number | null;
  fresh: boolean;
}
interface MarketsResponse {
  markets: MarketRow[];
  fetchedAt: number;
}
interface CandlesResponse {
  symbol: string;
  tf: Timeframe;
  bars: Bar[];
  quality: {
    provider: string;
    bars: number;
    coverage: string;
    coveredDays: number;
    note?: string;
  };
}
interface Setup {
  id: string;
  direction: "bullish" | "bearish";
  status: "WAITING" | "TRIGGERED" | "OPEN" | "TARGET_HIT" | "STOP_HIT" | "INVALIDATED" | "EXPIRED";
  createdAt: number;
  sweepPrice: number;
  fvgTop: number;
  fvgBottom: number;
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  triggerIndex: number | null;
  entryAt: number | null;
  actualEntry: number | null;
  resultR: number | null;
  confluenceTrace: Array<{
    key: string;
    label: string;
    mode: "core" | "required" | "supporting" | "observe";
    state: "passed" | "failed" | "unavailable";
    value?: number | string | null;
    detail: string;
  }>;
}
interface SmcEvent {
  type: string;
  direction: "bullish" | "bearish" | null;
  index: number;
  time: number;
  price: number;
  setupId?: string;
  detail?: string;
}
interface SmcResponse {
  analysis: {
    asOf: number | null;
    structure: {
      trend: -1 | 0 | 1;
      internalTrend: -1 | 0 | 1;
      lastSwingHigh: { price: number; time: number } | null;
      lastSwingLow: { price: number; time: number } | null;
      equilibrium: number | null;
      premium: boolean;
      discount: boolean;
    };
    recentSweep: SmcEvent | null;
    liquidityPools: Array<{ id: string; side: "buy-side" | "sell-side"; price: number; swept: boolean }>;
    activeFvgs: Array<{ id: string; direction: string; top: number; bottom: number; touched: boolean }>;
    activeOrderBlocks: Array<{ id: string; direction: string; top: number; bottom: number; touched: boolean }>;
    setups: Setup[];
    events: SmcEvent[];
    metrics: { setups: number; wins: number; losses: number; active: number; winRate: number; profitFactor: number; expectancyR: number };
  };
  trace: {
    events: Array<{ eventKey: string; type: string; direction: "bullish" | "bearish" | null; time: number; price: number; configVersion: number; engineVersion: string }>;
    evaluations: Array<{
      id: string;
      direction: "bullish" | "bearish";
      status: "QUALIFIED" | "REJECTED";
      lifecycleStatus: string;
      createdAt: number;
      entryPrice: number;
      stopPrice: number;
      targetPrice: number;
      confluenceTrace: Setup["confluenceTrace"];
      configVersion: number;
      engineVersion: string;
      bar: { time: number; open: number; high: number; low: number; close: number; volume: number };
      atr: number;
      configSnapshot: {
        pivotLength: number;
        internalPivotLength: number;
        equalLiquidityToleranceAtr: number;
        maxBarsAfterSweep: number;
        minDisplacementAtr: number;
        minFvgAtr: number;
        orderBlockLookback: number;
        requireOrderBlockOverlap: boolean;
        requirePremiumDiscount: boolean;
        orderBlockMode: "required" | "supporting" | "observe";
        premiumDiscountMode: "required" | "supporting" | "observe";
        sessionMode: "required" | "supporting" | "observe";
        stopBufferAtr: number;
        targetR: number;
        maxHoldingBars: number;
        maxSetups: number;
        sessionFilter: "any" | "london" | "new-york" | "asia";
      };
    }>;
    totalEvents: number;
    totalEvaluations: number;
  };
  settingsVersion: number;
  dataQuality: { provider: string; coverage: string; bars: number; coveredDays: number; note?: string };
  generatedAt: number;
  researchOnly: boolean;
}
interface SignalState {
  strategyKey: string;
  strategyName: string;
  tf: string;
  bias: "long" | "short" | "flat" | null;
  rawBias?: "long" | "short" | null;
  gateBlocked?: boolean;
  htfState: string;
  asOfTs: number;
}
interface SignalsResponse {
  symbol: string;
  states: SignalState[];
  generatedAt: number;
}

interface RadarPlan {
  id: string;
  direction: "bullish" | "bearish";
  status: "WAITING" | "TRIGGERED" | "OPEN";
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  distanceToEntryPct: number | null;
}
interface RadarItem {
  symbol: string;
  name: string;
  trend: -1 | 0 | 1;
  activeSetups: RadarPlan[];
  activeFvgs: number;
  activeOrderBlocks: number;
  dataQuality: { coverage: string; bars: number };
  error: string | null;
}
interface RadarResponse {
  timeframe: Timeframe;
  items: RadarItem[];
  activeSetups: number;
  scanned: number;
  failed: number;
  generatedAt: number;
}

function trendText(value: number): string {
  return value > 0 ? "BULLISH" : value < 0 ? "BEARISH" : "NEUTRAL";
}
function trendTone(value: number): string {
  return value > 0 ? "text-[#4bc39a]" : value < 0 ? "text-[#ef777d]" : "text-[#8193a3]";
}
function statusTone(status: Setup["status"]): string {
  if (status === "WAITING" || status === "TRIGGERED") return "border-[#5c4a2b] bg-[#302719] text-[#e7b86d]";
  if (status === "OPEN") return "border-[#2b3e5c] bg-[#13203a] text-[#73a8e8]";
  if (status === "TARGET_HIT") return "border-[#2b5c48] bg-[#123025] text-[#4bc39a]";
  return "border-[#5c2b31] bg-[#301919] text-[#ef777d]";
}
function statusLabel(status: Setup["status"]): string {
  return status === "OPEN" ? "MODEL OPEN" : status.replace("_", " ");
}
function directionLabel(direction: Setup["direction"]): string {
  return direction === "bullish" ? "LONG" : "SHORT";
}
function percentDistance(price: number | null, level: number): string {
  if (price == null || !Number.isFinite(price) || price === 0) return "—";
  return ((Math.abs(level - price) / price) * 100).toFixed(2) + "%";
}
function tfDays(tf: Timeframe): number {
  if (tf === "5m") return 2;
  if (tf === "15m" || tf === "45m") return 7;
  if (tf === "1h" || tf === "3h") return 30;
  if (tf === "4h") return 90;
  return 365;
}

export function LivePanel({
  focusSymbol,
  symbols,
  onFocus,
}: {
  focusSymbol: string;
  symbols: MarketOption[];
  onFocus: (symbol: string) => void;
}) {
  const [tf, setTf] = useState<Timeframe>("5m");
  const [feedSource, setFeedSource] = useState<"provider" | "tradingview">("provider");
  const [selectedSetupId, setSelectedSetupId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(DEFAULT_WORKSPACE_SETTINGS);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/settings/confluence")
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load chart settings");
        return response.json() as Promise<{ settings: WorkspaceSettings; version: number }>;
      })
      .then((payload) => {
        if (!active) return;
        setWorkspaceSettings(payload.settings);
        setSettingsVersion(payload.version);
      })
      .catch((error: unknown) => {
        if (active) setSettingsError(error instanceof Error ? error.message : "Settings unavailable");
      });
    return () => { active = false; };
  }, []);
  const saveWorkspaceSettings = async () => {
    setSettingsSaving(true);
    setSettingsError(null);
    try {
      const response = await fetch("/api/settings/confluence", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(workspaceSettings),
      });
      const payload = await response.json() as { settings?: WorkspaceSettings; version?: number; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not save chart settings");
      if (payload.settings) setWorkspaceSettings(payload.settings);
      setSettingsVersion(payload.version ?? settingsVersion + 1);
      setSettingsOpen(false);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : "Settings could not be saved");
    } finally {
      setSettingsSaving(false);
    }
  };
  const display = workspaceSettings.display;
  const suffix = "&_=" + String(refreshKey);
  const sourceParam = "&source=" + feedSource;
  const smcUrl = "/api/smc?symbol=" + encodeURIComponent(focusSymbol) + "&tf=" + tf + "&days=" + tfDays(tf) + sourceParam + suffix;
  const candlesUrl = "/api/candles?symbol=" + encodeURIComponent(focusSymbol) + "&tf=" + tf + "&limit=600&days=" + tfDays(tf) + sourceParam + suffix;
  const signalsUrl = "/api/signals?symbol=" + encodeURIComponent(focusSymbol) + suffix;

  const smc = usePolling<SmcResponse>(smcUrl, 30_000);
  const candles = usePolling<CandlesResponse>(candlesUrl, 30_000);
  const signals = usePolling<SignalsResponse>(signalsUrl, 30_000);
  const markets = usePolling<MarketsResponse>("/api/markets", 30_000);
  const radar = usePolling<RadarResponse>("/api/opportunities?tf=" + tf, 30_000);

  const analysis = smc.data?.analysis;
  const market = markets.data?.markets.find((item) => item.symbol === focusSymbol);
  const candleBars = candles.data?.bars ?? [];
  const latestBar = candleBars[candleBars.length - 1] ?? null;
  const quoteIsFresh = !!market?.fresh && !!markets.data && Date.now() - markets.data.fetchedAt < 90_000;
  const quote = feedSource === "tradingview"
    ? latestBar?.c ?? null
    : quoteIsFresh && market?.price != null ? market.price : latestBar?.c ?? null;
  const decimals = market?.decimals ?? symbols.find((item) => item.symbol === focusSymbol)?.decimals ?? 2;

  const activeSetups = useMemo(
    () => (analysis?.setups ?? [])
      .filter((item) => item.status === "WAITING" || item.status === "TRIGGERED" || item.status === "OPEN")
      .sort((a, b) => b.createdAt - a.createdAt),
    [analysis?.setups]
  );
  const recentSetups = useMemo(
    () => (analysis?.setups ?? []).slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 8),
    [analysis?.setups]
  );
  const radarPlans = useMemo(
    () => (radar.data?.items ?? [])
      .flatMap((item) => item.activeSetups.map((setup) => ({ ...setup, symbol: item.symbol, marketName: item.name, trend: item.trend })))
      .sort((a, b) => {
        const rank = (status: RadarPlan["status"]) => status === "WAITING" ? 0 : status === "TRIGGERED" ? 1 : 2;
        return rank(a.status) - rank(b.status) ||
          (a.distanceToEntryPct ?? Number.POSITIVE_INFINITY) - (b.distanceToEntryPct ?? Number.POSITIVE_INFINITY);
      })
      .slice(0, 10),
    [radar.data]
  );
  // Only active plans appear in the waiting queue. If none are active, the
  // detail pane may still show the latest closed setup for audit context.
  const candidates = activeSetups;
  const selectedSetup =
    activeSetups.find((item) => item.id === selectedSetupId) ??
    recentSetups.find((item) => item.id === selectedSetupId) ??
    activeSetups[0] ??
    recentSetups[0] ??
    null;

  const chartMarkers = useMemo<ChartMarker[]>(() => {
    return (analysis?.events ?? [])
      .filter((event) => {
        if (event.type === "SWEEP") return display.showSweepMarkers;
        if (event.type === "MSS") return display.showMssMarkers;
        if (event.type === "BOS" || event.type === "CHOCH") return display.showStructureMarkers;
        if (event.type === "SETUP_TRIGGERED") return display.showRetestMarkers;
        if (event.type.startsWith("SWING_")) return display.showSwingLabels;
        return false;
      })
      .slice(-80)
      .map((event): ChartMarker => {
        const bullish = event.direction === "bullish";
        const isStructure = event.type === "BOS" || event.type === "CHOCH";
        const swingLabel = event.type.startsWith("SWING_") ? event.type.slice(6) : null;
        return {
          time: event.time,
          position: bullish ? "belowBar" : "aboveBar",
          color: swingLabel ? "#b69af0" : event.type === "MSS" ? "#73a8e8" : event.type === "SWEEP" ? "#e7b86d" : bullish ? "#4bc39a" : "#ef777d",
          shape: event.type === "SWEEP" ? "circle" : bullish ? "arrowUp" : "arrowDown",
          text: event.type === "SETUP_TRIGGERED" ? "RETEST" : swingLabel ?? (isStructure ? event.type : event.type),
        };
      });
  }, [analysis?.events, display]);

  const chartLevels = useMemo<ChartPriceLevel[]>(() => {
    const levels: ChartPriceLevel[] = [];
    if (display.showActiveSetupLevels && selectedSetup && ["WAITING", "TRIGGERED", "OPEN"].includes(selectedSetup.status)) {
      levels.push(
        { id: "zone-high", price: selectedSetup.fvgTop, title: "FVG HIGH", color: "#e7b86d", lineStyle: 2 },
        { id: "zone-low", price: selectedSetup.fvgBottom, title: "FVG LOW", color: "#e7b86d", lineStyle: 2 },
        { id: "entry", price: selectedSetup.entryPrice, title: "ENTRY MID", color: "#73a8e8", lineStyle: 0 },
        { id: "stop", price: selectedSetup.stopPrice, title: "INVALIDATION", color: "#ef777d", lineStyle: 2 },
        { id: "target", price: selectedSetup.targetPrice, title: "TARGET", color: "#4bc39a", lineStyle: 2 },
      );
    }
    if (display.showSwingLevels && analysis?.structure.lastSwingHigh) levels.push({ id: "swing-high", price: analysis.structure.lastSwingHigh.price, title: "SWING HIGH", color: "#b69af0", lineStyle: 3 });
    if (display.showSwingLevels && analysis?.structure.lastSwingLow) levels.push({ id: "swing-low", price: analysis.structure.lastSwingLow.price, title: "SWING LOW", color: "#b69af0", lineStyle: 3 });
    if (display.showEquilibrium && analysis?.structure.equilibrium != null) levels.push({ id: "equilibrium", price: analysis.structure.equilibrium, title: "EQUILIBRIUM", color: "#8193a3", lineStyle: 1 });
    if (display.showLiquidityLevels) {
      (analysis?.liquidityPools ?? []).filter((pool) => !pool.swept).slice(-3).forEach((pool, index) => {
        levels.push({ id: pool.id, price: pool.price, title: pool.side === "buy-side" ? "EQH LIQ " + String(index + 1) : "EQL LIQ " + String(index + 1), color: "#e7b86d", lineStyle: 2 });
      });
    }
    return levels;
  }, [analysis, selectedSetup, display]);

  const selectedAudit = selectedSetup
    ? (smc.data?.trace.evaluations ?? []).find((item) => item.id === selectedSetup.id) ?? null
    : null;

  const alignedVotes = selectedSetup
    ? (signals.data?.states ?? []).filter((item) => item.bias === (selectedSetup.direction === "bullish" ? "long" : "short"))
    : [];
  const opposingVotes = selectedSetup
    ? (signals.data?.states ?? []).filter((item) => item.bias != null && item.bias !== "flat" && item.bias !== (selectedSetup.direction === "bullish" ? "long" : "short"))
    : [];
  const quoteInsideZone = !!selectedSetup && quote != null &&
    quote >= selectedSetup.fvgBottom && quote <= selectedSetup.fvgTop;
  const planEntry = selectedSetup?.actualEntry ?? selectedSetup?.entryPrice ?? null;
  const targetR = selectedSetup && planEntry != null
    ? Math.abs(selectedSetup.targetPrice - planEntry) / Math.max(Math.abs(planEntry - selectedSetup.stopPrice), 1e-12)
    : null;
  const trend = analysis?.structure.trend ?? 0;
  const internalTrend = analysis?.structure.internalTrend ?? 0;
  const generatedAt = smc.data?.generatedAt ?? null;
  const isLoading = smc.loading && !smc.data;
  const error = smc.error ?? candles.error ?? radar.error ?? null;

  return (
    <section className="panel flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden" aria-label="Live trading opportunity workspace">
      <header className="panel-head shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Radar className="w-3.5 h-3.5 text-[#73a8e8]" />
          <span className="truncate">LIVE OPPORTUNITY DESK</span>
          <span className="chip hidden sm:inline-flex">CLOSED-BAR ENGINE · PAPER RESEARCH</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Select value={feedSource} onValueChange={(value) => setFeedSource(value as "provider" | "tradingview")}>
            <SelectTrigger className="h-7 w-[104px] bg-[#0a121a] border-[#223546] text-[10px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[#0e1720] border-[#223546] text-[11px]">
              <SelectItem value="provider">PROVIDER</SelectItem>
              <SelectItem value="tradingview">TV STREAM</SelectItem>
            </SelectContent>
          </Select>
          <Select value={focusSymbol} onValueChange={onFocus}>
            <SelectTrigger className="h-7 w-[112px] bg-[#0a121a] border-[#223546] text-[10px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[#0e1720] border-[#223546] text-[11px] max-h-72">
              {symbols.map((item) => (
                <SelectItem key={item.symbol} value={item.symbol}>{item.symbol}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={tf} onValueChange={(value) => setTf(value as Timeframe)}>
            <SelectTrigger className="h-7 w-[70px] bg-[#0a121a] border-[#223546] text-[10px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[#0e1720] border-[#223546] text-[11px]">
              {TIMEFRAMES.map((item) => (
                <SelectItem key={item} value={item}>{item}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="ghost" onClick={() => setSettingsOpen(true)} className="h-7 w-7 p-0 text-[#8193a3]" aria-label="Open chart and confluence settings">
            <Settings2 className="w-3.5 h-3.5" />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setRefreshKey((value) => value + 1)} className="h-7 w-7 p-0 text-[#8193a3]" aria-label="Refresh live opportunity desk">
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto ami-scroll p-2 space-y-2">
        {settingsError && <div role="status" className="rounded-md border border-[#5c4a2b] bg-[#302719] px-3 py-2 text-[10px] text-[#e7b86d]">{settingsError}</div>}
        {feedSource === "tradingview" && candles.data && candles.data.bars.length === 0 && (
          <div role="status" className="rounded-md border border-[#34506a] bg-[#0d1822] px-3 py-2 text-[10px] text-[#aebdca]">
            Waiting for confirmed TradingView bars for {focusSymbol} · {tf}. Activate the AMI Live Data Bridge alert; historical bars are not backfilled by TradingView webhooks.
          </div>
        )}
        {error && (
          <div role="status" className="rounded-md border border-[#5c4a2b] bg-[#302719] px-3 py-2 text-[10px] text-[#e7b86d]">
            Feed notice: {error}. Retained data remains visible where available.
          </div>
        )}

        {display.showSummaryMetrics && <div className="grid grid-cols-2 xl:grid-cols-5 gap-1.5">
          <Metric label={feedSource === "tradingview" ? "TRADINGVIEW CLOSE" : "PROVIDER QUOTE"} value={fmtPrice(quote, decimals)} detail={feedSource === "tradingview" ? "latest received confirmed bar" : quoteIsFresh ? "provider snapshot" : "last closed bar"} />
          <Metric label="EXTERNAL STRUCTURE" value={trendText(trend)} detail="confirmed swing structure" tone={trendTone(trend)} />
          <Metric label="INTERNAL STRUCTURE" value={trendText(internalTrend)} detail="confirmed internal breaks" tone={trendTone(internalTrend)} />
          <Metric label="ACTIVE SETUPS" value={String(analysis?.metrics.active ?? "—")} detail="waiting / triggered / model open" />
          <Metric label="ACTIVE ZONES" value={String((analysis?.activeFvgs.length ?? 0) + (analysis?.activeOrderBlocks.length ?? 0))} detail="unmitigated FVG + OB" />
        </div>}
        {display.showRadar && <section className="rounded-lg border border-[#34506a] bg-[#0d1822] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[10px] font-extrabold tracking-[0.08em] text-[#c1d3e2]">
              <Radar className="w-3.5 h-3.5 text-[#73a8e8]" /> CROSS-MARKET OPPORTUNITY RADAR
            </div>
            <span className="text-[9px] text-[#8193a3]">
              {radar.data ? radar.data.scanned + " / " + radar.data.items.length + " feeds · " + radar.data.activeSetups + " active" : "scanning core markets…"}
            </span>
          </div>
          {radarPlans.length > 0 ? (
            <>
              <div className="text-[8px] text-[#687e90]">Closest planned entries first · proximity is not a quality score or entry trigger</div>
              {feedSource === "tradingview" && <div className="text-[8px] text-[#e7b86d]">Radar remains on AMI provider feeds; the focused chart and SMC analysis use the selected TradingView stream.</div>}
              <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-1.5">
                {radarPlans.map((plan) => {
                  const planDecimals = symbols.find((item) => item.symbol === plan.symbol)?.decimals ?? 2;
                  return (
                  <button
                    key={plan.symbol + "-" + plan.id}
                    type="button"
                    onClick={() => { onFocus(plan.symbol); setSelectedSetupId(plan.id); }}
                    className="rounded-md border border-[#263d50] bg-[#0a141d] hover:bg-[#132230] p-2 text-left min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold text-[#d5e0e9] truncate">{plan.symbol} · {plan.direction === "bullish" ? "LONG" : "SHORT"}</span>
                      <span className={cn("rounded border px-1.5 py-0.5 text-[8px] font-bold", statusTone(plan.status))}>{statusLabel(plan.status)}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1 mt-2 text-[8px]">
                      <span className="text-[#687e90]">ENTRY <b className="block text-[#73a8e8] text-[10px] tnum">{fmtPrice(plan.entryPrice, planDecimals)}</b></span>
                      <span className="text-[#687e90]">STOP <b className="block text-[#ef9a9e] text-[10px] tnum">{fmtPrice(plan.stopPrice, planDecimals)}</b></span>
                      <span className="text-[#687e90]">TARGET <b className="block text-[#86d6b8] text-[10px] tnum">{fmtPrice(plan.targetPrice, planDecimals)}</b></span>
                    </div>
                    <div className="text-[8px] text-[#8193a3] mt-1">
                      {plan.distanceToEntryPct == null ? "distance n/a" : plan.distanceToEntryPct.toFixed(2) + "% from last close"} · {plan.marketName}
                    </div>
                  </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="rounded-md border border-dashed border-[#263746] px-3 py-3 text-[9px] text-[#8193a3]">
              {radar.loading && !radar.data
                ? "Scanning the core instrument set for closed-bar sweep → MSS → FVG retest plans…"
                : radar.data && radar.data.failed === radar.data.items.length && radar.data.items.length > 0
                  ? "Market radar could not retrieve any of the selected provider feeds. Check provider health and data coverage."
                  : "No active plans across the core scan universe on this timeframe. The engine will display a plan only after its closed-bar conditions exist."}
            </div>
          )}
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[8px] text-[#687e90]">
            {(radar.data?.items ?? []).map((item) => (
              <button key={item.symbol} type="button" onClick={() => onFocus(item.symbol)} className="hover:text-[#c1d0dc]">
                {item.symbol}: {item.error ? "DATA GAP" : trendText(item.trend) + " · " + item.activeSetups.length + " plans"}
              </button>
            ))}
            {radar.data?.failed ? <span>{radar.data.failed} feed error(s)</span> : null}
          </div>
        </section>}

        <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,0.9fr)] gap-2">
          <div className="min-w-0 space-y-2">
            <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#1f303d]">
                <div className="flex items-center gap-2 min-w-0">
                  <Activity className="w-3.5 h-3.5 text-[#73a8e8]" />
                  <span className="text-[10px] font-extrabold tracking-[0.08em]">PRICE MAP · {focusSymbol} · {tf}</span>
                  <span className="text-[9px] text-[#687e90] hidden sm:inline">{candles.data?.quality.coverage ?? "loading feed"}</span>
                </div>
                <span className="text-[9px] text-[#8193a3] tnum">
                  {candles.data?.bars.length ?? 0} bars · {candles.data?.quality.provider?.toUpperCase() ?? "—"}
                </span>
              </div>
              <div className="h-[350px] sm:h-[430px] p-1">
                <MiniChart bars={candles.data?.bars ?? []} markers={chartMarkers} levels={chartLevels} decimals={decimals} chartId={"live-" + focusSymbol + "-" + tf} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 border-t border-[#1f303d] text-[9px] text-[#8193a3]">
                <span><i className="inline-block w-2 h-2 rounded-full bg-[#e7b86d] mr-1" />FVG boundary</span>
                <span><i className="inline-block w-2 h-2 rounded-full bg-[#73a8e8] mr-1" />planned midpoint</span>
                <span><i className="inline-block w-2 h-2 rounded-full bg-[#ef777d] mr-1" />invalidation</span>
                <span><i className="inline-block w-2 h-2 rounded-full bg-[#4bc39a] mr-1" />target</span>
              </div>
            </section>

            {(display.showStructurePanel || display.showSwingLevels || display.showEquilibrium || display.showFvgZones || display.showOrderBlockZones || display.showLiquidityLevels) && (
              <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca]">MARKET STRUCTURE & LIQUIDITY</div>
                  <span className="text-[9px] text-[#687e90]">as of {analysis?.asOf ? fmtTime(analysis.asOf) : "—"}</span>
                </div>
                {display.showStructurePanel && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[10px]">
                    <StructureValue label="EXTERNAL TREND" value={trendText(trend)} />
                    <StructureValue label="INTERNAL TREND" value={trendText(internalTrend)} />
                    <StructureValue label="RECENT SWEEP" value={analysis?.recentSweep?.direction ? analysis.recentSweep.direction.toUpperCase() + " · " + fmtPrice(analysis.recentSweep.price, decimals) : "NONE"} />
                  </div>
                )}
                {(display.showSwingLevels || display.showEquilibrium) && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[10px] mt-2">
                    {display.showSwingLevels && <StructureValue label="LAST SWING HIGH" value={fmtPrice(analysis?.structure.lastSwingHigh?.price, decimals)} />}
                    {display.showSwingLevels && <StructureValue label="LAST SWING LOW" value={fmtPrice(analysis?.structure.lastSwingLow?.price, decimals)} />}
                    {display.showEquilibrium && <StructureValue label="EQUILIBRIUM" value={fmtPrice(analysis?.structure.equilibrium, decimals)} />}
                  </div>
                )}
                {(display.showFvgZones || display.showOrderBlockZones || display.showLiquidityLevels) && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
                    {display.showFvgZones && <ZoneList title="ACTIVE FAIR VALUE GAPS" items={analysis?.activeFvgs.slice(-5) ?? []} decimals={decimals} />}
                    {display.showOrderBlockZones && <ZoneList title="ACTIVE ORDER BLOCKS" items={analysis?.activeOrderBlocks.slice(-5) ?? []} decimals={decimals} />}
                    {display.showLiquidityLevels && <LiquidityList title="REPEATED EQUAL-HIGH / LOW LEVELS" items={analysis?.liquidityPools.slice(-6).reverse() ?? []} decimals={decimals} />}
                  </div>
                )}
              </section>
            )}

            {display.showQuantPanel && <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3">
              <div className="text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca] mb-2">QUANT ENGINE ALIGNMENT</div>
              {!signals.data && <div className="text-[10px] text-[#687e90]">Loading the saved AMI strategy states…</div>}
              {signals.data?.states.length === 0 && <div className="text-[10px] text-[#687e90]">No saved strategies are evaluating this symbol yet. Add strategy configurations in LAB.</div>}
              {signals.data?.states.map((item) => (
                <div key={item.strategyKey} className="flex items-center justify-between gap-2 py-1.5 border-t border-[#172633] first:border-0 text-[10px]">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{item.strategyName}</div>
                    <div className="text-[9px] text-[#687e90]">{item.tf} · HTF {item.htfState} · {item.asOfTs ? fmtTime(item.asOfTs) : "—"}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.gateBlocked && <span className="text-[#e7b86d]">GATE BLOCKED</span>}
                    <span className={cn("font-bold", item.bias === "long" ? "text-[#4bc39a]" : item.bias === "short" ? "text-[#ef777d]" : "text-[#687e90]")}>
                      {item.bias?.toUpperCase() ?? "FLAT"}
                    </span>
                  </div>
                </div>
              ))}
            </section>}
            {display.showIntermarketPanel && <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3">
              <div className="text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca] mb-2">INTER-MARKET CONTEXT · NOT AN ENTRY TRIGGER</div>
              <div className="grid grid-cols-3 gap-2">
                {(["NQ=F", "^VIX", "GC=F"] as const).map((symbol) => {
                  const item = markets.data?.markets.find((row) => row.symbol === symbol);
                  return (
                    <div key={symbol} className="rounded-md border border-[#1c2e3b] bg-[#0a141d] p-2 min-w-0">
                      <div className="text-[8px] text-[#8193a3] font-bold">{symbol}</div>
                      <div className="text-[11px] font-bold text-[#c1d0dc] tnum mt-1">{fmtPrice(item?.price, item?.decimals ?? 2)}</div>
                      <div className={cn("text-[9px] tnum mt-0.5", (item?.changePct ?? 0) > 0 ? "text-[#4bc39a]" : (item?.changePct ?? 0) < 0 ? "text-[#ef777d]" : "text-[#687e90]")}>
                        {item?.changePct == null ? "—" : ((item.changePct > 0 ? "+" : "") + item.changePct.toFixed(2) + "%")}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="text-[8px] text-[#687e90] mt-2">Use VIX / Nasdaq / Gold futures as backdrop and compare their own key levels and rejection/acceptance behaviour. AMI does not infer a fixed inverse-correlation rule.</div>
            </section>}

          </div>

          <div className="min-w-0 space-y-2">
            <section className="rounded-lg border border-[#34506a] bg-[#101d28] p-3">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-[10px] font-extrabold tracking-[0.08em] text-[#c1d3e2]">
                  <Crosshair className="w-3.5 h-3.5 text-[#73a8e8]" /> WAITING ROOM
                </div>
                <span className="chip">{activeSetups.length} ACTIVE</span>
              </div>
              {isLoading && <div className="text-[10px] text-[#8193a3]">Scanning closed bars for sweep → structure shift → displacement → FVG…</div>}
              {!isLoading && candidates.length === 0 && (
                <div className="rounded-md border border-dashed border-[#2b3e4d] p-3 text-[10px] text-[#8193a3] leading-relaxed">
                  No qualified SMC entry is waiting on this symbol and timeframe. AMI is watching for a confirmed liquidity raid, an opposite structure break with displacement, and a valid FVG. No entry price is fabricated while those conditions are absent.
                </div>
              )}
              <div className="space-y-1.5">
                {candidates.map((item) => {
                  const selected = selectedSetup?.id === item.id;
                  const inside = quote != null && quote >= item.fvgBottom && quote <= item.fvgTop;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedSetupId(item.id)}
                      aria-pressed={selected}
                      className={cn("w-full text-left rounded-md border p-2 transition-colors", selected ? "border-[#668db9] bg-[#172a3b]" : "border-[#243746] bg-[#0b141d] hover:bg-[#132230]")}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn("text-[10px] font-extrabold", item.direction === "bullish" ? "text-[#4bc39a]" : "text-[#ef777d]")}>{directionLabel(item.direction)} · {item.id.slice(-8)}</span>
                        <span className={cn("rounded border px-1.5 py-0.5 text-[8px] font-bold", statusTone(item.status))}>{statusLabel(item.status)}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1 mt-2 text-[9px]">
                        <span className="text-[#687e90]">ENTRY <b className="block text-[#c4d3df] tnum">{fmtPrice(item.entryPrice, decimals)}</b></span>
                        <span className="text-[#687e90]">STOP <b className="block text-[#ef9a9e] tnum">{fmtPrice(item.stopPrice, decimals)}</b></span>
                        <span className="text-[#687e90]">TARGET <b className="block text-[#86d6b8] tnum">{fmtPrice(item.targetPrice, decimals)}</b></span>
                      </div>
                      {item.status === "WAITING" && inside && <div className="text-[9px] text-[#e7b86d] mt-1">Provider quote is inside zone · closed-bar retest still required</div>}
                    </button>
                  );
                })}
              </div>
            </section>

            {selectedSetup && (
              <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca]">SELECTED TRADE PLAN</div>
                  <span className={cn("rounded border px-1.5 py-0.5 text-[8px] font-bold", statusTone(selectedSetup.status))}>{statusLabel(selectedSetup.status)}</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[9px] text-[#687e90]">DIRECTION</div>
                    <div className={cn("text-[17px] font-extrabold", selectedSetup.direction === "bullish" ? "text-[#4bc39a]" : "text-[#ef777d]")}>{directionLabel(selectedSetup.direction)}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-[#687e90]">REWARD / RISK MODEL</div>
                    <div className="text-[17px] font-extrabold text-[#d5e0e9]">{targetR != null ? targetR.toFixed(2) + "R" : "—"}</div>
                  </div>
                </div>

                <div className="rounded-md border border-[#34485a] bg-[#0a141e] p-2">
                  <div className="flex items-center justify-between text-[9px] text-[#8193a3]">
                    <span>FVG ENTRY ZONE</span>
                    <span>{percentDistance(quote, selectedSetup.entryPrice)} from midpoint</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    <PriceValue label="ZONE HIGH" value={selectedSetup.fvgTop} decimals={decimals} />
                    <PriceValue label="ZONE LOW" value={selectedSetup.fvgBottom} decimals={decimals} />
                  </div>
                  <div className="flex items-center justify-between border-t border-[#213242] mt-2 pt-2">
                    <span className="text-[9px] text-[#8193a3]">PLANNED MIDPOINT</span>
                    <b className="text-[13px] text-[#73a8e8] tnum">{fmtPrice(selectedSetup.entryPrice, decimals)}</b>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <PriceValue label="STRUCTURAL INVALIDATION" value={selectedSetup.stopPrice} decimals={decimals} tone="text-[#ef777d]" />
                  <PriceValue label="MODEL TARGET" value={selectedSetup.targetPrice} decimals={decimals} tone="text-[#4bc39a]" />
                </div>

                <div className={cn("rounded-md border p-2 text-[10px] leading-relaxed", selectedSetup.status === "WAITING" ? "border-[#5c4a2b] bg-[#302719] text-[#e7b86d]" : "border-[#2b3e5c] bg-[#13203a] text-[#a8c5e8]")}>
                  {selectedSetup.status === "WAITING" && (
                    <>
                      <div className="font-extrabold mb-1">{quoteInsideZone ? "QUOTE INSIDE ZONE · CONFIRMATION PENDING" : "WAIT FOR MIDPOINT RETEST"}</div>
                      A completed {tf} candle must retest the FVG midpoint. AMI then models entry at the following bar open. The provider quote touching the zone by itself is not a confirmed signal.
                    </>
                  )}
                  {selectedSetup.status === "TRIGGERED" && (
                    <>
                      <div className="font-extrabold mb-1">RETEST CONFIRMED IN THE CLOSED-BAR MODEL</div>
                      The scanner recorded the midpoint retest. AMI models the fill at the next bar open; this is not a broker order or a live position.
                    </>
                  )}
                  {selectedSetup.status === "OPEN" && (
                    <>
                      <div className="font-extrabold mb-1">MODEL POSITION OPEN</div>
                      This is an OHLC lifecycle state produced by the research scanner. It is not a connected brokerage position.
                    </>
                  )}
                  {!["WAITING", "TRIGGERED", "OPEN"].includes(selectedSetup.status) && (
                    <>
                      <div className="font-extrabold mb-1">SETUP CLOSED · {selectedSetup.status}</div>
                      This setup is retained for audit history. It is no longer an entry candidate.
                    </>
                  )}
                </div>

                <div className="space-y-1 text-[9px] text-[#8193a3]">
                  <div className="flex items-start gap-1.5"><ShieldAlert className="w-3 h-3 mt-0.5 shrink-0 text-[#ef777d]" /><span>Before retest: a breach of the sweep-extreme stop invalidates the setup.</span></div>
                  <div className="flex items-start gap-1.5"><Target className="w-3 h-3 mt-0.5 shrink-0 text-[#4bc39a]" /><span>Target is derived from the structural risk distance and configured R multiple.</span></div>
                </div>

                <div className="border-t border-[#1f303d] pt-2">
                  <div className="text-[9px] font-extrabold tracking-[0.07em] text-[#aebdca] mb-1.5">DIRECTIONAL QUANT VOTES · NOT A COMPOSITE SCORE</div>
                  <div className="flex flex-wrap gap-2 text-[10px]">
                    <span className="text-[#4bc39a]">{alignedVotes.length} aligned</span>
                    <span className="text-[#ef777d]">{opposingVotes.length} opposing</span>
                    <span className="text-[#8193a3]">{(signals.data?.states ?? []).filter((item) => item.bias == null || item.bias === "flat").length} flat</span>
                  </div>
                </div>
                {display.showConfluenceTrace && (
                  <details className="rounded-md border border-[#263746] bg-[#0a141d] p-2">
                    <summary className="cursor-pointer text-[9px] font-extrabold tracking-[0.08em] text-[#c1d3e2]">
                      FULL CONFLUENCE TRACE · {selectedAudit?.engineVersion ?? "LIVE ENGINE"} · CONFIG V{selectedAudit?.configVersion ?? settingsVersion}
                    </summary>
                    <div className="mt-2 space-y-2">
                      {(selectedAudit?.confluenceTrace ?? selectedSetup.confluenceTrace).map((item) => (
                        <div key={item.key} className="flex items-start justify-between gap-2 border-t border-[#1c2b38] pt-1.5 text-[9px]">
                          <div className="min-w-0">
                            <div className="font-semibold text-[#d5e0e9]">{item.label} <span className="text-[#687e90] font-normal">· {item.mode === "core" ? "CORE" : item.mode.toUpperCase()}</span></div>
                            <div className="text-[#8193a3] mt-0.5">{item.detail}</div>
                            {item.value != null && <div className="text-[#687e90] mt-0.5">Value: {typeof item.value === "number" ? item.value.toFixed(4) : item.value}</div>}
                          </div>
                          <span className={cn("shrink-0 font-bold", item.state === "passed" ? "text-[#4bc39a]" : item.state === "failed" ? "text-[#ef777d]" : "text-[#e7b86d]")}>{item.state.toUpperCase()}</span>
                        </div>
                      ))}
                      {selectedAudit && (
                        <div className="rounded border border-[#1f303d] p-2 text-[8px] text-[#687e90]">
                          CONFIG VERSION {selectedAudit.configVersion} · ENGINE {selectedAudit.engineVersion}
                          <div className="mt-1">CANDLE O {selectedAudit.bar.open} · H {selectedAudit.bar.high} · L {selectedAudit.bar.low} · C {selectedAudit.bar.close} · ATR {selectedAudit.atr.toFixed(4)}</div>
                          <div className="mt-1">ENGINE CONFIG: pivot {selectedAudit.configSnapshot.pivotLength} · internal {selectedAudit.configSnapshot.internalPivotLength} · displacement {selectedAudit.configSnapshot.minDisplacementAtr} ATR · FVG {selectedAudit.configSnapshot.minFvgAtr} ATR · target {selectedAudit.configSnapshot.targetR}R · max hold {selectedAudit.configSnapshot.maxHoldingBars} bars</div>
                          <div className="mt-1">CONFLUENCES: OB {selectedAudit.configSnapshot.orderBlockMode} · P/D {selectedAudit.configSnapshot.premiumDiscountMode} · session {selectedAudit.configSnapshot.sessionMode} ({selectedAudit.configSnapshot.sessionFilter})</div>
                        </div>
                      )}
                      <div className="text-[8px] text-[#687e90]">Original evidence and its settings snapshot are retained; changing chart visibility does not affect the record.</div>
                    </div>
                  </details>
                )}
              </section>
            )}

            {display.showAuditHistory && <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca]">PERSISTED TRACE HISTORY</div>
                <span className="text-[8px] text-[#687e90]">{smc.data?.trace.totalEvents ?? 0} events · {smc.data?.trace.totalEvaluations ?? 0} evaluations</span>
              </div>
              <div className="space-y-1.5">
                {(smc.data?.trace.evaluations ?? []).slice(0, 6).map((item) => (
                  <details key={item.id + "-" + String(item.configVersion) + "-" + item.engineVersion} className="border-t border-[#182734] first:border-0 pt-1.5 text-[9px]">
                    <summary className="flex cursor-pointer items-center justify-between gap-2">
                      <span className="text-[#c1d0dc]">{item.direction.toUpperCase()} · {item.id.slice(-8)}</span>
                      <span className={item.status === "REJECTED" ? "text-[#ef777d]" : "text-[#4bc39a]"}>{item.status} · V{item.configVersion}</span>
                      <span className="text-[#687e90]">{fmtTime(item.createdAt)}</span>
                    </summary>
                    <div className="mt-2 space-y-1.5 pl-2">
                      {item.confluenceTrace.map((evidence) => (
                        <div key={evidence.key} className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[#c1d0dc]">{evidence.label} · {evidence.mode === "core" ? "CORE" : evidence.mode.toUpperCase()}</div>
                            <div className="text-[#687e90]">{evidence.detail}</div>
                            {evidence.value != null && <div className="text-[#687e90]">Value: {typeof evidence.value === "number" ? evidence.value.toFixed(4) : evidence.value}</div>}
                          </div>
                          <span className={evidence.state === "passed" ? "text-[#4bc39a]" : evidence.state === "failed" ? "text-[#ef777d]" : "text-[#e7b86d]"}>{evidence.state.toUpperCase()}</span>
                        </div>
                      ))}
                      <div className="text-[#687e90]">Candle O {item.bar.open} · H {item.bar.high} · L {item.bar.low} · C {item.bar.close} · ATR {item.atr.toFixed(4)}</div>
                      <div className="text-[#687e90]">Engine {item.engineVersion} · target {item.configSnapshot.targetR}R · pivot {item.configSnapshot.pivotLength} · session {item.configSnapshot.sessionFilter} ({item.configSnapshot.sessionMode})</div>
                    </div>
                  </details>
                ))}
                {(!smc.data?.trace.evaluations || smc.data.trace.evaluations.length === 0) && <div className="text-[9px] text-[#687e90]">No SMC setup candidates recorded yet. Engine events are still retained as they occur.</div>}
              </div>
            </section>}
            {display.showAuditHistory && <section className="rounded-lg border border-[#1e303d] bg-[#0d1720] p-3">
              <div className="text-[10px] font-extrabold tracking-[0.08em] text-[#aebdca] mb-2">RECENT ENGINE EVENTS</div>
              <div className="space-y-1.5">
                {(analysis?.events ?? []).slice(-7).reverse().map((event, index) => (
                  <div key={event.type + "-" + String(event.time) + "-" + String(index)} className="flex items-center justify-between gap-2 text-[9px]">
                    <span className="text-[#c1d0dc]">{event.type.replaceAll("_", " ")}</span>
                    <span className="text-[#8193a3]">{event.direction ?? "—"} · {fmtPrice(event.price, decimals)}</span>
                    <span className="text-[#687e90] shrink-0">{fmtTime(event.time)}</span>
                  </div>
                ))}
                {(!analysis?.events || analysis.events.length === 0) && <div className="text-[9px] text-[#687e90]">No structure or liquidity events in the loaded window.</div>}
              </div>
            </section>}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[9px] text-[#687e90]">
          <span>SMC data: {smc.data?.dataQuality.coverage ?? "—"} · {smc.data?.dataQuality.bars ?? 0} closed bars · {smc.data?.dataQuality.provider ?? "—"} · {feedSource === "tradingview" ? "TV STREAM" : "AMI PROVIDER"}</span>
          <span>Closed-bar analysis {analysis?.asOf ? "as of " + fmtTime(analysis.asOf) : "pending"} · refreshed {generatedAt ? fmtTime(generatedAt) : "—"}</span>
        </div>
        <div className="rounded-md border border-[#263746] bg-[#0b141d] px-3 py-2 text-[9px] leading-relaxed text-[#8193a3]">
          <AlertTriangle className="w-3 h-3 inline mr-1 text-[#e7b86d]" />
          Research-only dashboard. Provider quotes can be delayed; all structure and setup confirmations use completed candles. No broker connection, live order routing, or automatic execution is enabled.
        </div>
      </div>
      <LiveSettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={workspaceSettings}
        onChange={setWorkspaceSettings}
        onSave={saveWorkspaceSettings}
        saving={settingsSaving}
        version={settingsVersion}
      />
    </section>
  );
}

function Metric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-[#1e303d] bg-[#0d1720] px-3 py-2 min-w-0">
      <div className="text-[8px] font-bold tracking-[0.08em] text-[#687e90] truncate">{label}</div>
      <div className={cn("text-[14px] font-extrabold tnum truncate mt-0.5", tone ?? "text-[#d5e0e9]")}>{value}</div>
      <div className="text-[8px] text-[#687e90] truncate mt-0.5">{detail}</div>
    </div>
  );
}
function StructureValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[8px] text-[#687e90]">{label}</div>
      <div className="text-[10px] font-bold text-[#c1d0dc] tnum truncate mt-0.5">{value}</div>
    </div>
  );
}
function PriceValue({ label, value, decimals, tone }: { label: string; value: number; decimals: number; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[8px] text-[#687e90]">{label}</div>
      <div className={cn("text-[11px] font-bold tnum mt-0.5", tone ?? "text-[#c1d0dc]")}>{fmtPrice(value, decimals)}</div>
    </div>
  );
}
function ZoneList({
  title,
  items,
  decimals,
}: {
  title: string;
  items: Array<{ id: string; direction: string; top: number; bottom: number; touched: boolean }>;
  decimals: number;
}) {
  return (
    <div className="rounded-md border border-[#1c2e3b] bg-[#0a141d] p-2 min-w-0">
      <div className="text-[8px] font-bold tracking-[0.06em] text-[#8193a3] mb-1">{title}</div>
      {items.length === 0 && <div className="text-[9px] text-[#596b79]">none active</div>}
      {items.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-2 py-1 border-t border-[#182734] first:border-0 text-[9px]">
          <span className={item.direction === "bullish" ? "text-[#4bc39a]" : "text-[#ef777d]"}>{item.direction === "bullish" ? "BULL" : "BEAR"}{item.touched ? " · TOUCHED" : ""}</span>
          <span className="text-[#c1d0dc] tnum">{fmtPrice(item.bottom, decimals)} – {fmtPrice(item.top, decimals)}</span>
        </div>
      ))}
    </div>
  );
}

function LiquidityList({
  title,
  items,
  decimals,
}: {
  title: string;
  items: Array<{ id: string; side: "buy-side" | "sell-side"; price: number; swept: boolean }>;
  decimals: number;
}) {
  return (
    <div className="rounded-md border border-[#1c2e3b] bg-[#0a141d] p-2 min-w-0">
      <div className="text-[8px] font-bold tracking-[0.06em] text-[#8193a3] mb-1">{title}</div>
      {items.length === 0 && <div className="text-[9px] text-[#596b79]">none confirmed</div>}
      {items.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-2 py-1 border-t border-[#182734] first:border-0 text-[9px]">
          <span className={item.side === "buy-side" ? "text-[#e7b86d]" : "text-[#73a8e8]"}>{item.side === "buy-side" ? "EQH / BUY" : "EQL / SELL"}</span>
          <span className="text-[#c1d0dc] tnum">{fmtPrice(item.price, decimals)}</span>
          <span className={item.swept ? "text-[#687e90]" : "text-[#4bc39a]"}>{item.swept ? "SWEPT" : "WAIT"}</span>
        </div>
      ))}
    </div>
  );
}
