import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  consensusAllowsAction,
  engineDirectionToResearchLabel,
  type ConsensusAnalysis,
  type EngineId,
  type MarketDataMeta,
  type MarketDataResponse,
  type QuantSnapshot,
  type StructuredSignal,
} from '../shared/types.ts';
import { computeSnapshot } from '../server/quantIndicators.ts';
import { SignalCard } from '../components/SignalCard.tsx';
import { EngineWorkspace } from '../components/EngineWorkspace.tsx';

function makeFixtureSignal(
  overrides: Partial<StructuredSignal> & { engineId: EngineId | 'consensus'; engineName: string }
): StructuredSignal {
  const nowIso = '2026-03-10T14:00:00.000Z';
  return {
    methodology: 'Quantitative test methodology',
    asset: 'XAUUSD',
    direction: 'BUY',
    tradeDecision: 'BUY NOW',
    signalState: 'ENTER NOW',
    signalType: 'MARKET ENTRY',
    timeframe: '15m',
    timeframeLabel: '15 Minutes',
    currentMarketPrice: 2652.0,
    entryPrice: 2652.0,
    entryZone: { low: 2650.5, high: 2653.5 },
    stopLoss: 2642.0,
    takeProfit1: 2667.0,
    takeProfit2: 2677.0,
    takeProfit3: 2687.0,
    riskToReward: 2.5,
    directionalProbability: null,
    probabilityCalibration: {
      calibrated: false,
      sampleSize: 0,
      brierScore: null,
      method: 'Requires >= 15 OOS trades',
      note: 'Uncalibrated test fixture.',
    },
    signalStrengthScore: 68,
    marketStructure: 'BULLISH (HH/HL)',
    liquidityAnalysis: 'Sweep check',
    momentum: 'RSI 61',
    multiTimeframeConfirmation: {
      higherTimeframe: '1h',
      htfTrend: 'BULLISH',
      aligned: true,
      summary: '1H aligned',
    },
    signalInvalidation: 'Close below 2642.00',
    dataSource: {
      provider: 'Twelve Data',
      mappedSymbol: 'XAU/USD',
      timestamp: nowIso,
      timezone: 'UTC',
      delaySeconds: 15,
      isProxy: false,
      disclaimer: 'Test fixture',
    },
    signalExpiration: '8 bars',
    reasonForSignal: 'Model evaluation completed.',
    marketRegime: 'TRENDING_BULL',
    executionStatus: 'OK',
    ...overrides,
  };
}

function makeQuantAndMarket(): { market: MarketDataResponse; quant: QuantSnapshot } {
  const candles = Array.from({ length: 60 }, (_, i) => {
    const base = 2620 + i * 0.5;
    return {
      time: 1700000000 + i * 900,
      open: base,
      high: base + 1.5,
      low: base - 1.2,
      close: base + 0.6,
      volume: 100 + i,
    };
  });
  const quant = computeSnapshot(candles, false);
  const nowIso = '2026-03-10T14:00:00.000Z';
  const meta: MarketDataMeta = {
    symbol: 'XAUUSD',
    timeframe: '15m',
    provider: 'Twelve Data',
    providerId: 'twelvedata',
    mappedSymbol: 'XAU/USD',
    exchangeName: 'FX Spot',
    timezone: 'UTC',
    currency: 'USD',
    bid: 2651.8,
    ask: 2652.2,
    spread: 0.4,
    fetchedAt: nowIso,
    providerTimestamp: nowIso,
    localTimestamp: nowIso,
    lastCandleTime: nowIso,
    dataDelaySeconds: 15,
    dataAgeSeconds: 15,
    connectionStatus: 'CONNECTED',
    freshnessStatus: 'FRESH',
    isProxy: false,
    pricingDisclaimer: 'Test fixture',
    candleCount: candles.length,
    hasRealVolume: true,
  };
  return {
    quant,
    market: {
      candles,
      meta,
      currentPrice: candles[candles.length - 1].close,
      prevClose: candles[candles.length - 2].close,
      changeAbs: 0.6,
      changePct: 0.02,
      sessionHigh: 2660,
      sessionLow: 2618,
    },
  };
}

describe('TradeMaster AI Safety Gates', () => {
  it('individual engines cannot show actionable language (BUY NOW, SELL NOW, ENTER NOW)', () => {
    const forbidden = ['BUY NOW', 'SELL NOW', 'ENTER NOW', 'BUY ON RETEST', 'SELL ON RETEST'];

    const buyLabel = engineDirectionToResearchLabel('BUY');
    const sellLabel = engineDirectionToResearchLabel('SELL');
    const waitLabel = engineDirectionToResearchLabel('WAIT');
    const neutralLabel = engineDirectionToResearchLabel('NEUTRAL');

    assert.equal(buyLabel, 'BULLISH BIAS — NOT AN ENTRY');
    assert.equal(sellLabel, 'BEARISH BIAS — NOT AN ENTRY');
    assert.equal(waitLabel, 'WAIT — NOT AN ENTRY');
    assert.equal(neutralLabel, 'NEUTRAL — NOT AN ENTRY');

    for (const label of [buyLabel, sellLabel, waitLabel, neutralLabel]) {
      for (const term of forbidden) {
        assert.equal(label.includes(term), false, `Research label "${label}" must not contain "${term}"`);
      }
    }

    const buyEngine = makeFixtureSignal({
      engineId: 'minute_fx',
      engineName: 'Minute FX Engine',
      direction: 'BUY',
      tradeDecision: 'BUY NOW',
      signalState: 'ENTER NOW',
      signalType: 'MARKET ENTRY',
    });
    const sellEngine = makeFixtureSignal({
      engineId: 'gold_hunterz',
      engineName: 'GoldHunterZ Engine',
      direction: 'SELL',
      tradeDecision: 'SELL ON RETEST',
      signalState: 'ENTRY READY',
      signalType: 'SELL ON RETEST',
      entryPrice: 2655.0,
      stopLoss: 2665.0,
      takeProfit1: 2640.0,
      takeProfit2: 2630.0,
      takeProfit3: 2620.0,
    });
    const waitEngine = makeFixtureSignal({
      engineId: 'trenaly',
      engineName: 'Trenaly Pattern & Regime Engine',
      direction: 'WAIT',
      tradeDecision: 'NO TRADE',
      signalState: 'WAITING FOR CONFIRMATION',
      signalType: 'NONE',
      entryPrice: null,
      entryZone: null,
      stopLoss: null,
      takeProfit1: null,
      takeProfit2: null,
      takeProfit3: null,
    });

    for (const eng of [buyEngine, sellEngine, waitEngine]) {
      const html = renderToStaticMarkup(React.createElement(SignalCard, { signal: eng }));
      for (const term of forbidden) {
        assert.equal(html.includes(term), false, `Individual engine SignalCard (${eng.engineId}) leaked "${term}"`);
      }
      if (eng.direction !== 'WAIT') {
        assert.ok(html.includes('(hypothetical)'), `Individual engine SignalCard (${eng.engineId}) must mark levels (hypothetical)`);
      }
    }

    const { market, quant } = makeQuantAndMarket();
    const consensusSignal = makeFixtureSignal({
      engineId: 'consensus',
      engineName: 'TradeMaster Consensus Engine',
      direction: 'WAIT',
      tradeDecision: 'NO TRADE',
      signalState: 'WAITING FOR CONFIRMATION',
      signalType: 'NONE',
      entryPrice: null,
      entryZone: null,
      stopLoss: null,
      takeProfit1: null,
      takeProfit2: null,
      takeProfit3: null,
    });
    const consensus: ConsensusAnalysis = {
      batchId: 'test-batch',
      verdict: 'WAIT',
      signal: consensusSignal,
      engines: [
        buyEngine,
        sellEngine,
        waitEngine,
        makeFixtureSignal({ engineId: 'signals_trading', engineName: 'SignalsTrading 12-Factor Engine', direction: 'BUY', tradeDecision: 'BUY NOW' }),
        makeFixtureSignal({ engineId: 'chart_views', engineName: 'ChartViews 8-Module Engine', direction: 'SELL', tradeDecision: 'SELL NOW' }),
        makeFixtureSignal({ engineId: 'trade_eyes', engineName: 'Trade Eyes CV & SMC Engine', direction: 'WAIT', tradeDecision: 'NO TRADE', entryPrice: null, stopLoss: null, takeProfit1: null }),
      ],
      agreement: {
        buyCount: 2,
        sellCount: 2,
        waitCount: 2,
        totalEngines: 6,
        rawAgreementRatio: 0.333,
        effectiveIndependentEngines: 1.5,
        effectiveAgreementDirection: 'WAIT',
        correlationNote: 'Test note',
      },
      correlationMatrix: {
        engineIds: ['minute_fx', 'signals_trading', 'gold_hunterz', 'chart_views', 'trenaly', 'trade_eyes'],
        labels: ['Minute', 'Signals', 'Gold', 'ChartV', 'Trenaly', 'TradeE'],
        values: Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (_, c) => (r === c ? 1 : 0.4))),
      },
      dispersion: {
        entrySpreadAbs: null,
        entrySpreadAtr: null,
        stopLossQuality: 'NONE',
        tpFeasibilityNote: 'None',
      },
      dataFreshness: { fresh: true, ageSeconds: 15, warning: null },
      historicalWeightingNote: 'Test weighting',
    };

    const workspaceConsensusHtml = renderToStaticMarkup(
      React.createElement(EngineWorkspace, {
        activeTab: 'consensus',
        onSelectTab: () => {},
        market,
        quant,
        consensus,
        onSendToRiskDesk: () => {},
        onOpenVision: () => {},
        onOpenBacktest: () => {},
      })
    );
    assert.ok(
      workspaceConsensusHtml.includes('Individual engine opinions are research only. Follow only the central TradeMaster Consensus verdict.'),
      'EngineWorkspace must display the research-only banner above engines section'
    );
    assert.ok(workspaceConsensusHtml.includes('BULLISH BIAS — NOT AN ENTRY'));
    assert.ok(workspaceConsensusHtml.includes('BEARISH BIAS — NOT AN ENTRY'));
    assert.ok(workspaceConsensusHtml.includes('WAIT — NOT AN ENTRY'));
    assert.ok(workspaceConsensusHtml.includes('(hypothetical)'));
    for (const term of forbidden) {
      assert.equal(workspaceConsensusHtml.includes(term), false, `EngineWorkspace consensus vote table leaked "${term}"`);
    }

    const workspaceSingleHtml = renderToStaticMarkup(
      React.createElement(EngineWorkspace, {
        activeTab: 'minute_fx',
        onSelectTab: () => {},
        market,
        quant,
        consensus,
        onSendToRiskDesk: () => {},
        onOpenVision: () => {},
        onOpenBacktest: () => {},
      })
    );
    for (const term of forbidden) {
      assert.equal(workspaceSingleHtml.includes(term), false, `Single engine tab leaked "${term}"`);
    }
  });

  it('liquidity sweep without retest cannot pass consensus gate', () => {
    const { quant } = makeQuantAndMarket();
    const sweepPresentWithoutRetest: QuantSnapshot = {
      ...quant,
      smc: {
        ...quant.smc,
        recentSweep: {
          type: 'SSL_SWEEP_BULLISH',
          level: 2630,
          barsAgo: 2,
        },
      },
      breakout: {
        ...quant.breakout,
        status: 'NONE',
      },
    };
    const retestConfirmed =
      sweepPresentWithoutRetest.breakout.status === 'BULLISH_RETEST' ||
      sweepPresentWithoutRetest.breakout.status === 'BEARISH_RETEST';

    assert.equal(retestConfirmed, false);
    assert.equal(
      consensusAllowsAction('BUY', 5, 6, retestConfirmed, true, true, true, true),
      false
    );
  });

  it('consensusAllowsAction blocks when retest is not confirmed', () => {
    assert.equal(consensusAllowsAction('BUY', 6, 6, false, true, true, true, true), false);
    assert.equal(consensusAllowsAction('SELL', 5, 6, false, true, true, true, true), false);
    assert.equal(consensusAllowsAction('BUY', 5, 6, true, false, true, true, true), false);
  });

  it('consensusAllowsAction blocks when agreement is below 4/6', () => {
    assert.equal(consensusAllowsAction('BUY', 3, 6, true, true, true, true, true), false);
    assert.equal(consensusAllowsAction('SELL', 2, 6, true, true, true, true, true), false);
    assert.equal(consensusAllowsAction('BUY', 0, 6, true, true, true, true, true), false);
    assert.equal(consensusAllowsAction('BUY', 4, 7, true, true, true, true, true), false);
  });

  it('consensusAllowsAction blocks when data is not fresh or other preconditions fail', () => {
    assert.equal(consensusAllowsAction('BUY', 5, 6, true, true, false, true, true), false);
    assert.equal(consensusAllowsAction('BUY', 5, 6, true, true, true, false, true), false);
    assert.equal(consensusAllowsAction('BUY', 5, 6, true, true, true, true, false), false);
    assert.equal(consensusAllowsAction('NO TRADE', 5, 6, true, true, true, true, true), false);
    assert.equal(consensusAllowsAction('NEUTRAL', 5, 6, true, true, true, true, true), false);
  });

  it('consensusAllowsAction allows when all gates pass', () => {
    assert.equal(consensusAllowsAction('BUY', 5, 6, true, true, true, true, true), true);
    assert.equal(consensusAllowsAction('STRONG BUY BIAS', 5, 6, true, true, true, true, true), true);
    assert.equal(consensusAllowsAction('SELL ON RETEST', 6, 6, true, true, true, true, true), true);
  });
});
