import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getBars } from "@/lib/data/providers";
import { getInstrument } from "@/lib/data/instruments";
import { requireSession, badRequest, serverError } from "@/lib/api";
import { TIMEFRAMES, type Timeframe } from "@/lib/engine/types";
import { calculateSmc, DEFAULT_SMC_CONFIG, SMC_ENGINE_VERSION } from "@/lib/engine/smc";
import { DEFAULT_WORKSPACE_SETTINGS, parseWorkspaceSettings, toSmcOverrides } from "@/lib/settings/confluence";
import { persistSmcTrace } from "@/lib/engine/smc-trace";
import { getTradingViewBars } from "@/lib/data/tradingview";

export const dynamic = "force-dynamic";

/** Read-only SMC analysis from the same closed-bar AMI data plane. */
export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;
  try {
    const sp = req.nextUrl.searchParams;
    const symbol = sp.get("symbol") ?? "XAUUSD=X";
    const tf = (sp.get("tf") ?? "5m") as Timeframe;
    const days = Math.min(400, Math.max(1, Number(sp.get("days") ?? 30) || 30));
    if (!getInstrument(symbol)) return badRequest("unknown symbol " + symbol);
    if (!TIMEFRAMES.includes(tf)) return badRequest("unsupported timeframe " + tf);

    const pivotLength = Math.min(20, Math.max(2, Number(sp.get("pivotLength") ?? DEFAULT_SMC_CONFIG.pivotLength) || DEFAULT_SMC_CONFIG.pivotLength));
    const source = sp.get("source") ?? "provider";
    if (source !== "provider" && source !== "tradingview") return badRequest("unknown SMC data source");
    const settingsRow = await db.userWorkspaceSettings.findUnique({ where: { userId: guard.userId } });
    const settings = settingsRow ? parseWorkspaceSettings(settingsRow.config) : DEFAULT_WORKSPACE_SETTINGS;
    const settingsVersion = settingsRow?.version ?? 0;
    const snapshot = source === "tradingview"
      ? await getTradingViewBars(guard.userId, symbol, tf, { days, limit: 10_000 })
      : await getBars(symbol, tf, { days, maxBars: 30_000 });
    const { bars, quality } = snapshot;
    const analysis = calculateSmc(symbol, tf, bars, { pivotLength, ...toSmcOverrides(settings) });

    let trace: {
      events: unknown[];
      evaluations: unknown[];
      totalEvents: number;
      totalEvaluations: number;
    } = { events: [], evaluations: [], totalEvents: 0, totalEvaluations: 0 };
    if (analysis.asOf != null) {
      const persisted = await persistSmcTrace({
        userId: guard.userId,
        symbol,
        timeframe: tf,
        settingsVersion,
        settings,
        engineVersion: SMC_ENGINE_VERSION,
        events: analysis.events,
        evaluations: analysis.evaluations,
        setups: analysis.setups,
      });
      trace = {
        events: persisted.events.slice(-150),
        evaluations: persisted.evaluations.slice(-40).reverse(),
        totalEvents: persisted.events.length,
        totalEvaluations: persisted.evaluations.length,
      };
    }

    const { signals: _signals, stopPrices: _stopPrices, ...view } = analysis;
    return NextResponse.json({
      analysis: view,
      source,
      trace,
      settingsVersion,
      dataQuality: quality,
      generatedAt: Date.now(),
      researchOnly: true,
      notes: [
        "Pivots are confirmed only after the configured right-side bars close.",
        "The SMC core sequence remains mandatory; optional confluences are required, supporting or observe-only according to the saved user profile.",
        "Hidden overlays continue to be calculated and persisted in the user-scoped trace ledger.",
        "The trace includes candidate candle OHLCV, ATR, evidence values, settings snapshot and engine version.",
        "The SMC setup metrics are a gross, per-setup OHLC simulation; use AMI strategy runs for portfolio-level net-of-costs results.",
        "Session filters in the TypeScript scanner use explicit UTC windows; the Pine companion uses timezone-aware TradingView sessions.",
        source === "tradingview" ? "This analysis uses only confirmed OHLCV bars received from the TradingView webhook stream; historical candles are not backfilled by the Pine alert adapter." : "This analysis uses the configured AMI market-data provider.",
      ],
    });
  } catch (e) {
    return serverError(e);
  }
}
