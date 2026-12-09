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
import { INSTRUMENT_MAP } from '../shared/instruments.ts';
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

  const spec = INSTRUMENT_MAP[symbol];
  const decimals = spec?.decimals ?? 2;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    const chart = createChart(el, {
      width: el.clientWidth,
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
      candles.map((c) => ({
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
        s20.setData(quant.emaSeries.ema20.map((p) => ({ time: p.time as Time, value: p.value })));
      }
      if (quant.emaSeries.ema50.length) {
        const s50 = chart.addSeries(LineSeries, {
          color: '#60A5FA',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          title: 'EMA50',
        });
        s50.setData(quant.emaSeries.ema50.map((p) => ({ time: p.time as Time, value: p.value })));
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
        s200.setData(quant.emaSeries.ema200.map((p) => ({ time: p.time as Time, value: p.value })));
      }
    }

    if (showBb && quant && quant.bollinger.series.length) {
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
      upper.setData(quant.bollinger.series.map((p) => ({ time: p.time as Time, value: p.upper })));
      lower.setData(quant.bollinger.series.map((p) => ({ time: p.time as Time, value: p.lower })));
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

      // Mark recent confirmed swing highs/lows
      const markers = quant.swings
        .slice(-8)
        .map((sw) => ({
          time: sw.time as Time,
          position: sw.type === 'HIGH' ? ('aboveBar' as const) : ('belowBar' as const),
          color: sw.type === 'HIGH' ? '#EF4444' : '#10B981',
          shape: sw.type === 'HIGH' ? ('arrowDown' as const) : ('arrowUp' as const),
          text: sw.type === 'HIGH' ? 'SH' : 'SL',
        }))
        .sort((a, b) => (a.time as number) - (b.time as number));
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
    if (candles.length > 95) {
      chart.timeScale().setVisibleLogicalRange({
        from: candles.length - 95,
        to: candles.length + 5,
      });
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({ width: Math.max(260, Math.floor(entry.contentRect.width)) });
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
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
            <>
              <span className="text-[#D4A843]">EMA20</span>
              <span className="text-[#60A5FA]">EMA50</span>
              <span className="text-[#94A3B8]">EMA200</span>
            </>
          )}
        </div>
      </div>
      <div ref={containerRef} className="w-full" style={{ height }} />
    </div>
  );
}
