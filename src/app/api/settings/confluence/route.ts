import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireSession, badRequest, serverError } from "@/lib/api";
import { DEFAULT_WORKSPACE_SETTINGS, parseWorkspaceSettings } from "@/lib/settings/confluence";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;
  try {
    const row = await db.userWorkspaceSettings.findUnique({ where: { userId: guard.userId } });
    return NextResponse.json({
      settings: row ? parseWorkspaceSettings(row.config) : DEFAULT_WORKSPACE_SETTINGS,
      version: row?.version ?? 0,
      updatedAt: row?.updatedAt ?? null,
    });
  } catch (error) {
    return serverError(error);
  }
}

export async function PUT(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.res;
  try {
    const raw = await req.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return badRequest("settings object required");
    if (JSON.stringify(raw).length > 12000) return badRequest("settings payload is too large");
    const settings = parseWorkspaceSettings(raw);
    const saved = await db.userWorkspaceSettings.upsert({
      where: { userId: guard.userId },
      create: { userId: guard.userId, config: JSON.stringify(settings), version: 1 },
      update: { config: JSON.stringify(settings), version: { increment: 1 } },
    });
    return NextResponse.json({ settings, version: saved.version, updatedAt: saved.updatedAt });
  } catch (error) {
    return serverError(error);
  }
}
