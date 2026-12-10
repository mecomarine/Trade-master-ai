import { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  LineSeries,
  LineStyle,
  type IChartApi,
  type Time,
} from 'lightweight-charts';
import { resolveInstrumentSpec } from '../shared/instruments.ts';
import type { Candle, QuantSnapshot, StructuredSignal } from '../shared/types.ts';

interface Props {
  symbol: string;
  candles: Candle[];
  quant: QuantSnapshot | null;
  activeSignal: StructuredSignal | null;
  height?: number;
}

export function CandlestickChart({
  symbol,
  candles,
  quant,
  activeSignal,
  height = 420,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [showEma, setShowEma] = useState(true);
  const [showBb, setShowBb] = useState(false);
  const [showSr, setShowSr] = useState(true);
  const [showSmc, setShowSmc] = useState(true);
  const [showLevels, setShowLevels] = useState(true);

  const spec = resolveInstrumentSpec(symbol);
  const decimals = spec?.decimals ?? 2;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    let cancelled = false;
    let chart: IChartApi | null = null;
    let observer: ResizeObserver | null = null;

    const dedupeSorted = <T extends { time: number }>(rows: T[]): T[] => {
      const byTime = new Map<number, T>();
      for (const row of rows) {
        if (Number.isFinite(row.time)) {
          byTime.set(row.time, row);
        }
      }
      return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    };

    try {
      el.replaceChildren();
      const sortedCandles = dedupeSorted(candles);
      if (sortedCandles.length === 0 || cancelled) return;

      chart = createChart(el, {
        width: Math.max(260, el.clientWidth || 600),
        height,
        layout: {
          background: { type: ColorType.Solid, color: '#0D1118' },
          textColor: '#8B98AB',
          fontFamily: '"JetBrains Mono", monospace',
          fontSize: 11,
        },
        grid: {
          vertLines: { color: '#171E2A' },
          horzLines: { color: '#171E2A' },
        },
        crosshair: {
          vertLine: { color: '#39465B', width: 1, style: LineStyle.Dashed },
          horzLine: { color: '#39465B', width: 1, style: LineStyle.Dashed },
        },
        rightPriceScale: {
          borderColor: '#1E2736',
          scaleMargins: { top: 0.08, bottom: 0.08 },
        },
        timeScale: {
          borderColor: '#1E2736',
          timeVisible: true,
          secondsVisible: false,
        },
      });
      chartRef.current = chart;

      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#10B981',
        downColor: '#EF4444',
        borderUpColor: '#10B981',
        borderDownColor: '#EF4444',
        wickUpColor: '#10B981',
        wickDownColor: '#EF4444',
        priceFormat: {
          type: 'price',
          precision: decimals,
          minMove: spec?.tickSize ?? 0.01,
        },
      });

      candleSeries.setData(
        sortedCandles.map((c) => ({
          time: c.time as Time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );

      if (showEma && quant) {
        if (quant.emaSeries.ema20.length) {
          const s20 = chart.addSeries(LineSeries, {
            color: '#D4A843',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            title: 'EMA20',
          });
          s20.setData(dedupeSorted(quant.emaSeries.ema20).map((p) => ({ time: p.time as Time, value: p.value })));
        }
        if (quant.emaSeries.ema50.length) {
          const s50 = chart.addSeries(LineSeries, {
            color: '#60A5FA',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            title: 'EMA50',
          });
          s50.setData(dedupeSorted(quant.emaSeries.ema50).map((p) => ({ time: p.time as Time, value: p.value })));
        }
        if (quant.emaSeries.ema200.length) {
          const s200 = chart.addSeries(LineSeries, {
            color: '#94A3B8',
            lineWidth: 2,
            lineStyle: LineStyle.Dotted,
            priceLineVisible: false,
            lastValueVisible: false,
            title: 'EMA200',
          });
          s200.setData(dedupeSorted(quant.emaSeries.ema200).map((p) => ({ time: p.time as Time, value: p.value })));
        }
      }

      if (showBb && quant && quant.bollinger.series.length) {
        const bbPoints = dedupeSorted(quant.bollinger.series);
        const upper = chart.addSeries(LineSeries, {
          color: 'rgba(148, 163, 184, 0.45)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        const lower = chart.addSeries(LineSeries, {
          color: 'rgba(148, 163, 184, 0.45)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        upper.setData(bbPoints.map((p) => ({ time: p.time as Time, value: p.upper })));
        lower.setData(bbPoints.map((p) => ({ time: p.time as Time, value: p.lower })));
      }

      if (showSr && quant) {
        for (const z of quant.supportResistance.slice(0, 6)) {
          candleSeries.createPriceLine({
            price: z.level,
            color: z.type === 'SUPPORT' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: false,
            title: `${z.type === 'SUPPORT' ? 'S' : 'R'} (${z.touches})`,
          });
        }
      }

      if (showSmc && quant) {
        for (const ob of quant.smc.orderBlocks.slice(-2)) {
          candleSeries.createPriceLine({
            price: (ob.zoneLow + ob.zoneHigh) / 2,
            color: ob.type === 'BULLISH' ? 'rgba(52, 211, 153, 0.55)' : 'rgba(248, 113, 113, 0.55)',
            lineWidth: 1,
            lineStyle: LineStyle.LargeDashed,
            axisLabelVisible: false,
            title: `${ob.type === 'BULLISH' ? 'Bull' : 'Bear'} OB`,
          });
        }
        for (const fvg of quant.smc.fairValueGaps.slice(-2)) {
          candleSeries.createPriceLine({
            price: fvg.midpoint,
            color: 'rgba(212, 168, 67, 0.5)',
            lineWidth: 1,
            lineStyle: LineStyle.SparseDotted,
            axisLabelVisible: false,
            title: `${fvg.type === 'BULLISH' ? 'Bull' : 'Bear'} FVG`,
          });
        }

        const markers = dedupeSorted(
          quant.swings.slice(-8).map((sw) => ({
            time: sw.time,
            position: sw.type === 'HIGH' ? ('aboveBar' as const) : ('belowBar' as const),
            color: sw.type === 'HIGH' ? '#EF4444' : '#10B981',
            shape: sw.type === 'HIGH' ? ('arrowDown' as const) : ('arrowUp' as const),
            text: sw.type === 'HIGH' ? 'SH' : 'SL',
          }))
        ).map((m) => ({ ...m, time: m.time as Time }));
        if (markers.length) {
          createSeriesMarkers(candleSeries, markers);
        }
      }

      if (showLevels && activeSignal && activeSignal.direction !== 'WAIT') {
        if (activeSignal.entryPrice !== null) {
          candleSeries.createPriceLine({
            price: activeSignal.entryPrice,
            color: '#D4A843',
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: 'ENTRY',
          });
        }
        if (activeSignal.stopLoss !== null) {
          candleSeries.createPriceLine({
            price: activeSignal.stopLoss,
            color: '#EF4444',
            lineWidth: 2,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'SL',
          });
        }
        if (activeSignal.takeProfit1 !== null) {
          candleSeries.createPriceLine({
            price: activeSignal.takeProfit1,
            color: '#10B981',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'TP1',
          });
        }
        if (activeSignal.takeProfit2 !== null) {
          candleSeries.createPriceLine({
            price: activeSignal.takeProfit2,
            color: '#059669',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'TP2',
          });
        }
      }

      chart.timeScale().fitContent();
      if (sortedCandles.length > 95) {
        chart.timeScale().setVisibleLogicalRange({
          from: sortedCandles.length - 95,
          to: sortedCandles.length + 5,
        });
      }

      observer = new ResizeObserver((entries) => {
        if (cancelled || !chart) return;
        for (const entry of entries) {
          const w = Math.floor(entry.contentRect.width);
          if (w > 0) {
            chart.applyOptions({ width: Math.max(260, w) });
          }
        }
      });
      observer.observe(el);
    } catch (err) {
      console.error('[CandlestickChart] render error:', err);
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      try {
        chart?.remove();
      } catch {
        // Ignore teardown errors if node already detached
      } finally {
        chartRef.current = null;
        el.replaceChildren();
      }
    };
  }, [candles, quant, activeSignal, showEma, showBb, showSr, showSmc, showLevels, decimals, spec?.tickSize, height]);

  const toggleBtn = (active: boolean, label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 rounded cursor-pointer ${
        active
          ? 'bg-[#1D2533] text-[#F1F5F9] border border-[#344156]'
          : 'text-[#7A889B] hover:text-[#CBD5E1] border border-transparent'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#1E2736] bg-[#11161F]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {toggleBtn(showEma, 'EMA 20/50/200', () => setShowEma((v) => !v))}
          {toggleBtn(showBb, 'Bollinger 20', () => setShowBb((v) => !v))}
          {toggleBtn(showSr, 'S/R Zones', () => setShowSr((v) => !v))}
          {toggleBtn(showSmc, 'SMC OB/FVG', () => setShowSmc((v) => !v))}
          {toggleBtn(showLevels, 'Signal Levels', () => setShowLevels((v) => !v))}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[#8B98AB] num whitespace-nowrap shrink-0">
          {showEma && (
            <div key="ema-legend" className="flex items-center gap-3">
              <span className="text-[#D4A843]">EMA20</span>
              <span className="text-[#60A5FA]">EMA50</span>
              <span className="text-[#94A3B8]">EMA200</span>
            </div>
          )}
        </div>
      </div>
      <div ref={containerRef} className="w-full" style={{ height }} />
    </div>
  );
}
