"use client";

import { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  createSeriesMarkers,
  ColorType,
  CrosshairMode,
  type IChartApi,
  type ISeriesApi,
  type CandlestickData,
  type HistogramData,
  type UTCTimestamp,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import type { Bar } from "@/lib/engine/types";

export interface ChartPriceLevel {
  id: string;
  price: number;
  title: string;
  color: string;
  lineStyle?: 0 | 1 | 2 | 3 | 4;
  lineWidth?: 1 | 2 | 3 | 4;
}

export interface ChartMarker {
  time: number; // ms epoch
  position: "aboveBar" | "belowBar";
  color: string;
  shape: "arrowUp" | "arrowDown" | "circle";
  text: string;
}

const THEME = {
  background: { type: ColorType.Solid, color: "transparent" },
  textColor: "#8193a3",
  grid: {
    vertLines: { color: "#152230" },
    horzLines: { color: "#152230" },
  },
  borderVisible: false,
  crosshair: {
    mode: CrosshairMode.Normal,
    vertLine: { color: "#3a5268", labelBackgroundColor: "#1b3347" },
    horzLine: { color: "#3a5268", labelBackgroundColor: "#1b3347" },
  },
  rightPriceScale: { borderColor: "#1f303d" },
  timeScale: { borderColor: "#1f303d", timeVisible: true, secondsVisible: false },
};

export function MiniChart({
  bars,
  markers,
  levels,
  height,
  decimals = 2,
  chartId,
  loading = false,
  error,
  onRetry,
}: {
  bars: Bar[];
  markers?: ChartMarker[];
  levels?: ChartPriceLevel[];
  height?: number | string;
  decimals?: number;
  chartId?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = useRef<ReturnType<typeof createSeriesMarkers<Time>> | null>(null);
  const priceLinesRef = useRef<Array<ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]>>>([]);
  const [ready, setReady] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height: nextHeight } = entry.contentRect;
      if (width > 1 && nextHeight > 1) setContainerSize({ width, height: nextHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // create once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (containerSize.width < 2 || containerSize.height < 2) return;
    const chart = createChart(el, {
      ...THEME,
      width: el.clientWidth,
      height: el.clientHeight,
    });
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: "#4bc39a",
      downColor: "#ef777d",
      borderUpColor: "#4bc39a",
      borderDownColor: "#ef777d",
      wickUpColor: "#4bc39a",
      wickDownColor: "#ef777d",
      priceFormat: { type: "price", precision: decimals, minMove: Math.pow(10, -decimals) },
    });
    const volume = chart.addSeries(HistogramSeries, {
      color: "#4bc39a55",
      priceScaleId: "vol",
      priceFormat: { type: "volume" },
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    markersRef.current = createSeriesMarkers(candle, []);
    chartRef.current = chart;
    candleRef.current = candle;
    volumeRef.current = volume;

    const ro = new ResizeObserver((entries) => {
      const { width, height: h } = entries[0].target.getBoundingClientRect();
      if (width > 1 && h > 1) chart.applyOptions({ width: Math.floor(width), height: Math.floor(h) });
    });
    ro.observe(el);
    // notify the data effect after the chart exists (deferred — keeps the
    // effect body free of synchronous setState)
    queueMicrotask(() => setReady(true));
    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      volumeRef.current = null;
      markersRef.current = null;
    };
  }, [containerSize.width, containerSize.height]);

  useEffect(() => {
    const candle = candleRef.current;
    const volume = volumeRef.current;
    if (!candle || !volume || bars.length === 0) return;
    const candleData: CandlestickData[] = bars.map((b) => ({
      time: (b.t / 1000) as UTCTimestamp,
      open: b.o,
      high: b.h,
      low: b.l,
      close: b.c,
    }));
    const volumeData: HistogramData[] = bars.map((b) => ({
      time: (b.t / 1000) as UTCTimestamp,
      value: b.v,
      color: b.c >= b.o ? "#4bc39a55" : "#ef777d55",
    }));
    candle.setData(candleData);
    volume.setData(volumeData);
    if (!chartRef.current?.timeScale().getVisibleLogicalRange()) chartRef.current?.timeScale().fitContent();

    if (markers && markers.length > 0 && markersRef.current) {
      const sorted = [...markers].sort((a, b) => a.time - b.time);
      const seriesMarkers: SeriesMarker<Time>[] = sorted.map((m) => ({
        time: (m.time / 1000) as UTCTimestamp,
        position: m.position,
        color: m.color,
        shape: m.shape,
        text: m.text,
      }));
      markersRef.current.setMarkers(seriesMarkers);
    } else if (markersRef.current) {
      markersRef.current.setMarkers([]);
    }
  }, [bars, markers, ready]);

  // Price levels are visual guides only. They are recreated when the selected
  // setup changes and are removed with the chart instance on unmount.
  useEffect(() => {
    const candle = candleRef.current;
    if (!candle || !ready) return;
    for (const line of priceLinesRef.current) candle.removePriceLine(line);
    priceLinesRef.current = (levels ?? [])
      .filter((level) => Number.isFinite(level.price))
      .map((level) =>
        candle.createPriceLine({
          price: level.price,
          color: level.color,
          lineWidth: level.lineWidth ?? 1,
          lineStyle: level.lineStyle ?? 2,
          axisLabelVisible: true,
          title: level.title,
        })
      );
  }, [levels, ready]);

  return (
    <div className="relative w-full h-full min-h-[160px]" data-chart={chartId ?? "mini"}>
      <div ref={containerRef} className="absolute inset-0" />
      {loading && bars.length === 0 && !error && (
        <div className="absolute inset-0 grid place-items-center text-[10px] text-[#687e90]">
          loading closed bars…
        </div>
      )}
      {!loading && !error && bars.length === 0 && <div className="absolute inset-0 grid place-items-center text-[10px] text-[#e7b86d]">No closed bars available for this range.</div>}
      {error && <div className="absolute inset-0 grid place-items-center p-3 text-center text-[10px] text-[#ef777d]">{error}<button className="ml-2 underline" onClick={onRetry}>Retry</button></div>}
    </div>
  );
}
