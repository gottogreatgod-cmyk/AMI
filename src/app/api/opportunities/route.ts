import { NextResponse, type NextRequest } from "next/server";
import { getBars } from "@/lib/data/providers";
import { getInstrument } from "@/lib/data/instruments";
import { requireSession, badRequest, serverError } from "@/lib/api";
import { TIMEFRAMES, type Timeframe } from "@/lib/engine/types";
import { calculateSmc, type SmcSetup, type SmcSetupStatus } from "@/lib/engine/smc";
import { cacheGet, cacheSet } from "@/lib/data/cache";
import { db } from "@/lib/db";
import { SMC_ENGINE_VERSION } from "@/lib/engine/smc";
import { DEFAULT_WORKSPACE_SETTINGS, parseWorkspaceSettings, toSmcOverrides } from "@/lib/settings/confluence";
import { persistSmcTrace } from "@/lib/engine/smc-trace";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEFAULT_SYMBOLS = [
  "XAUUSD=X",
  "GC=F",
  "NQ=F",
  "BTCUSDT",
  "ETHUSDT",
  "PAXGUSDT",
  "EURUSD=X",
] as const;
const MAX_SYMBOLS = 8;

function scanDays(tf: Timeframe): number {
  switch (tf) {
    case "5m": return 2;
    case "15m":
    case "45m": return 7;
    case "1h":
    case "3h": return 30;
    case "4h": return 90;
    case "1d":
    case "1w": return 365;
  }
}

function activeSetupView(setup: SmcSetup, lastClose: number) {
  return {
    id: setup.id,
    direction: setup.direction,
    status: setup.status,
    createdAt: setup.createdAt,
    entryPrice: setup.entryPrice,
    zoneTop: setup.fvgTop,
    zoneBottom: setup.fvgBottom,
    stopPrice: setup.stopPrice,
    targetPrice: setup.targetPrice,
    actualEntry: setup.actualEntry,
    resultR: setup.resultR,
    distanceToEntryPct: lastClose > 0
      ? (Math.abs(lastClose - setup.entryPrice) / lastClose) * 100
      : null,
  };
}

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;

  try {
    const sp = req.nextUrl.searchParams;
    const tf = (sp.get("tf") ?? "5m") as Timeframe;
    if (!TIMEFRAMES.includes(tf)) return badRequest("unsupported timeframe " + tf);

    const requested = sp.has("symbols")
      ? (sp.get("symbols") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
      : [...DEFAULT_SYMBOLS];
    const symbols = [...new Set(requested)];
    if (symbols.length === 0) return badRequest("at least one symbol is required");
    if (symbols.length > MAX_SYMBOLS) return badRequest("maximum " + MAX_SYMBOLS + " symbols per radar request");

    for (const symbol of symbols) {
      if (!getInstrument(symbol)) return badRequest("unknown symbol " + symbol);
      if (getInstrument(symbol)?.assetClass === "index") {
        return badRequest(symbol + " is context-only and is not part of the entry radar");
      }
    }

    const days = scanDays(tf);
    const settingsRow = await db.userWorkspaceSettings.findUnique({ where: { userId: guard.userId } });
    const settings = settingsRow ? parseWorkspaceSettings(settingsRow.config) : DEFAULT_WORKSPACE_SETTINGS;
    const settingsVersion = settingsRow?.version ?? 0;
    const cacheKey = "opportunity-radar|" + guard.userId + "|" + settingsVersion + "|" + tf + "|" + symbols.join(",") + "|" + days;
    const cached = cacheGet<unknown>(cacheKey);
    if (cached) return NextResponse.json(cached);

    let traceWriteFailures = 0;
    const items: Array<{
      symbol: string;
      name: string;
      assetClass: string;
      provider: string;
      tf: Timeframe;
      lastClose: number | null;
      asOf: number | null;
      trend: -1 | 0 | 1;
      internalTrend: -1 | 0 | 1;
      recentSweep: { direction: string | null; price: number; time: number } | null;
      activeSetups: ReturnType<typeof activeSetupView>[];
      activeFvgs: number;
      activeOrderBlocks: number;
      dataQuality: { coverage: string; bars: number; coveredDays: number; note?: string };
      error: string | null;
    }> = [];

    // Keep a bounded concurrency so one radar refresh cannot flood public
    // exchange endpoints or monopolize the workstation process.
    for (let offset = 0; offset < symbols.length; offset += 3) {
      const batch = symbols.slice(offset, offset + 3);
      const results = await Promise.all(batch.map(async (symbol) => {
        const instrument = getInstrument(symbol)!;
        try {
          const { bars, quality } = await getBars(symbol, tf, { days, maxBars: 5_000 });
          if (bars.length === 0) {
            return {
              symbol, name: instrument.name, assetClass: instrument.assetClass,
              provider: instrument.provider, tf, lastClose: null, asOf: null,
              trend: 0 as const, internalTrend: 0 as const, recentSweep: null,
              activeSetups: [], activeFvgs: 0, activeOrderBlocks: 0,
              dataQuality: { coverage: quality.coverage, bars: 0, coveredDays: 0, note: quality.note },
              error: "No closed bars returned by provider",
              trace: null,
            };
          }
          const analysis = calculateSmc(symbol, tf, bars, toSmcOverrides(settings));
          const trace = {
            userId: guard.userId,
            symbol,
            timeframe: tf,
            settingsVersion,
            settings,
            engineVersion: SMC_ENGINE_VERSION,
            events: analysis.events,
            evaluations: analysis.evaluations,
            setups: analysis.setups,
          };
          const last = bars[bars.length - 1];
          const activeSetups = analysis.setups
            .filter((setup) => ["WAITING", "TRIGGERED", "OPEN"].includes(setup.status))
            .map((setup) => activeSetupView(setup, last.c))
            .sort((a, b) => {
              const order: Record<SmcSetupStatus, number> = {
                WAITING: 0, TRIGGERED: 1, OPEN: 2, TARGET_HIT: 3, STOP_HIT: 4, INVALIDATED: 5, EXPIRED: 6,
              };
              return order[a.status] - order[b.status] || a.createdAt - b.createdAt;
            });
          return {
            symbol,
            name: instrument.name,
            assetClass: instrument.assetClass,
            provider: instrument.provider,
            tf,
            lastClose: last.c,
            asOf: last.ct,
            trend: analysis.structure.trend,
            internalTrend: analysis.structure.internalTrend,
            recentSweep: analysis.recentSweep
              ? { direction: analysis.recentSweep.direction, price: analysis.recentSweep.price, time: analysis.recentSweep.time }
              : null,
            activeSetups,
            activeFvgs: analysis.activeFvgs.length,
            activeOrderBlocks: analysis.activeOrderBlocks.length,
            dataQuality: {
              coverage: quality.coverage,
              bars: bars.length,
              coveredDays: quality.coveredDays,
              note: quality.note,
            },
            error: null,
            trace,
          };
        } catch {
          return {
            symbol, name: instrument.name, assetClass: instrument.assetClass,
            provider: instrument.provider, tf, lastClose: null, asOf: null,
            trend: 0 as const, internalTrend: 0 as const, recentSweep: null,
            activeSetups: [], activeFvgs: 0, activeOrderBlocks: 0,
            dataQuality: { coverage: "UNAVAILABLE", bars: 0, coveredDays: 0 },
            error: "Market data unavailable for this symbol/timeframe",
            trace: null,
          };
        }
      }));
      for (const result of results) {
        const { trace, ...item } = result;
        if (trace) {
          try {
            await persistSmcTrace(trace);
          } catch {
            traceWriteFailures += 1;
          }
        }
        items.push(item);
      }
    }

    const payload = {
      timeframe: tf,
      scanDays: days,
      items,
      activeSetups: items.reduce((sum, item) => sum + item.activeSetups.length, 0),
      scanned: items.filter((item) => item.error == null).length,
      failed: items.filter((item) => item.error != null).length,
      traceWriteFailures,
      generatedAt: Date.now(),
      researchOnly: true,
      notes: [
        "The radar lists active closed-bar SMC plans only; it does not predict a future entry when no setup exists.",
        "Distance is measured from the latest closed-bar close, not an executable live quote.",
        "The 30-second route cache and underlying market-data cache mean this is periodic research scanning, not tick-by-tick execution.",
        "Continuous futures, spot-gold research symbols and spot proxies are not interchangeable with broker contracts.",
        traceWriteFailures > 0 ? "Trace ledger write failed for " + String(traceWriteFailures) + " scanned symbol(s); market data is shown but those trace records could not be saved." : "All successfully scanned symbols were written to the user-scoped trace ledger.",
      ],
    };
    cacheSet(cacheKey, payload, 30_000);
    return NextResponse.json(payload);
  } catch (error) {
    return serverError(error);
  }
}
