import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireSession, badRequest, serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

const EVENTS = new Set([
  "SIGNAL", "ENTRY", "EXIT", "EXIT_SIGNAL", "BIAS",
  "SWEEP", "EQUAL_HIGHS", "EQUAL_LOWS", "BOS", "CHOCH", "MSS", "FVG", "ORDER_BLOCK",
  "SETUP_CREATED", "SETUP_TRIGGERED", "TARGET_HIT", "STOP_HIT",
  "SETUP_EXPIRED", "SETUP_INVALIDATED",
  "FVG_TOUCHED", "FVG_MITIGATED", "FVG_INVALIDATED", "OB_TOUCHED", "OB_MITIGATED", "OB_INVALIDATED",
]);
const finite = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const boundedString = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

function direction(v: unknown): number {
  const n = finite(v) ?? 0;
  return n > 0 ? 1 : n < 0 ? -1 : 0;
}

/**
 * TradingView webhook ingress. The secret maps to exactly one AMI user.
 * Event writes are idempotent per (userId,eventKey), persisted, and never
 * invoke a broker or order-routing path.
 */
export async function POST(req: NextRequest) {
  try {
    const raw = await req.text();
    if (raw.length > 16_384) return badRequest("payload too large");
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return badRequest("JSON object required");
      body = parsed as Record<string, unknown>;
    } catch {
      return badRequest("body must be valid JSON");
    }

    const token = boundedString(body.token, 128);
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    }
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const connection = await db.tradingViewConnection.findFirst({
      where: { tokenHash, revokedAt: null },
      select: { id: true, userId: true },
    });
    if (!connection) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

    const event = boundedString(body.event, 32).toUpperCase();
    if (!EVENTS.has(event)) return badRequest("unsupported event");
    const symbol = boundedString(body.symbol, 40);
    const tf = boundedString(body.tf, 10);
    const price = finite(body.price);
    if (!symbol || !tf || price == null || price <= 0) {
      return badRequest("symbol, timeframe and positive numeric price are required");
    }

    const barTime = finite(body.barTime);
    const setupId = boundedString(body.setupId, 100) || null;
    const providedKey = boundedString(body.eventKey, 160);
    const eventKey = providedKey || [
      symbol, tf, barTime ?? "no-time", event, setupId ?? String(direction(body.dir)),
    ].join(":");
    const details = body.details && typeof body.details === "object"
      ? JSON.stringify(body.details).slice(0, 10_000)
      : null;

    try {
      const saved = await db.tradingViewEvent.create({
        data: {
          userId: connection.userId,
          eventKey,
          event,
          symbol,
          tf,
          preset: boundedString(body.preset, 80) || null,
          dir: direction(body.dir),
          price,
          stop: finite(body.stop),
          htfBias: finite(body.htfBias) == null ? null : direction(body.htfBias),
          atr: finite(body.atr),
          barTime,
          setupId,
          details,
        },
        select: { id: true, receivedAt: true },
      });
      await db.tradingViewConnection.update({
        where: { id: connection.id },
        data: { lastUsedAt: new Date() },
      });
      return NextResponse.json({ ok: true, id: saved.id, receivedAt: saved.receivedAt });
    } catch (e) {
      // TradingView may retry delivery. A duplicate eventKey is acknowledged,
      // rather than causing repeated rows or repeated downstream processing.
      if (typeof e === "object" && e !== null && "code" in e && e.code === "P2002") {
        return NextResponse.json({ ok: true, duplicate: true });
      }
      throw e;
    }
  } catch (e) {
    return serverError(e);
  }
}

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;
  try {
    const sp = req.nextUrl.searchParams;
    const symbol = sp.get("symbol")?.slice(0, 40);
    const event = sp.get("event")?.slice(0, 32).toUpperCase();
    const limit = Math.min(200, Math.max(1, Number(sp.get("limit") ?? 50) || 50));
    const where = {
      userId: guard.userId,
      ...(symbol ? { symbol } : {}),
      ...(event && EVENTS.has(event) ? { event } : {}),
    };
    const [events, total] = await Promise.all([
      db.tradingViewEvent.findMany({ where, orderBy: { receivedAt: "desc" }, take: limit }),
      db.tradingViewEvent.count({ where }),
    ]);
    return NextResponse.json({
      events: events.map((row) => ({
        ...row,
        details: row.details ? JSON.parse(row.details) : null,
      })),
      total,
      generatedAt: Date.now(),
    });
  } catch (e) {
    return serverError(e);
  }
}
