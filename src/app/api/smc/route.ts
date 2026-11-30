import { NextResponse, type NextRequest } from "next/server";
import { getBars } from "@/lib/data/providers";
import { getInstrument } from "@/lib/data/instruments";
import { requireSession, badRequest, serverError } from "@/lib/api";
import { TIMEFRAMES, type Timeframe } from "@/lib/engine/types";
import { calculateSmc, DEFAULT_SMC_CONFIG } from "@/lib/engine/smc";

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
    const { bars, quality } = await getBars(symbol, tf, { days, maxBars: 30_000 });
    const analysis = calculateSmc(symbol, tf, bars, { pivotLength });
    // Historical signal vectors are used internally by the strategy backtester;
    // the live analysis API returns chart zones and lifecycle data only.
    const { signals: _signals, stopPrices: _stopPrices, ...view } = analysis;
    return NextResponse.json({
      analysis: view,
      dataQuality: quality,
      generatedAt: Date.now(),
      researchOnly: true,
      notes: [
        "Pivots are confirmed only after the configured right-side bars close.",
        "The SMC setup metrics are a gross, per-setup OHLC simulation; use AMI strategy runs for portfolio-level net-of-costs results.",
        "Session filters in the TypeScript scanner use explicit UTC windows; the Pine companion uses timezone-aware TradingView sessions.",
      ],
    });
  } catch (e) {
    return serverError(e);
  }
}
