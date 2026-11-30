// ---------------------------------------------------------------------------
// AMI Smart Money Concepts engine.
// Causal closed-bar structure/liquidity/FVG/OB detection and setup lifecycle.
// Research only: this module does not route or place orders.
// ---------------------------------------------------------------------------
import type { Bar } from "./types";
import { atr as atrSeries } from "./indicators";

export type SmcDirection = "bullish" | "bearish";
export type SmcSetupStatus = "WAITING" | "TRIGGERED" | "OPEN" | "TARGET_HIT" | "STOP_HIT" | "INVALIDATED" | "EXPIRED";

export interface SmcConfig {
  pivotLength: number;
  maxBarsAfterSweep: number;
  minDisplacementAtr: number;
  minFvgAtr: number;
  orderBlockLookback: number;
  requireOrderBlockOverlap: boolean;
  requirePremiumDiscount: boolean;
  stopBufferAtr: number;
  targetR: number;
  maxHoldingBars: number;
  maxSetups: number;
  sessionFilter: "any" | "london" | "new-york" | "asia";
}

export const DEFAULT_SMC_CONFIG: SmcConfig = {
  pivotLength: 3, maxBarsAfterSweep: 20, minDisplacementAtr: 0.8, minFvgAtr: 0.05,
  orderBlockLookback: 12, requireOrderBlockOverlap: false, requirePremiumDiscount: false,
  stopBufferAtr: 0.1, targetR: 2, maxHoldingBars: 120, maxSetups: 12, sessionFilter: "any",
};

export interface SmcSwing { index: number; time: number; price: number; }
export interface SmcZone {
  id: string; direction: SmcDirection; top: number; bottom: number;
  formedIndex: number; formedAt: number; touched: boolean; mitigated: boolean; invalidated: boolean;
}
export interface SmcEvent {
  type: "SWEEP" | "BOS" | "CHOCH" | "MSS" | "FVG" | "ORDER_BLOCK" | "SETUP_CREATED" |
    "SETUP_TRIGGERED" | "TARGET_HIT" | "STOP_HIT" | "SETUP_EXPIRED" | "SETUP_INVALIDATED";
  direction: SmcDirection | null; index: number; time: number; price: number;
  setupId?: string; detail?: string;
}
export interface SmcSetup {
  id: string; direction: SmcDirection; status: SmcSetupStatus;
  createdIndex: number; createdAt: number; sweepIndex: number; sweepPrice: number;
  fvgTop: number; fvgBottom: number; entryPrice: number; stopPrice: number; targetPrice: number;
  orderBlockTop: number | null; orderBlockBottom: number | null;
  triggerIndex: number | null; entryIndex: number | null; entryAt: number | null; actualEntry: number | null;
  exitIndex: number | null; exitAt: number | null; exitPrice: number | null;
  resultR: number | null; exitReason: "TARGET" | "STOP" | "EXPIRED" | "INVALIDATED" | null;
}
export interface SmcMetrics {
  setups: number; triggered: number; wins: number; losses: number; active: number;
  expired: number; invalidated: number; winRate: number; profitFactor: number;
  expectancyR: number; averageWinR: number; averageLossR: number;
}
export interface SmcResult {
  symbol: string; timeframe: string; asOf: number | null;
  structure: {
    trend: -1 | 0 | 1; lastSwingHigh: SmcSwing | null; lastSwingLow: SmcSwing | null;
    equilibrium: number | null; premium: boolean; discount: boolean;
  };
  recentSweep: SmcEvent | null; activeFvgs: SmcZone[]; activeOrderBlocks: SmcZone[];
  setups: SmcSetup[]; events: SmcEvent[]; metrics: SmcMetrics;
  signals: Array<0 | 1 | -1>; stopPrices: Array<number | null>;
}
interface PendingSweep {
  direction: SmcDirection; index: number; extreme: number; pivotIndex: number;
}
function pivotHigh(bars: Bar[], index: number, width: number): boolean {
  const v = bars[index]?.h;
  if (v == null || index < width || index + width >= bars.length) return false;
  for (let j = index - width; j < index; j++) if (bars[j].h >= v) return false;
  for (let j = index + 1; j <= index + width; j++) if (bars[j].h > v) return false;
  return true;
}
function pivotLow(bars: Bar[], index: number, width: number): boolean {
  const v = bars[index]?.l;
  if (v == null || index < width || index + width >= bars.length) return false;
  for (let j = index - width; j < index; j++) if (bars[j].l <= v) return false;
  for (let j = index + 1; j <= index + width; j++) if (bars[j].l < v) return false;
  return true;
}
function overlaps(aTop: number, aBottom: number, bTop: number, bBottom: number): boolean {
  return Math.max(aBottom, bBottom) < Math.min(aTop, bTop);
}
function sessionAllowed(ts: number, filter: SmcConfig["sessionFilter"]): boolean {
  if (filter === "any") return true;
  const hour = new Date(ts).getUTCHours();
  if (filter === "asia") return hour >= 0 && hour < 8;
  if (filter === "london") return hour >= 7 && hour < 13;
  return hour >= 13 && hour < 21;
}
function findOrderBlock(bars: Bar[], index: number, direction: SmcDirection, lookback: number): { top: number; bottom: number } | null {
  for (let j = index - 1; j >= Math.max(0, index - lookback); j--) {
    const opposite = direction === "bullish" ? bars[j].c < bars[j].o : bars[j].c > bars[j].o;
    if (opposite) return { top: bars[j].h, bottom: bars[j].l };
  }
  return null;
}
function buildMetrics(setups: SmcSetup[]): SmcMetrics {
  const wins = setups.filter((s) => s.status === "TARGET_HIT");
  const losses = setups.filter((s) => s.status === "STOP_HIT");
  const completed = [...wins, ...losses];
  const winR = wins.reduce((sum, s) => sum + (s.resultR ?? 0), 0);
  const lossR = Math.abs(losses.reduce((sum, s) => sum + (s.resultR ?? 0), 0));
  const netR = completed.reduce((sum, s) => sum + (s.resultR ?? 0), 0);
  return {
    setups: setups.length,
    triggered: setups.filter((s) => ["TRIGGERED", "OPEN", "TARGET_HIT", "STOP_HIT"].includes(s.status)).length,
    wins: wins.length, losses: losses.length,
    active: setups.filter((s) => ["WAITING", "TRIGGERED", "OPEN"].includes(s.status)).length,
    expired: setups.filter((s) => s.status === "EXPIRED").length,
    invalidated: setups.filter((s) => s.status === "INVALIDATED").length,
    winRate: completed.length ? wins.length / completed.length * 100 : 0,
    profitFactor: lossR > 0 ? winR / lossR : winR > 0 ? 99 : 0,
    expectancyR: completed.length ? netR / completed.length : 0,
    averageWinR: wins.length ? winR / wins.length : 0,
    averageLossR: losses.length ? lossR / losses.length : 0,
  };
}

/** Signals are emitted on a closed retest bar; the existing AMI runner fills next bar open. */
export function calculateSmc(symbol: string, timeframe: string, bars: Bar[], overrides: Partial<SmcConfig> = {}): SmcResult {
  const cfg: SmcConfig = { ...DEFAULT_SMC_CONFIG, ...overrides };
  const n = bars.length;
  const signals: Array<0 | 1 | -1> = new Array(n).fill(0);
  const stopPrices: Array<number | null> = new Array(n).fill(null);
  const atr = atrSeries(bars, 14);
  const setups: SmcSetup[] = [];
  const fvgs: SmcZone[] = [];
  const orderBlocks: SmcZone[] = [];
  const events: SmcEvent[] = [];
  let high: SmcSwing | null = null;
  let low: SmcSwing | null = null;
  let trend: -1 | 0 | 1 = 0;
  let sweep: PendingSweep | null = null;
  let sweptHigh = -1, sweptLow = -1, brokenHigh = -1, brokenLow = -1, sequence = 0;

  for (let i = 0; i < n; i++) {
    const bar = bars[i], a = atr[i];
    const p = i - cfg.pivotLength;
    if (p >= cfg.pivotLength) {
      if (pivotHigh(bars, p, cfg.pivotLength)) high = { index: p, time: bars[p].t, price: bars[p].h };
      if (pivotLow(bars, p, cfg.pivotLength)) low = { index: p, time: bars[p].t, price: bars[p].l };
    }

    // FVG/OB state is updated only after the zone's formation bar.
    for (const z of fvgs) {
      if (z.invalidated || z.mitigated || i <= z.formedIndex) continue;
      if (bar.l <= z.top && bar.h >= z.bottom) z.touched = true;
      if (z.direction === "bullish" ? bar.l <= z.bottom : bar.h >= z.top) z.mitigated = true;
      if (z.direction === "bullish" ? bar.c < z.bottom : bar.c > z.top) z.invalidated = true;
    }
    for (const z of orderBlocks) {
      if (z.invalidated || z.mitigated || i <= z.formedIndex) continue;
      if (bar.l <= z.top && bar.h >= z.bottom) z.touched = true;
      if (z.direction === "bullish" ? bar.l <= z.bottom : bar.h >= z.top) z.mitigated = true;
      if (z.direction === "bullish" ? bar.c < z.bottom : bar.c > z.top) z.invalidated = true;
    }

    // Next-open fill for a setup triggered on the prior confirmed retest bar.
    for (const s of setups) {
      if (s.status !== "TRIGGERED" || s.triggerIndex == null || s.triggerIndex + 1 !== i) continue;
      const d = s.direction === "bullish" ? 1 : -1;
      if (d === 1 ? bar.o <= s.stopPrice : bar.o >= s.stopPrice) {
        s.status = "INVALIDATED"; s.exitReason = "INVALIDATED"; s.exitIndex = i; s.exitAt = bar.t; s.exitPrice = bar.o;
        events.push({ type: "SETUP_INVALIDATED", direction: s.direction, index: i, time: bar.t, price: bar.o, setupId: s.id, detail: "next-open gap crossed structural stop" });
      } else {
        s.status = "OPEN"; s.entryIndex = i; s.entryAt = bar.t; s.actualEntry = bar.o;
        const risk = Math.abs(bar.o - s.stopPrice);
        s.targetPrice = bar.o + d * risk * cfg.targetR;
      }
    }
    // Stop wins when an OHLC bar touches both stop and target.
    for (const s of setups) {
      if (s.status !== "OPEN" || s.entryIndex == null || i < s.entryIndex) continue;
      const d = s.direction === "bullish" ? 1 : -1;
      const stopHit = d === 1 ? bar.l <= s.stopPrice : bar.h >= s.stopPrice;
      const targetHit = d === 1 ? bar.h >= s.targetPrice : bar.l <= s.targetPrice;
      const base = s.actualEntry ?? s.entryPrice;
      const risk = Math.max(Math.abs(base - s.stopPrice), 1e-12);
      if (stopHit) {
        s.status = "STOP_HIT"; s.exitReason = "STOP";
        s.exitPrice = d === 1 && bar.o < s.stopPrice ? bar.o : d === -1 && bar.o > s.stopPrice ? bar.o : s.stopPrice;
        s.exitIndex = i; s.exitAt = bar.t; s.resultR = (s.exitPrice - base) * d / risk;
        events.push({ type: "STOP_HIT", direction: s.direction, index: i, time: bar.t, price: s.exitPrice, setupId: s.id });
      } else if (targetHit) {
        s.status = "TARGET_HIT"; s.exitReason = "TARGET";
        s.exitPrice = d === 1 && bar.o > s.targetPrice ? bar.o : d === -1 && bar.o < s.targetPrice ? bar.o : s.targetPrice;
        s.exitIndex = i; s.exitAt = bar.t; s.resultR = (s.exitPrice - base) * d / risk;
        events.push({ type: "TARGET_HIT", direction: s.direction, index: i, time: bar.t, price: s.exitPrice, setupId: s.id });
      } else if (i - s.entryIndex >= cfg.maxHoldingBars) {
        s.status = "EXPIRED"; s.exitReason = "EXPIRED"; s.exitPrice = bar.c;
        s.exitIndex = i; s.exitAt = bar.ct; s.resultR = (bar.c - base) * d / risk;
      }
    }

    // Sweep of confirmed swing liquidity followed by a close reclaim.
    if (low && low.index !== sweptLow && bar.l < low.price && bar.c > low.price) {
      sweep = { direction: "bullish", index: i, extreme: bar.l, pivotIndex: low.index };
      sweptLow = low.index;
      events.push({ type: "SWEEP", direction: "bullish", index: i, time: bar.t, price: bar.l, detail: "sell-side liquidity swept and reclaimed" });
    }
    if (high && high.index !== sweptHigh && bar.h > high.price && bar.c < high.price) {
      sweep = { direction: "bearish", index: i, extreme: bar.h, pivotIndex: high.index };
      sweptHigh = high.index;
      events.push({ type: "SWEEP", direction: "bearish", index: i, time: bar.t, price: bar.h, detail: "buy-side liquidity swept and reclaimed" });
    }
    if (sweep && i - sweep.index > cfg.maxBarsAfterSweep) sweep = null;

    let upBreak = false, downBreak = false;
    if (high && high.index !== brokenHigh && bar.c > high.price) {
      upBreak = true; brokenHigh = high.index;
      events.push({ type: trend === -1 ? "CHOCH" : "BOS", direction: "bullish", index: i, time: bar.t, price: high.price });
      trend = 1;
    }
    if (low && low.index !== brokenLow && bar.c < low.price) {
      downBreak = true; brokenLow = low.index;
      events.push({ type: trend === 1 ? "CHOCH" : "BOS", direction: "bearish", index: i, time: bar.t, price: low.price });
      trend = -1;
    }

    // MSS: sweep -> opposite swing break -> displacement -> 3-candle FVG.
    if (sweep && i > sweep.index && i >= 2 && !Number.isNaN(a) && sessionAllowed(bar.t, cfg.sessionFilter)) {
      const bull = sweep.direction === "bullish";
      const structureBreak = bull ? (upBreak || (!!high && bar.c > high.price)) : (downBreak || (!!low && bar.c < low.price));
      const body = Math.abs(bar.c - bar.o), range = Math.max(bar.h - bar.l, 1e-12);
      const displacement = body >= a * cfg.minDisplacementAtr && body / range >= 0.5 && (bull ? bar.c > bar.o : bar.c < bar.o);
      const top = bull ? bar.l : bars[i - 2].l;
      const bottom = bull ? bars[i - 2].h : bar.h;
      const gap = top - bottom;
      if (structureBreak && displacement && gap > 0 && gap >= a * cfg.minFvgAtr) {
        const direction: SmcDirection = bull ? "bullish" : "bearish";
        const ob = findOrderBlock(bars, i, direction, cfg.orderBlockLookback);
        const intersects = !!ob && overlaps(top, bottom, ob.top, ob.bottom);
        const zoneTop = cfg.requireOrderBlockOverlap && ob ? Math.min(top, ob.top) : top;
        const zoneBottom = cfg.requireOrderBlockOverlap && ob ? Math.max(bottom, ob.bottom) : bottom;
        const eq = high && low ? (high.price + low.price) / 2 : null;
        const midpoint = (zoneTop + zoneBottom) / 2;
        const correctHalf = eq == null || (bull ? midpoint <= eq : midpoint >= eq);
        if ((!cfg.requireOrderBlockOverlap || intersects) && (!cfg.requirePremiumDiscount || correctHalf)) {
          const stop = bull ? sweep.extreme - a * cfg.stopBufferAtr : sweep.extreme + a * cfg.stopBufferAtr;
          const entry = midpoint, risk = Math.abs(entry - stop);
          if (risk > 0 && Number.isFinite(risk)) {
            const id = "smc-" + String(bar.t) + "-" + String(sequence++);
            const setup: SmcSetup = {
              id, direction, status: "WAITING", createdIndex: i, createdAt: bar.t,
              sweepIndex: sweep.index, sweepPrice: sweep.extreme,
              fvgTop: zoneTop, fvgBottom: zoneBottom, entryPrice: entry, stopPrice: stop,
              targetPrice: entry + (bull ? 1 : -1) * risk * cfg.targetR,
              orderBlockTop: ob?.top ?? null, orderBlockBottom: ob?.bottom ?? null,
              triggerIndex: null, entryIndex: null, entryAt: null, actualEntry: null,
              exitIndex: null, exitAt: null, exitPrice: null, resultR: null, exitReason: null,
            };
            setups.push(setup);
            fvgs.push({ id: id + "-fvg", direction, top: zoneTop, bottom: zoneBottom, formedIndex: i, formedAt: bar.t, touched: false, mitigated: false, invalidated: false });
            events.push({ type: "MSS", direction, index: i, time: bar.t, price: bull ? high?.price ?? bar.c : low?.price ?? bar.c, setupId: id });
            events.push({ type: "FVG", direction, index: i, time: bar.t, price: entry, setupId: id, detail: "gap " + (gap / a).toFixed(2) + " ATR" });
            if (ob) {
              orderBlocks.push({ id: id + "-ob", direction, top: ob.top, bottom: ob.bottom, formedIndex: i, formedAt: bar.t, touched: false, mitigated: false, invalidated: false });
              events.push({ type: "ORDER_BLOCK", direction, index: i, time: bar.t, price: (ob.top + ob.bottom) / 2, setupId: id });
            }
            events.push({ type: "SETUP_CREATED", direction, index: i, time: bar.t, price: entry, setupId: id });
            if (setups.length > cfg.maxSetups) setups.shift();
          }
        }
        sweep = null;
      }
    }

    // Invalidate on sweep-extreme failure, expire stale zones, trigger only on midpoint retest.
    for (const s of setups) {
      if (s.status !== "WAITING" || i <= s.createdIndex) continue;
      const bull = s.direction === "bullish";
      if (bull ? bar.l <= s.stopPrice : bar.h >= s.stopPrice) {
        s.status = "INVALIDATED"; s.exitReason = "INVALIDATED"; s.exitIndex = i; s.exitAt = bar.t; s.exitPrice = s.stopPrice;
        events.push({ type: "SETUP_INVALIDATED", direction: s.direction, index: i, time: bar.t, price: s.stopPrice, setupId: s.id, detail: "sweep extreme breached before retest" });
      } else if (i - s.createdIndex > cfg.maxBarsAfterSweep) {
        s.status = "EXPIRED"; s.exitReason = "EXPIRED"; s.exitIndex = i; s.exitAt = bar.t; s.exitPrice = bar.c;
        events.push({ type: "SETUP_EXPIRED", direction: s.direction, index: i, time: bar.t, price: bar.c, setupId: s.id });
      } else if (bar.l <= s.entryPrice && bar.h >= s.entryPrice && signals[i] === 0) {
        s.status = "TRIGGERED"; s.triggerIndex = i; signals[i] = bull ? 1 : -1; stopPrices[i] = s.stopPrice;
        events.push({ type: "SETUP_TRIGGERED", direction: s.direction, index: i, time: bar.ct, price: s.entryPrice, setupId: s.id });
      }
    }
  }

  const last = bars[n - 1];
  const equilibrium = high && low ? (high.price + low.price) / 2 : null;
  const close = last?.c ?? null;
  return {
    symbol, timeframe, asOf: last?.ct ?? null,
    structure: { trend, lastSwingHigh: high, lastSwingLow: low, equilibrium,
      premium: equilibrium != null && close != null ? close > equilibrium : false,
      discount: equilibrium != null && close != null ? close < equilibrium : false },
    recentSweep: [...events].reverse().find((e) => e.type === "SWEEP") ?? null,
    activeFvgs: fvgs.filter((z) => !z.mitigated && !z.invalidated).slice(-20),
    activeOrderBlocks: orderBlocks.filter((z) => !z.invalidated && !z.mitigated).slice(-20),
    setups: setups.slice(-cfg.maxSetups), events: events.slice(-300), metrics: buildMetrics(setups),
    signals, stopPrices,
  };
}
