import { NextResponse, type NextRequest } from "next/server";
import { requireSession, badRequest, serverError } from "@/lib/api";
import { TIMEFRAMES, type Timeframe } from "@/lib/engine/types";
import { getInstrument } from "@/lib/data/instruments";
import { getTradingViewBars } from "@/lib/data/tradingview";

export const dynamic = "force-dynamic";

/** User-scoped read API for confirmed TradingView OHLCV bars. */
export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;
  try {
    const sp = req.nextUrl.searchParams;
    const symbol = sp.get("symbol") ?? "";
    const tf = (sp.get("tf") ?? "5m") as Timeframe;
    const limit = Math.min(2_000, Math.max(1, Number(sp.get("limit") ?? 500) || 500));
    const days = Math.min(400, Math.max(1, Number(sp.get("days") ?? 30) || 30));
    if (!getInstrument(symbol)) return badRequest("unknown AMI symbol " + symbol);
    if (!TIMEFRAMES.includes(tf)) return badRequest("unsupported timeframe " + tf);
    const result = await getTradingViewBars(guard.userId, symbol, tf, { limit, days });
    return NextResponse.json({
      symbol,
      tf,
      bars: result.bars,
      quality: result.quality,
      latestReceivedAt: result.latestReceivedAt,
      tvTicker: result.tvTicker,
      generatedAt: Date.now(),
    });
  } catch (error) {
    return serverError(error);
  }
}
