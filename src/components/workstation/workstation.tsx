"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Topbar, type FeedHealth } from "./topbar";
import { Watchlist, type MarketRow } from "./watchlist";
import { DeskPanel, type ChartSlot } from "./desk-panel";
import { RightSidebar } from "./right-sidebar";
import { BottomDock } from "./bottom-dock";
import { LabPanel } from "./lab-panel";
import { AnalystPanel } from "./analyst-panel";
import { BridgePanel } from "./bridge-panel";
import { LivePanel } from "./live-panel";
import { usePolling } from "./hooks";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { CandlestickChart, FlaskConical, Radio, List, Webhook, Radar } from "lucide-react";
import { INSTRUMENTS } from "@/lib/data/instruments";

export type WorkstationTab = "live" | "desk" | "lab" | "analyst" | "bridge";

interface MarketsResponse {
  markets: MarketRow[];
  fetchedAt: number;
}

const DEFAULT_SLOTS: ChartSlot[] = [
  { id: "chart-1", symbol: "BTCUSDT", tf: "4h" },
  { id: "chart-2", symbol: "NQ=F", tf: "1d" },
  { id: "chart-3", symbol: "PAXGUSDT", tf: "1d" },
  { id: "chart-4", symbol: "EURUSD=X", tf: "1h" },
];

const LS_KEY = "ami-workstation-v1";

interface Persisted {
  tab?: WorkstationTab;
  focusSymbol?: string;
  slots?: ChartSlot[];
}

export function Workstation({ sessionEmail }: { sessionEmail: string | null }) {
  const [tab, setTab] = useState<WorkstationTab>("live");
  const [focusSymbol, setFocusSymbol] = useState("BTCUSDT");
  const [slots, setSlots] = useState<ChartSlot[]>(DEFAULT_SLOTS);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [mobileWatchlist, setMobileWatchlist] = useState(false);
  const [refreshBust, setRefreshBust] = useState(0);

  useEffect(() => {
    // Restore persisted layout after the mount commit (avoids SSR hydration
    // mismatch); deferred to a macrotask so effect body stays render-pure.
    const t = setTimeout(() => {
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) {
          const p = JSON.parse(raw) as Persisted;
          if (p.tab) setTab(p.tab);
          if (p.focusSymbol) setFocusSymbol(p.focusSymbol);
          if (p.slots?.length) setSlots(p.slots.map((slot, index) => ({ ...slot, id: slot.id ?? `chart-${index + 1}` })));
        }
      } catch {
        /* fresh start */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ tab, focusSymbol, slots }));
    } catch {
      /* storage unavailable */
    }
  }, [tab, focusSymbol, slots]);

  const markets = usePolling<MarketsResponse>("/api/markets", 30_000);
  const health = usePolling<FeedHealth>("/api/health", 30_000);

  const marketRows = useMemo(() => markets.data?.markets ?? [], [markets.data]);
  const symbolOptions = useMemo(
    () => (marketRows.length ? marketRows : INSTRUMENTS).map((m) => ({ symbol: m.symbol, name: m.name, decimals: m.decimals })),
    [marketRows]
  );
  const focused = marketRows.find((m) => m.symbol === focusSymbol);

  const onFocus = useCallback((symbol: string) => {
    setFocusSymbol(symbol);
    setMobileWatchlist(false);
  }, []);

  const openRun = useCallback((runId: string) => {
    setSelectedRunId(runId);
    setTab("lab");
  }, []);

  const refreshAll = useCallback(() => {
    setRefreshBust((n) => n + 1);
  }, []);

  const tabs: Array<{ id: WorkstationTab; label: string; icon: React.ReactNode }> = [
    { id: "live", label: "LIVE", icon: <Radar className="w-3.5 h-3.5" /> },
    { id: "desk", label: "DESK", icon: <CandlestickChart className="w-3.5 h-3.5" /> },
    { id: "lab", label: "LAB", icon: <FlaskConical className="w-3.5 h-3.5" /> },
    { id: "analyst", label: "ANALYST", icon: <Radio className="w-3.5 h-3.5" /> },
    { id: "bridge", label: "BRIDGE", icon: <Webhook className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="h-dvh min-h-dvh flex flex-col overflow-hidden gap-2 p-2 sm:p-2.5 max-w-[2400px] mx-auto bg-[#080d13]">
      <Topbar
        sessionEmail={sessionEmail}
        health={health.data}
        healthLoading={health.loading}
        onRefresh={refreshAll}
        online={!markets.error}
      />

      {/* toolbar */}
      <div className="panel h-[42px] flex items-center justify-between px-2 gap-2 shrink-0">
        <div className="flex items-center gap-1 min-w-0">
          <Sheet open={mobileWatchlist} onOpenChange={setMobileWatchlist}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px] text-[#8193a3] md:hidden">
                <List className="w-3.5 h-3.5" />
                <span className="ml-1">Markets</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[260px] bg-[#0d1520] border-[#1f303d] p-0">
              <SheetTitle className="sr-only">Market watch</SheetTitle>
              <div className="h-full pt-8">
                <Watchlist
                  markets={marketRows}
                  focusSymbol={focusSymbol}
                  onFocus={onFocus}
                  loading={markets.loading}
                />
              </div>
            </SheetContent>
          </Sheet>
          {tabs.map((t) => (
            <Button
              key={t.id}
              size="sm"
              variant="ghost"
              onClick={() => setTab(t.id)}
              className={cn(
                "h-7 px-3 text-[11px] tracking-wide gap-1.5",
                tab === t.id ? "bg-[#203244] text-[#e5f0fb] border border-[#34506a]" : "text-[#a8b7c4]"
              )}
              aria-pressed={tab === t.id}
            >
              {t.icon}
              {t.label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="chip hidden sm:inline-block">
            FOCUS · {focusSymbol} {focused?.price != null ? focused.price.toFixed(Math.min(focused.decimals, 2)) : ""}
          </span>
          <span className="chip hidden md:inline-block">
            {marketRows.length} MARKETS · 8 TIMEFRAMES
          </span>
          <span className="chip lg:hidden">{tab.toUpperCase()}</span>
        </div>
      </div>

      {/* main region */}
      <div className="flex-1 min-h-0 grid gap-2 grid-cols-1 lg:grid-cols-[218px_minmax(0,1fr)] xl:grid-cols-[218px_minmax(0,1fr)_300px]">
        <div className="hidden lg:flex min-h-0">
          <Watchlist
            markets={marketRows}
            focusSymbol={focusSymbol}
            onFocus={onFocus}
            loading={markets.loading}
          />
        </div>
        <div className="min-h-0 min-w-0 flex flex-col overflow-hidden">
          {tab === "live" && <LivePanel focusSymbol={focusSymbol} symbols={symbolOptions} onFocus={onFocus} />}
          {tab === "desk" && (
            <DeskPanel slots={slots} onSlotsChange={setSlots} symbols={symbolOptions} focusSymbol={focusSymbol} onFocus={onFocus} />
          )}
          {tab === "lab" && <LabPanel selectedRunId={selectedRunId} onSelectRun={setSelectedRunId} />}
          {tab === "analyst" && <AnalystPanel focusSymbol={focusSymbol} />}
          {tab === "bridge" && <BridgePanel focusSymbol={focusSymbol} />}
        </div>
        <div className="hidden xl:flex min-h-0">
          <RightSidebar
            focusSymbol={focusSymbol}
            focusName={focused?.name ?? ""}
            focusPrice={focused?.price ?? null}
            focusChangePct={focused?.changePct ?? null}
            focusSession={focused?.session ?? "—"}
            focusFresh={focused?.fresh ?? false}
          />
        </div>
      </div>

      <BottomDock focusSymbol={focusSymbol} onOpenRun={openRun} />

      {/* sticky footer */}
      <footer className="mt-auto shrink-0 h-[26px] flex items-center justify-between px-3 rounded-lg border border-[#1f303d] bg-[#0b131c] text-[9px] tracking-[0.08em] text-[#728798]">
        <span>
          AMI UNIFIED QUANT WORKSTATION · SIMULATION RESEARCH ONLY · NO LIVE ORDERS · NO BROKER CONNECTION
        </span>
        <span className="hidden sm:inline">
          DATA: BINANCE SPOT · YAHOO (CME/COMEX CONTINUOUS, FX) · FOREXFACTORY CALENDAR
        </span>
      </footer>
      <span className="hidden" data-refresh-bust={refreshBust} />
    </div>
  );
}
