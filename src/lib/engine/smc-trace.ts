import { db } from "@/lib/db";
import type { WorkspaceSettings } from "@/lib/settings/confluence";
import type { SmcEvaluation, SmcEvent, SmcSetup } from "@/lib/engine/smc";

interface StoredSmcEvent extends SmcEvent {
  eventKey: string;
  configVersion: number;
  engineVersion: string;
  recordedAt: number;
}
interface StoredSmcEvaluation extends SmcEvaluation {
  evaluationKey: string;
  configVersion: number;
  engineVersion: string;
  settingsSnapshot: WorkspaceSettings;
  lifecycleStatus: string;
  actualEntry: number | null;
  resultR: number | null;
  recordedAt: number;
  lastUpdatedAt: number;
}

function readArray<T>(raw: string | null | undefined): T[] {
  try {
    const value = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(value) ? value as T[] : [];
  } catch {
    return [];
  }
}

function eventKey(event: SmcEvent, engineVersion: string): string {
  return [engineVersion, event.type, String(event.time), String(event.index), event.setupId ?? ""].join("|");
}

export async function persistSmcTrace(args: {
  userId: string;
  symbol: string;
  timeframe: string;
  settingsVersion: number;
  settings: WorkspaceSettings;
  engineVersion: string;
  events: SmcEvent[];
  evaluations: SmcEvaluation[];
  setups: SmcSetup[];
}) {
  const where = {
    userId_symbol_timeframe: {
      userId: args.userId,
      symbol: args.symbol,
      timeframe: args.timeframe,
    },
  };

  return db.$transaction(async (tx) => {
    const existing = await tx.smcTraceLedger.findUnique({ where });
    const eventRows = readArray<StoredSmcEvent>(existing?.events);
    const eventMap = new Map(eventRows.map((event) => [event.eventKey, event]));
    for (const event of args.events) {
      const key = eventKey(event, args.engineVersion);
      if (!eventMap.has(key)) {
        eventMap.set(key, {
          ...event,
          eventKey: key,
          configVersion: args.settingsVersion,
          engineVersion: args.engineVersion,
          recordedAt: Date.now(),
        });
      }
    }

    const evaluationRows = readArray<StoredSmcEvaluation>(existing?.evaluations);
    const evaluationMap = new Map(evaluationRows.map((evaluation) => [evaluation.evaluationKey, evaluation]));
    for (const evaluation of args.evaluations) {
      const key = evaluation.id + "@" + String(args.settingsVersion) + "@" + args.engineVersion + "@" + JSON.stringify(evaluation.configSnapshot);
      const currentSetup = args.setups.find((setup) => setup.id === evaluation.id);
      const previous = evaluationMap.get(key);
      if (previous) {
        if (currentSetup) {
          previous.lifecycleStatus = currentSetup.status;
          previous.actualEntry = currentSetup.actualEntry;
          previous.resultR = currentSetup.resultR;
          previous.lastUpdatedAt = Date.now();
        }
      } else {
        evaluationMap.set(key, {
          ...evaluation,
          evaluationKey: key,
          configVersion: args.settingsVersion,
          engineVersion: args.engineVersion,
          settingsSnapshot: args.settings,
          lifecycleStatus: currentSetup?.status ?? evaluation.status,
          actualEntry: currentSetup?.actualEntry ?? null,
          resultR: currentSetup?.resultR ?? null,
          recordedAt: Date.now(),
          lastUpdatedAt: Date.now(),
        });
      }
    }

    const nextEvents = Array.from(eventMap.values()).sort((a, b) => a.time - b.time);
    const nextEvaluations = Array.from(evaluationMap.values()).sort(
      (a, b) => a.createdAt - b.createdAt || a.configVersion - b.configVersion
    );
    await tx.smcTraceLedger.upsert({
      where,
      create: {
        userId: args.userId,
        symbol: args.symbol,
        timeframe: args.timeframe,
        engineVersion: args.engineVersion,
        events: JSON.stringify(nextEvents),
        evaluations: JSON.stringify(nextEvaluations),
      },
      update: {
        engineVersion: args.engineVersion,
        events: JSON.stringify(nextEvents),
        evaluations: JSON.stringify(nextEvaluations),
      },
    });
    return { events: nextEvents, evaluations: nextEvaluations };
  });
}
