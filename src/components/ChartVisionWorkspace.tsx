import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardPaste, Eye, EyeOff, Loader2, RotateCcw, Upload } from 'lucide-react';
import { formatPrice, TIMEFRAMES } from '../shared/instruments.ts';
import {
  engineDirectionToResearchLabel,
  type EngineId,
  type StructuredSignal,
  type Timeframe,
  type VisionOverlayBox,
  type VisionPipelineResult,
} from '../shared/types.ts';
import { useAuth } from '../lib/authContext.tsx';
import { InstrumentPicker } from './InstrumentPicker.tsx';
import { directionTone, SignalCard } from './SignalCard.tsx';

interface Props {
  initialTarget?: EngineId | 'all_six';
  onSendToRiskDesk: (sig: StructuredSignal) => void;
}

const ENGINE_OPTIONS: Array<{ id: EngineId; label: string }> = [
  { id: 'chart_views', label: 'ChartViews (8-Module Vision)' },
  { id: 'trade_eyes', label: 'Trade Eyes (CV & SMC Overlays)' },
  { id: 'gold_hunterz', label: 'GoldHunterZ (Metals SMC)' },
  { id: 'signals_trading', label: 'SignalsTrading (12-Factor)' },
  { id: 'minute_fx', label: 'Minute FX (Early Entry)' },
  { id: 'trenaly', label: 'Trenaly (Patterns & Regime)' },
];

function boxStroke(type: VisionOverlayBox['type']): string {
  if (type === 'CHART_BOUNDS') return '#64748B';
  if (type.includes('BULL') || type === 'LIQUIDITY_SSL' || type === 'SWING_LOW' || type === 'TAKE_PROFIT') return '#10B981';
  if (type.includes('BEAR') || type === 'LIQUIDITY_BSL' || type === 'SWING_HIGH' || type === 'STOP_LOSS') return '#EF4444';
  return '#D4A843';
}

export function ChartVisionWorkspace({ initialTarget = 'all_six', onSendToRiskDesk }: Props) {
  const { authFetch } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [targetMode, setTargetMode] = useState<'all_six' | 'single'>(
    initialTarget === 'all_six' ? 'all_six' : 'single'
  );
  const [targetEngine, setTargetEngine] = useState<EngineId>(
    initialTarget === 'all_six' ? 'chart_views' : initialTarget
  );
  const [overrideSymbol, setOverrideSymbol] = useState('');
  const [overrideTimeframe, setOverrideTimeframe] = useState<Timeframe | ''>('');
  const [notes, setNotes] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionPipelineResult | null>(null);
  const [showOverlays, setShowOverlays] = useState(true);
  const [selectedSideEngine, setSelectedSideEngine] = useState<StructuredSignal | null>(null);
  const [history, setHistory] = useState<Array<{
    id: number;
    detectedSymbol: string | null;
    detectedTimeframe: string | null;
    targetMode: string;
    targetEngine: string;
    livePriceAtAnalysis: number | null;
    screenshotPriceDeltaPct: number | null;
    createdAt: string;
  }>>([]);

  useEffect(() => {
    if (initialTarget === 'all_six') setTargetMode('all_six');
    else {
      setTargetMode('single');
      setTargetEngine(initialTarget);
    }
  }, [initialTarget]);

  const loadHistory = async () => {
    try {
      const r = await fetch('/api/vision/history');
      if (r.ok) {
        const d = await r.json();
        setHistory(d.analyses ?? []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFilePick = useCallback((picked: File | null) => {
    if (!picked) return;
    const mime = picked.type.toLowerCase();
    const ext = picked.name.toLowerCase().split('.').pop() ?? '';
    const allowedMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    const allowedExts = ['png', 'jpg', 'jpeg', 'webp'];
    if (!allowedMimes.includes(mime) && !allowedExts.includes(ext)) {
      setError('Unsupported image format. Please upload or paste a PNG, JPG, JPEG, or WebP screenshot.');
      return;
    }
    if (picked.size === 0) {
      setError('Uploaded screenshot is empty (0 bytes). Please select a valid image file.');
      return;
    }
    if (picked.size > 8 * 1024 * 1024) {
      setError('Screenshot exceeds 8 MB maximum upload size.');
      return;
    }
    setError(null);
    setFile(picked);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(picked);
    });
    setResult(null);
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            const ext = item.type.includes('webp') ? 'webp' : item.type.includes('jpeg') || item.type.includes('jpg') ? 'jpg' : 'png';
            const pastedFile = new File([blob], `pasted-chart-${Date.now()}.${ext}`, {
              type: item.type === 'image/jpg' ? 'image/jpeg' : item.type,
            });
            handleFilePick(pastedFile);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFilePick]);

  const handlePasteButton = async () => {
    setError(null);
    if (!navigator.clipboard?.read) {
      setError('Direct clipboard button access is unavailable in this browser context. Press Ctrl+V / Cmd+V anywhere on this page to paste your copied chart screenshot.');
      return;
    }
    try {
      const clipItems = await navigator.clipboard.read();
      for (const item of clipItems) {
        const imgType = item.types.find((t) => ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(t.toLowerCase()));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.includes('webp') ? 'webp' : imgType.includes('jpeg') || imgType.includes('jpg') ? 'jpg' : 'png';
          const pastedFile = new File([blob], `clipboard-chart-${Date.now()}.${ext}`, {
            type: imgType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : imgType,
          });
          handleFilePick(pastedFile);
          return;
        }
      }
      setError('No PNG, JPEG, or WebP image found on your clipboard. Copy a chart screenshot first, or press Ctrl+V / Cmd+V.');
    } catch {
      setError('Clipboard read permission blocked by browser. Press Ctrl+V / Cmd+V directly on this page to paste a screenshot.');
    }
  };

  const handleAnalyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!file) {
      setError('Upload or paste a TradingView, MetaTrader, or brokerage chart screenshot first.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('chart', file);
      fd.append('targetMode', targetMode);
      fd.append('targetEngine', targetMode === 'all_six' ? 'all_six' : targetEngine);
      if (overrideSymbol) fd.append('overrideSymbol', overrideSymbol);
      if (overrideTimeframe) fd.append('overrideTimeframe', overrideTimeframe);
      if (notes.trim()) fd.append('notes', notes.trim());

      const res = await authFetch('/api/vision/analyze', { method: 'POST', body: fd });
      const rawText = await res.text();
      let data: (VisionPipelineResult & { error?: string }) | { error?: string } | null = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (!res.ok || !data || !('steps' in data)) {
        const msg =
          data?.error ||
          (res.status === 413
            ? 'Screenshot exceeds the 8 MB upload limit.'
            : `Chart screenshot analysis failed (HTTP ${res.status}). Please retry.`);
        setError(msg);
        return;
      }
      const vr = data as VisionPipelineResult;
      setResult(vr);
      setSelectedSideEngine(vr.consensus?.signal ?? vr.engineResults[0] ?? null);
      void loadHistory();
    } catch (err) {
      setError((err as Error).message || 'Network error during chart upload.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1E2736] flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#F8FAFC]">
            Chart Screenshot Vision Pipeline (11-Step Verification)
          </h2>
          <p className="text-xs text-[#8B98AB] mt-0.5">
            Upload from TradingView, MetaTrader, or cTrader · Send to one engine or all six side-by-side · Cross-checked against real live market data
          </p>
        </div>
        <div className="text-[11px] text-[#94A3B8]">
          Screenshots alone cannot verify exact historical OHLC ticks, spreads, or order-book depth.
        </div>
      </div>

      {/* Upload & Controls */}
      <form onSubmit={handleAnalyze} className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-6">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0] ?? null;
            handleFilePick(f);
          }}
          className="bg-[#11161F] border border-dashed border-[#303C50] hover:border-[#D4A843]/60 rounded-lg p-6 flex flex-col items-center justify-center min-h-[260px] transition-colors relative overflow-hidden"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/jpg,image/webp"
            className="hidden"
            onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
          />
          {previewUrl ? (
            <div className="w-full space-y-3">
              <div className="relative w-full rounded overflow-hidden border border-[#232D3F] bg-[#0A0D12]">
                <img
                  src={previewUrl}
                  alt="Uploaded chart screenshot preview"
                  className="w-full max-h-[420px] object-contain block"
                />
                {showOverlays && result && result.tradeEyesVision.overlays.length > 0 && (
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    {result.tradeEyesVision.overlays.map((box, idx) => {
                      const stroke = boxStroke(box.type);
                      return (
                        <g key={idx}>
                          <rect
                            x={box.xPct}
                            y={box.yPct}
                            width={box.wPct}
                            height={box.hPct}
                            fill={box.type === 'CHART_BOUNDS' ? 'none' : `${stroke}18`}
                            stroke={stroke}
                            strokeWidth={box.type === 'CHART_BOUNDS' ? 0.35 : 0.45}
                            strokeDasharray={box.type === 'CHART_BOUNDS' ? '1.5 1' : undefined}
                          />
                          <text
                            x={Math.min(92, box.xPct + 0.6)}
                            y={Math.max(2.5, box.yPct + 2.4)}
                            fill={stroke}
                            fontSize="2.1"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {box.label.slice(0, 22)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B98AB]">
                <span className="truncate max-w-[280px]">
                  {file?.name} · {file ? `${(file.size / 1024).toFixed(0)} KB` : ''}
                </span>
                <div className="flex items-center gap-3">
                  {result && result.tradeEyesVision.overlays.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowOverlays((v) => !v)}
                      className="inline-flex items-center gap-1 text-[#D4A843] hover:underline cursor-pointer"
                    >
                      {showOverlays ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {showOverlays ? 'Hide Trade Eyes Overlays' : 'Show Trade Eyes Overlays'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handlePasteButton()}
                    className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-white underline cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Paste
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[#CBD5E1] hover:text-white underline cursor-pointer"
                  >
                    Replace image
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center space-y-3">
              <Upload className="w-8 h-8 text-[#7A889B] mx-auto" />
              <div>
                <p className="text-sm font-medium text-[#E6ECF5]">
                  Drop chart screenshot, paste (Ctrl+V), or browse
                </p>
                <p className="text-xs text-[#7A889B] mt-1">
                  PNG, JPG, JPEG, or WebP up to 8 MB · Include symbol header, timeframe &amp; right price axis for best accuracy
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 text-xs font-medium bg-[#18202D] hover:bg-[#212C3E] text-[#F1F5F9] border border-[#2C374B] rounded transition-colors cursor-pointer"
                >
                  Select Screenshot
                </button>
                <button
                  type="button"
                  onClick={() => void handlePasteButton()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#111927] hover:bg-[#1B2536] text-[#D4A843] border border-[#2C374B] rounded transition-colors cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Paste Clipboard
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Routing & Optional Overrides */}
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#CBD5E1] mb-2">
              Engine Dispatch Mode
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F15] border border-[#1E2736] rounded-md">
              <button
                type="button"
                onClick={() => setTargetMode('all_six')}
                className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                  targetMode === 'all_six'
                    ? 'bg-[#1D2533] text-[#F8FAFC]'
                    : 'text-[#7A889B] hover:text-[#CBD5E1]'
                }`}
              >
                All 6 + Consensus
              </button>
              <button
                type="button"
                onClick={() => setTargetMode('single')}
                className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                  targetMode === 'single'
                    ? 'bg-[#1D2533] text-[#F8FAFC]'
                    : 'text-[#7A889B] hover:text-[#CBD5E1]'
                }`}
              >
                Single Engine
              </button>
            </div>
          </div>

          {targetMode === 'single' && (
            <div>
              <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                Target Engine
              </label>
              <select
                value={targetEngine}
                onChange={(e) => setTargetEngine(e.target.value as EngineId)}
                className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 text-xs text-[#E6ECF5]"
              >
                {ENGINE_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Instrument Override (optional)
              </label>
              <InstrumentPicker
                value={overrideSymbol}
                onChange={(sym) => setOverrideSymbol(sym)}
                allowEmpty
                emptyLabel="Auto-detect from image"
                compact
                ariaLabel="Override chart instrument"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Timeframe Override (optional)
              </label>
              <select
                value={overrideTimeframe}
                onChange={(e) => setOverrideTimeframe(e.target.value as Timeframe | '')}
                className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 text-xs text-[#E6ECF5]"
              >
                <option value="">Auto-detect from image</option>
                {TIMEFRAMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.short} — {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Analyst Context Note (optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={300}
              placeholder="e.g., Broker CFD XAUUSD quote, pre-London open sweep..."
              className="w-full bg-[#0B0F15] border border-[#263143] rounded px-3 py-2 text-xs text-[#E6ECF5] placeholder:text-[#556377]"
            />
          </div>

          {error && (
            <div className="p-3 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5] flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {file && !running && (
                <button
                  type="button"
                  onClick={() => void handleAnalyze()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#27161A] hover:bg-[#3A1E24] border border-[#EF4444]/40 text-[#FECACA] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Retry
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={running || !file}
            className="w-full py-2.5 px-4 bg-[#D4A843] hover:bg-[#E1B95A] disabled:opacity-45 text-[#0A0D12] font-semibold text-xs rounded transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {running ? (
              <span key="vision-running" className="inline-flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Running 11-Step Vision &amp; Live Cross-Check...</span>
              </span>
            ) : targetMode === 'all_six' ? (
              <span key="vision-all-six">Analyze Across All 6 Engines + Consensus</span>
            ) : (
              <span key="vision-single">{`Run ${ENGINE_OPTIONS.find((e) => e.id === targetEngine)?.label}`}</span>
            )}
          </button>
        </div>
      </form>

      {/* Pipeline Results */}
      {result && (
        <div className="space-y-6">
          {/* Missing info alert & Live comparison delta */}
          {result.extraction.needsUserInput && (
            <div className="p-4 bg-[#1A1610] border border-[#D97706]/40 rounded-lg text-xs text-[#FCD34D] space-y-1">
              <div className="font-semibold">Step 7 — Additional Information Requested</div>
              <p>
                Could not reliably read: {result.extraction.requestedFields.join(', ')}. Use the Instrument / Timeframe override selectors above and re-run to attach verified live market data.
              </p>
            </div>
          )}

          {result.liveComparison.staleWarning && (
            <div className="p-4 bg-[#1E1416] border border-[#EF4444]/40 rounded-lg text-xs text-[#FCA5A5]">
              <span className="font-semibold">Price Drift Warning:</span> {result.liveComparison.staleWarning}
            </div>
          )}

          {result.screenshotAssessment && (
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">Screenshot Visual Assessment</h3>
                    <span className={`num text-xs font-bold ${directionTone(result.screenshotAssessment.verdict)}`}>
                      {result.screenshotAssessment.verdict}
                    </span>
                  </div>
                  <p className="text-xs text-[#8B98AB] mt-0.5">
                    Instrument: {result.screenshotAssessment.instrumentDetected ?? 'Unidentified'} · TF:{' '}
                    {result.screenshotAssessment.timeframeDetected ?? 'Unclear'} · Trend:{' '}
                    {result.screenshotAssessment.trendDirection} · Visual Confidence:{' '}
                    <span className="num text-[#E6ECF5]">{result.screenshotAssessment.visualConfidence}</span>
                  </p>
                </div>
                {result.screenshotAssessment.riskToRewardEstimate && (
                  <span className="num text-xs font-semibold text-[#D4A843]">
                    Est. R:R {result.screenshotAssessment.riskToRewardEstimate}
                  </span>
                )}
              </div>

              <div className="px-5 py-2.5 border-b border-[#1E2736] bg-[#141922] text-[11px] text-[#94A3B8]">
                {result.screenshotAssessment.historicalChartNotice}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#1C2432] border-b border-[#1E2736] text-xs">
                <div className="px-5 py-3">
                  <div className="text-[11px] text-[#7A889B]">Market Structure &amp; S/R</div>
                  <p className="text-[#CBD5E1] mt-1">{result.screenshotAssessment.marketStructure}</p>
                  {result.screenshotAssessment.supportResistanceLevels.length > 0 && (
                    <p className="text-[11px] num text-[#8B98AB] mt-1">
                      Levels: {result.screenshotAssessment.supportResistanceLevels.join(' · ')}
                    </p>
                  )}
                </div>
                <div className="px-5 py-3">
                  <div className="text-[11px] text-[#7A889B]">Breakouts, Retests &amp; Rejection</div>
                  <p className="text-[#CBD5E1] mt-1">{result.screenshotAssessment.breakoutsAndRetests}</p>
                  <p className="text-[11px] text-[#8B98AB] mt-1">{result.screenshotAssessment.priceRejection}</p>
                </div>
                <div className="px-5 py-3 num">
                  <div className="text-[11px] font-sans text-[#7A889B]">Conditional Trade Levels</div>
                  {result.screenshotAssessment.verdict === 'NO TRADE' ? (
                    <p className="font-sans text-[#94A3B8] mt-1">
                      Withheld — NO TRADE ({result.screenshotAssessment.visualConfidenceReason})
                    </p>
                  ) : (
                    <div className="space-y-1 mt-1">
                      <div className="text-[#D4A843]">Entry: {result.screenshotAssessment.entryZone ?? '—'}</div>
                      <div className="text-[#EF4444]">SL: {result.screenshotAssessment.stopLoss ?? '—'}</div>
                      <div className="text-[#10B981]">
                        TPs: {result.screenshotAssessment.takeProfitLevels.join(' · ') || '—'}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#1C2432] text-xs">
                <div className="px-5 py-3.5 space-y-1.5">
                  <div className="font-semibold text-[#E6ECF5]">Observed Chart Facts (Direct Visual Evidence)</div>
                  <ul className="list-disc pl-4 space-y-1 text-[#CBD5E1]">
                    {result.screenshotAssessment.observedChartFacts.map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                  {result.screenshotAssessment.confirmationConditions.length > 0 && (
                    <div className="pt-2">
                      <div className="text-[11px] font-semibold text-[#D4A843]">Confirmation Required</div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#94A3B8] mt-0.5">
                        {result.screenshotAssessment.confirmationConditions.map((c, idx) => (
                          <li key={idx}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
                <div className="px-5 py-3.5 space-y-1.5">
                  <div className="font-semibold text-[#E6ECF5]">AI Interpretations &amp; Caution Flags</div>
                  <ul className="list-disc pl-4 space-y-1 text-[#CBD5E1]">
                    {result.screenshotAssessment.aiInterpretations.map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                  {result.screenshotAssessment.reasonsToAvoid.length > 0 && (
                    <div className="pt-2">
                      <div className="text-[11px] font-semibold text-[#FCA5A5]">Reasons to Avoid / Wait</div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#FCA5A5]/90 mt-0.5">
                        {result.screenshotAssessment.reasonsToAvoid.map((r, idx) => (
                          <li key={idx}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 11-Step Pipeline Audit */}
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2736] flex flex-wrap justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F1F5F9]">11-Step Vision Inspection Log</h3>
              <span className="text-[11px] num text-[#7A889B]">
                SHA-256: {result.imageMeta.sha256.slice(0, 16)} · {result.extraction.platformGuess}
              </span>
            </div>
            <div className="divide-y divide-[#1A2230]">
              {result.steps.map((s) => (
                <div key={s.step} className="px-5 py-3 grid grid-cols-1 md:grid-cols-[240px_1fr_100px] gap-2 items-start text-xs">
                  <div className="font-medium text-[#E6ECF5] flex items-center gap-2">
                    <span className="num text-[#7A889B]">{String(s.step).padStart(2, '0')}.</span>
                    <span>{s.title}</span>
                  </div>
                  <div className="text-[#CBD5E1] space-y-1">
                    <p>{s.summary}</p>
                    {s.details && s.details.length > 0 && (
                      <ul className="text-[11px] text-[#8B98AB] space-y-0.5 list-disc pl-4">
                        {s.details.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="md:text-right num text-[11px]">
                    {s.status === 'completed' ? (
                      <span className="text-[#10B981] inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Verified
                      </span>
                    ) : s.status === 'warning' ? (
                      <span className="text-[#D97706]">Caution</span>
                    ) : s.status === 'needs_input' ? (
                      <span className="text-[#D4A843]">Input Req.</span>
                    ) : (
                      <span className="text-[#EF4444]">Unavailable</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ChartViews 8 Vision Modules + Trade Eyes SMC Extraction */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#1E2736]">
                <h3 className="text-sm font-semibold text-[#F1F5F9]">ChartViews — 8 Vision Modules</h3>
              </div>
              <div className="divide-y divide-[#1A2230]">
                {result.visionChartViewsModules.map((m) => (
                  <div key={m.index} className="px-5 py-3 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-medium text-[#E6ECF5]">
                        {String(m.index).padStart(2, '0')}. {m.name}
                      </span>
                      <span className={`num font-semibold ${directionTone(m.bias)}`}>{m.bias}</span>
                    </div>
                    <p className="text-[#CBD5E1] leading-relaxed">{m.summary}</p>
                    <p className="text-[11px] num text-[#7A889B]">{m.metrics}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#1E2736] flex justify-between items-center">
                <h3 className="text-sm font-semibold text-[#F1F5F9]">Trade Eyes — Visual SMC Extraction</h3>
                <span className={`text-xs num font-semibold ${directionTone(result.tradeEyesVision.decision)}`}>
                  Visual Bias: {result.tradeEyesVision.decision}
                </span>
              </div>
              <div className="divide-y divide-[#1A2230] text-xs px-5">
                {[
                  ['Swing Highs', result.tradeEyesVision.swingHighs],
                  ['Swing Lows', result.tradeEyesVision.swingLows],
                  ['Order Blocks', result.tradeEyesVision.orderBlocks],
                  ['Fair Value Gaps', result.tradeEyesVision.fairValueGaps],
                  ['Liquidity Pools', result.tradeEyesVision.liquidityPools],
                  ['Liquidity Sweeps', result.tradeEyesVision.liquiditySweeps],
                  ['Structure Shifts (MSS/BOS)', result.tradeEyesVision.marketStructureShifts],
                ].map(([label, arr]) => (
                  <div key={label as string} className="py-2.5">
                    <div className="text-[#7A889B] font-medium mb-0.5">{label as string}</div>
                    <div className="text-[#CBD5E1]">
                      {(arr as string[]).length ? (arr as string[]).join(' · ') : 'None clearly legible'}
                    </div>
                  </div>
                ))}
                <div className="py-3 grid grid-cols-3 gap-2 num">
                  <div>
                    <div className="text-[10px] text-[#7A889B] font-sans">Entry Zone</div>
                    <div className="text-[#D4A843] mt-0.5">{result.tradeEyesVision.entryZoneText}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#7A889B] font-sans">Stop Loss</div>
                    <div className="text-[#EF4444] mt-0.5">{result.tradeEyesVision.stopLossText}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#7A889B] font-sans">Targets</div>
                    <div className="text-[#10B981] mt-0.5">{result.tradeEyesVision.takeProfitText}</div>
                  </div>
                </div>
                <div className="py-3 text-[11px] text-[#8B98AB] leading-relaxed">
                  {result.tradeEyesVision.caveat}
                </div>
              </div>
            </div>
          </div>

          {/* Side-by-side live quantitative engine comparison */}
          {result.engineResults.length > 0 && (
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#1E2736] flex flex-wrap justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">
                    Side-by-Side Live Quantitative Engine Results ({result.extraction.resolvedSymbol})
                  </h3>
                  <p className="text-xs text-[#7A889B]">
                    Anchored to verified {result.liveComparison.provider} OHLC ({result.liveComparison.mappedSymbol})
                  </p>
                </div>
                {result.consensus && (
                  <span className={`text-sm font-semibold num ${directionTone(result.consensus.verdict)}`}>
                    Consensus: {result.consensus.verdict} (N_eff {result.consensus.agreement.effectiveIndependentEngines})
                  </span>
                )}
              </div>
              <div className="px-5 py-2.5 border-b border-[#1E2736] bg-[#17140E] text-xs text-[#FDE68A]">
                Individual engine opinions are research only. Follow only the central TradeMaster Consensus verdict.
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-4 py-2.5 font-medium">Engine</th>
                      <th className="text-left px-4 py-2.5 font-medium">Research Bias</th>
                      <th className="text-right px-4 py-2.5 font-medium">Score</th>
                      <th className="text-right px-4 py-2.5 font-medium">Entry (hypothetical)</th>
                      <th className="text-right px-4 py-2.5 font-medium">Stop Loss (hypothetical)</th>
                      <th className="text-right px-4 py-2.5 font-medium">TP1 (hypothetical)</th>
                      <th className="text-right px-4 py-2.5 font-medium">TP2 (hypothetical)</th>
                      <th className="text-right px-4 py-2.5 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230]">
                    {result.engineResults.map((sig) => {
                      const researchLabel = engineDirectionToResearchLabel(sig.direction);
                      const isWait = sig.direction === 'WAIT';
                      return (
                        <tr key={sig.engineId} className="hover:bg-[#151B26]">
                          <td className="px-4 py-2.5 text-[#E6ECF5] font-medium">{sig.engineName}</td>
                          <td className={`px-4 py-2.5 num font-semibold whitespace-nowrap ${directionTone(researchLabel)}`}>
                            {researchLabel}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#CBD5E1]">{sig.signalStrengthScore}</td>
                          <td className="px-4 py-2.5 num text-right whitespace-nowrap">
                            {isWait || sig.entryPrice === null ? '—' : `${formatPrice(sig.entryPrice, sig.asset)} (hypothetical)`}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#EF4444] whitespace-nowrap">
                            {isWait || sig.stopLoss === null ? '—' : `${formatPrice(sig.stopLoss, sig.asset)} (hypothetical)`}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#10B981] whitespace-nowrap">
                            {isWait || sig.takeProfit1 === null ? '—' : `${formatPrice(sig.takeProfit1, sig.asset)} (hypothetical)`}
                          </td>
                          <td className="px-4 py-2.5 num text-right text-[#10B981] whitespace-nowrap">
                            {isWait || sig.takeProfit2 === null ? '—' : `${formatPrice(sig.takeProfit2, sig.asset)} (hypothetical)`}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedSideEngine(sig)}
                              className="text-[#D4A843] hover:underline cursor-pointer"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {selectedSideEngine && (
            <SignalCard
              signal={selectedSideEngine}
              verdictLabel={
                selectedSideEngine.engineId === 'consensus' ? result.consensus?.verdict : undefined
              }
              onSendToRiskDesk={onSendToRiskDesk}
            />
          )}

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-2 text-xs">
            <div className="font-semibold text-[#F1F5F9]">AI Synthesis & Uncertainty Disclosure</div>
            <p className="text-[#CBD5E1] leading-relaxed">{result.aiSynthesis}</p>
            <p className="text-[#94A3B8] leading-relaxed">{result.extraction.uncertaintyStatement}</p>
          </div>
        </div>
      )}

      {/* Past persisted analyses */}
      {history.length > 0 && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
            Recent Screenshot Analysis Audit Trail
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#7A889B] border-b border-[#1E2736]">
                  <th className="text-left px-4 py-2 font-medium">ID</th>
                  <th className="text-left px-4 py-2 font-medium">Symbol</th>
                  <th className="text-left px-4 py-2 font-medium">TF</th>
                  <th className="text-left px-4 py-2 font-medium">Dispatch</th>
                  <th className="text-right px-4 py-2 font-medium">Live Price</th>
                  <th className="text-right px-4 py-2 font-medium">Drift %</th>
                  <th className="text-right px-4 py-2 font-medium">Timestamp (UTC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2230] num">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2 text-[#7A889B]">#{h.id}</td>
                    <td className="px-4 py-2 text-[#E6ECF5]">{h.detectedSymbol ?? 'Unidentified'}</td>
                    <td className="px-4 py-2 text-[#94A3B8]">{h.detectedTimeframe ?? '—'}</td>
                    <td className="px-4 py-2 font-sans text-[#CBD5E1]">
                      {h.targetMode === 'all_six' ? 'All 6 + Consensus' : h.targetEngine}
                    </td>
                    <td className="px-4 py-2 text-right">{h.livePriceAtAnalysis ?? '—'}</td>
                    <td className="px-4 py-2 text-right text-[#94A3B8]">
                      {h.screenshotPriceDeltaPct !== null ? `${h.screenshotPriceDeltaPct}%` : '—'}
                    </td>
                    <td className="px-4 py-2 text-right text-[#7A889B]">
                      {h.createdAt.replace('T', ' ').slice(0, 16)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
