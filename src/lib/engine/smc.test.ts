import { describe, expect, test } from "bun:test";
import type { Bar } from "./types";
import { calculateSmc } from "./smc";

function candle(index: number, values: { o?: number; h?: number; l?: number; c?: number }): Bar {
  const o = values.o ?? 98;
  const h = values.h ?? 99;
  const l = values.l ?? 97;
  const c = values.c ?? 98.5;
  const t = index * 5 * 60_000;
  return { t, o, h, l, c, v: 1, ct: t + 5 * 60_000 - 1 };
}

function bullishSweepRetestSeries(): Bar[] {
  const bars = Array.from({ length: 26 }, (_, i) => candle(i, {}));

  // A confirmed external low at bar 10 and a confirmed swing high at bar 18.
  bars[10] = candle(10, { o: 97, h: 98, l: 95, c: 97.5 });
  bars[18] = candle(18, { o: 98, h: 100, l: 97, c: 98.5 });

  // Sweep sell-side liquidity, reclaim the low, then displace through the high.
  bars[20] = candle(20, { o: 98.5, h: 99, l: 94, c: 96 });
  bars[21] = candle(21, { o: 101.2, h: 106, l: 101, c: 105.5 });

  // Midpoint retest signal, next-open fill, then a 2R target.
  bars[22] = candle(22, { o: 102, h: 104, l: 99.5, c: 102.5 });
  bars[23] = candle(23, { o: 100.2, h: 105, l: 99.9, c: 103 });
  bars[24] = candle(24, { o: 104, h: 114, l: 103, c: 113.5 });
  return bars;
}

describe("AMI SMC lifecycle", () => {
  test("confirms pivots, detects a sweep/MSS/FVG, fills next open and records a target", () => {
    const result = calculateSmc("XAUUSD=X", "5m", bullishSweepRetestSeries(), {
      pivotLength: 2,
      minDisplacementAtr: 0.8,
      minFvgAtr: 0.05,
      stopBufferAtr: 0.1,
      targetR: 2,
      sessionFilter: "any",
    });

    const eventTypes = result.events.map((event) => event.type);
    expect(eventTypes).toContain("SWEEP");
    expect(eventTypes).toContain("BOS");
    expect(eventTypes).toContain("MSS");
    expect(eventTypes).toContain("FVG");
    expect(eventTypes).toContain("SETUP_CREATED");
    expect(eventTypes).toContain("SETUP_TRIGGERED");
    expect(eventTypes).toContain("TARGET_HIT");

    const setup = result.setups.find((row) => row.status === "TARGET_HIT");
    expect(setup).toBeDefined();
    expect(setup?.confluenceTrace.map((item) => item.key)).toContain("liquidity-sweep");
    expect(setup?.confluenceTrace.map((item) => item.key)).toContain("displacement");
    expect(setup?.confluenceTrace.find((item) => item.key === "order-block-overlap")?.mode).toBe("supporting");
    expect(result.evaluations.some((item) => item.status === "QUALIFIED")).toBe(true);
    expect(result.evaluations[0]?.bar.time).toBeGreaterThan(0);
    expect(result.evaluations[0]?.configSnapshot.pivotLength).toBe(2);
    expect(setup?.direction).toBe("bullish");
    expect(setup?.entryIndex).toBe(23);
    expect(setup?.actualEntry).toBe(100.2);
    expect(setup?.resultR).toBeGreaterThan(1.9);
    expect(result.metrics.wins).toBe(1);
    expect(result.metrics.losses).toBe(0);
    expect(result.metrics.winRate).toBe(100);
  });

  test("records an open setup as expired at its configured holding limit", () => {
    const bars = bullishSweepRetestSeries();
    bars[24] = candle(24, { o: 104, h: 105, l: 103, c: 104.5 });
    const result = calculateSmc("XAUUSD=X", "5m", bars, {
      pivotLength: 2,
      minDisplacementAtr: 0.8,
      minFvgAtr: 0.05,
      stopBufferAtr: 0.1,
      targetR: 2,
      maxHoldingBars: 1,
      sessionFilter: "any",
    });

    const setup = result.setups.find((row) => row.status === "EXPIRED" && row.entryIndex != null);
    expect(setup).toBeDefined();
    expect(setup?.entryIndex).toBe(23);
    expect(setup?.resultR).not.toBeNull();
    expect(result.metrics.triggered).toBe(1);
    expect(result.metrics.expired).toBe(1);
  });

  test("does not create a setup before a confirmed pivot exists", () => {
    const bars = Array.from({ length: 5 }, (_, i) => candle(i, {}));
    const result = calculateSmc("TEST", "5m", bars, { pivotLength: 3 });
    expect(result.setups).toHaveLength(0);
    expect(result.structure.lastSwingHigh).toBeNull();
  });

  test("returns empty analysis safely for an empty history window", () => {
    const result = calculateSmc("TEST", "5m", []);
    expect(result.asOf).toBeNull();
    expect(result.setups).toHaveLength(0);
    expect(result.metrics.setups).toBe(0);
  });
});


test("required optional confluence rejects candidate but preserves full evidence", () => {
  const result = calculateSmc("XAUUSD=X", "5m", bullishSweepRetestSeries(), {
    pivotLength: 2,
    orderBlockMode: "required",
    premiumDiscountMode: "observe",
    sessionMode: "observe",
    sessionFilter: "any",
    minDisplacementAtr: 0.8,
    minFvgAtr: 0.05,
  });
  const rejected = result.evaluations.find((item) => item.status === "REJECTED");
  expect(rejected).toBeDefined();
  expect(rejected?.confluenceTrace.some((item) => item.key === "order-block-overlap" && item.mode === "required")).toBe(true);
  expect(result.events.some((event) => event.type === "SETUP_REJECTED")).toBe(true);
});

test("session observe mode records out-of-session evidence without blocking the SMC core", () => {
  const bars = bullishSweepRetestSeries().map((bar, index) => {
    const time = index * 5 * 60_000 + 22 * 60 * 60 * 1000;
    return { ...bar, t: time, ct: time + 5 * 60_000 - 1 };
  });
  const result = calculateSmc("XAUUSD=X", "5m", bars, {
    pivotLength: 2,
    sessionFilter: "london",
    sessionMode: "observe",
    minDisplacementAtr: 0.8,
    minFvgAtr: 0.05,
  });
  expect(result.evaluations.some((item) => item.status === "QUALIFIED")).toBe(true);
  expect(result.evaluations[0]?.confluenceTrace.find((item) => item.key === "session")?.state).toBe("failed");
});

test("HH/HL/LH/LL swing labels are generated independently of chart visibility", () => {
  const bars = bullishSweepRetestSeries();
  bars[6] = candle(6, { o: 97, h: 101, l: 96, c: 99 });
  bars[10] = candle(10, { o: 97, h: 98, l: 95, c: 97.5 });
  bars[14] = candle(14, { o: 97, h: 102, l: 96, c: 99 });
  const result = calculateSmc("XAUUSD=X", "5m", bars, { pivotLength: 2 });
  expect(result.events.some((event) => event.type === "SWING_HH")).toBe(true);
});
