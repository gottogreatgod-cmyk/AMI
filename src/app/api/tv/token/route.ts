import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession, serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * TradingView credentials are user-specific. The raw secret is returned only
 * on POST and is never stored; only its SHA-256 digest is persisted.
 */
export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;
  try {
    const connection = await db.tradingViewConnection.findUnique({
      where: { userId: guard.userId },
      select: { createdAt: true, lastUsedAt: true, revokedAt: true },
    });
    return NextResponse.json({
      configured: !!connection && !connection.revokedAt,
      createdAt: connection?.createdAt ?? null,
      lastUsedAt: connection?.lastUsedAt ?? null,
      revokedAt: connection?.revokedAt ?? null,
      tokenReturned: false,
    });
  } catch (e) {
    return serverError(e);
  }
}

export async function POST() {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;
  try {
    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await db.tradingViewConnection.upsert({
      where: { userId: guard.userId },
      create: { userId: guard.userId, tokenHash },
      update: { tokenHash, revokedAt: null, createdAt: new Date(), lastUsedAt: null },
    });
    return NextResponse.json({
      token,
      warning: "Copy this secret into the TradingView AMI script input now. It is not retrievable later; rotate it here if lost.",
    });
  } catch (e) {
    return serverError(e);
  }
}

export async function DELETE() {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;
  try {
    await db.tradingViewConnection.updateMany({
      where: { userId: guard.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return NextResponse.json({ revoked: true });
  } catch (e) {
    return serverError(e);
  }
}
