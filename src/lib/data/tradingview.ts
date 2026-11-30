import { db } from "@/lib/db";
import { getInstrument } from "@/lib/data/instruments";
import type { Bar, DataQuality, Timeframe } from "@/lib/engine/types";
import { TF_MS } from "@/lib/engine/types";

interface StoredBarDetails {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  tvTicker?: string;
}

export interface TradingViewBarsSnapshot {
  bars: Bar[];
  quality: DataQuality;
  latestReceivedAt: string | null;
  tvTicker: string | null;
}

function readFinite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseStoredBar(raw: string | null): StoredBarDetails | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const row = parsed as Record<string, unknown>;
  const openTime = readFinite(row.openTime);
  const closeTime = readFinite(row.closeTime);
  const open = readFinite(row.open);
  const high = readFinite(row.high);
  const low = readFinite(row.low);
  const close = readFinite(row.close);
  const volume = readFinite(row.volume);
  if (
    openTime == null || closeTime == null || open == null || high == null ||
    low == null || close == null || volume == null || openTime <= 0 ||
    closeTime < openTime || low <= 0 || volume < 0 ||
    high < Math.max(open, close, low) || low > Math.min(open, close, high)
  ) return null;
  return {
    openTime, closeTime, open, high, low, close, volume,
    tvTicker: typeof row.tvTicker === "string" ? row.tvTicker.slice(0, 100) : undefined,
  };
}

export async function getTradingViewBars(
  userId: string,
  symbol: string,
  timeframe: Timeframe,
  options: { limit?: number; days?: number } = {},
): Promise<TradingViewBarsSnapshot> {
  const instrument = getInstrument(symbol);
  if (!instrument) throw new Error("Unknown AMI instrument: " + symbol);
  const limit = Math.min(10_000, Math.max(1, Math.floor(options.limit ?? 2_000)));
  const days = Math.min(400, Math.max(1, Math.floor(options.days ?? 30)));
  const fromTime = Date.now() - days * 86_400_000;

  const rows = await db.tradingViewEvent.findMany({
    where: {
      userId,
      event: "BAR_CLOSE",
      symbol,
      tf: timeframe,
      barTime: { gte: fromTime },
    },
    orderBy: [{ barTime: "desc" }, { receivedAt: "desc" }],
    take: limit,
    select: { details: true, receivedAt: true },
  });

  const unique = new Map<number, { bar: Bar; receivedAt: Date; tvTicker: string | null }>();
  for (const row of rows) {
    const details = parseStoredBar(row.details);
    if (!details || unique.has(details.openTime)) continue;
    unique.set(details.openTime, {
      bar: {
        t: details.openTime,
        ct: details.closeTime,
        o: details.open,
        h: details.high,
        l: details.low,
        c: details.close,
        v: details.volume,
      },
      receivedAt: row.receivedAt,
      tvTicker: details.tvTicker ?? null,
    });
  }

  const records = Array.from(unique.values()).sort((a, b) => a.bar.t - b.bar.t);
  const bars = records.map((record) => record.bar);
  const first = bars[0] ?? null;
  const last = bars[bars.length - 1] ?? null;
  const tvTicker = records[records.length - 1]?.tvTicker ?? null;
  const interval = TF_MS[timeframe];
  const gapsDetected = bars.slice(1).reduce((count, bar, index) => {
    return count + (bar.t - bars[index].ct > interval * 1.5 ? 1 : 0);
  }, 0);
  const coveredDays = first && last
    ? Math.max(0, (last.ct - first.t) / 86_400_000)
    : 0;
  const coverage: DataQuality["coverage"] =
    bars.length >= 500 ? "FULL" : bars.length >= 50 ? "PARTIAL" : "INSUFFICIENT";
  const quality: DataQuality = {
    provider: "tradingview-webhook",
    providerSymbol: tvTicker ?? "TradingView chart",
    bars: bars.length,
    fromTs: first?.t ?? 0,
    toTs: last?.ct ?? 0,
    requestedDays: days,
    coveredDays,
    coverage,
    session: instrument.session,
    resampledFrom: null,
    gapsDetected,
    fetchedAt: Date.now(),
    note: bars.length === 0
      ? "No confirmed TradingView BAR_CLOSE events received for this symbol/timeframe yet. The adapter streams new bars only; it does not backfill historical candles."
      : bars.length < 50
        ? "TradingView stream is connected but still warming up. More confirmed bars are needed for meaningful structure analysis."
        : "Confirmed OHLCV bars received from TradingView webhooks. This stream begins when the alert is activated and contains no historical backfill.",
  };

  return {
    bars,
    quality,
    latestReceivedAt: records[records.length - 1]?.receivedAt.toISOString() ?? null,
    tvTicker,
  };
}
