import type { DetailedMarketRegime, EngineId, Timeframe } from './types.ts';

export interface SmcConceptSpec {
  id: string;
  name: string;
  shortCode: string;
  category: 'Structure' | 'Liquidity' | 'Imbalance' | 'Institutional Zones' | 'Range & Pricing';
  definition: string;
  mathRule: string;
  requiredConditions: string;
  confirmationConditions: string;
  invalidatingConditions: string;
  commonFalsePositives: string;
  entryImplications: string;
  stopLossConsiderations: string;
  historicalTestingProcedure: string;
}

export interface PriceActionSpec {
  id: string;
  name: string;
  bias: 'BULLISH' | 'BEARISH' | 'CONTEXTUAL';
  mathRule: string;
  contextRequirement: string;
  invalidation: string;
}

export interface StrategyLesson {
  lessonNumber: number;
  title: string;
  content: string;
}

export interface StrategyCurriculum {
  id: string;
  name: string;
  primaryEngineId: EngineId;
  primaryEngineName: string;
  methodologyCategory: string;
  preferredTimeframes: Timeframe[];
  defaultHierarchyId: string;
  automatedUnitTestName: string;
  publicMethodologyNote: string;
  lessons: StrategyLesson[];
}

export interface EngineStrategyProfile {
  engineId: EngineId;
  engineName: string;
  primaryStrategyId: string;
  preferredTimeframes: Timeframe[];
  defaultHierarchyId: string;
  marketFilters: string[];
  entryConditions: string[];
  exitConditions: string[];
  invalidationRules: string[];
  taughtConcepts: string[];
  publicMethodologyDisclosure: string;
}

export const EDUCATIONAL_DISCLAIMER =
  'Educational examples, mathematical diagrams, and rule specifications illustrate analytical mechanics ONLY and are NEVER evidence of live profitability. Profitability may only be assessed via strictly causal out-of-sample walk-forward testing and immutable forward signal verification.';

// ── PART 3A: ALL 23 SMART MONEY CONCEPTS (9 MANDATORY OPERATIONAL FIELDS EACH) ──
export const SMC_CONCEPTS: SmcConceptSpec[] = [
  {
    id: 'swing_high',
    name: 'Swing High',
    shortCode: 'SH',
    category: 'Structure',
    definition: 'A local price peak flanked by strictly lower highs on both sides, marking confirmed selling absorption.',
    mathRule: 'H[i] > max(H[i-L..i-1]) AND H[i] >= max(H[i+1..i+R]) with L=3, R=3 (strictly non-repainting; only confirmed at bar i+R).',
    requiredConditions: 'Minimum L+R+1 (7) closed candles; non-zero bar ranges.',
    confirmationConditions: 'Bar i+R must close without exceeding H[i].',
    invalidatingConditions: 'Subsequent candle close above H[i] breaks the swing high (potential BOS/CHoCH).',
    commonFalsePositives: 'Single-tick spikes during Asian rollover or news spreads on 1m charts; unconfirmed right-side bars.',
    entryImplications: 'Serves as structural anchor for Fibonacci, dealing range high, BSL liquidity, and short invalidation.',
    stopLossConsiderations: 'Place short stops above H[i] plus ATR buffer (0.35–0.55× ATR) to absorb minor wick sweeps.',
    historicalTestingProcedure: 'Test strictly causally by revealing swing H[i] only at index >= i+R inside walk-forward batch snapshots.',
  },
  {
    id: 'swing_low',
    name: 'Swing Low',
    shortCode: 'SL',
    category: 'Structure',
    definition: 'A local price trough flanked by strictly higher lows on both sides, marking confirmed buying demand.',
    mathRule: 'L[i] < min(L[i-L..i-1]) AND L[i] <= min(L[i+1..i+R]) with L=3, R=3; visible strictly from bar i+R onward.',
    requiredConditions: 'Minimum 7 closed candles with valid OHLC feed.',
    confirmationConditions: 'Right-hand confirmation bars i+1..i+R hold strictly at or above L[i].',
    invalidatingConditions: 'Subsequent candle body close below L[i].',
    commonFalsePositives: 'Flash spread widening at 21:00–22:00 UTC FX rollover.',
    entryImplications: 'Anchors bullish demand zones, dealing range low, Fibonacci 0/100 points, and SSL liquidity.',
    stopLossConsiderations: 'Place long stops below L[i] minus 0.35–0.55× ATR plus spread buffer.',
    historicalTestingProcedure: 'Enforce swing_index <= current_bar - R in automated unit test test_swings_non_repainting_boundary.',
  },
  {
    id: 'higher_high',
    name: 'Higher High',
    shortCode: 'HH',
    category: 'Structure',
    definition: 'A confirmed swing high strictly exceeding the prior confirmed swing high.',
    mathRule: 'SH[k].price > SH[k-1].price with minimum separation tol = 0.05× ATR to filter flat noise.',
    requiredConditions: 'At least 2 confirmed non-repainting swing highs.',
    confirmationConditions: 'Candle body closure above SH[k-1] prior to forming SH[k].',
    invalidatingConditions: 'Failure to close above SH[k-1] (wick-only sweep) followed by close below intervening swing low.',
    commonFalsePositives: 'Micro 1-pip pierces counted as HH without body expansion or ADX >= 18.',
    entryImplications: 'Confirms bullish trend continuation; shifts focus to pullback longs rather than chasing peak.',
    stopLossConsiderations: 'Never anchor stop directly under the HH; anchor below the originating HL.',
    historicalTestingProcedure: 'Compare forward 10-bar return drift following HH/HL vs LH/LL regimes out-of-sample.',
  },
  {
    id: 'higher_low',
    name: 'Higher Low',
    shortCode: 'HL',
    category: 'Structure',
    definition: 'A confirmed swing low holding strictly above the prior confirmed swing low.',
    mathRule: 'SL[k].price > SL[k-1].price following or preceding a bullish impulse.',
    requiredConditions: 'At least 2 confirmed swing lows in an ascending or transitioning market.',
    confirmationConditions: 'Rebound candle closing back toward or above EMA 20 with rising momentum.',
    invalidatingConditions: 'Decisive close below SL[k] triggers bearish CHoCH/BOS warning.',
    commonFalsePositives: 'Internal minor pullback lows inside a wide sideways range.',
    entryImplications: 'Primary structural region for BUY ON RETEST entries in discount (< 50% dealing range).',
    stopLossConsiderations: 'Protective long stop rests just below SL[k] (minus spread + 0.35× ATR).',
    historicalTestingProcedure: 'Backtest pullback limit fills in HL zones with conservative intrabar SL-before-TP ordering.',
  },
  {
    id: 'lower_high',
    name: 'Lower High',
    shortCode: 'LH',
    category: 'Structure',
    definition: 'A confirmed swing high failing to reach the prior confirmed swing high.',
    mathRule: 'SH[k].price < SH[k-1].price with measurable downward separation.',
    requiredConditions: 'At least 2 confirmed swing highs during bearish or distributing flow.',
    confirmationConditions: 'Upper wick rejection or bearish engulfing/displacement off premium zone.',
    invalidatingConditions: 'Candle close above SH[k] signals bullish CHoCH/reversal pressure.',
    commonFalsePositives: 'Inside-range lower peaks inside symmetrical triangles (wait for apex resolution).',
    entryImplications: 'Primary structural region for SELL ON RETEST entries in premium (> 50% dealing range).',
    stopLossConsiderations: 'Short stop above SH[k] plus spread and ATR volatility cushion.',
    historicalTestingProcedure: 'Measure short expectancy when LH aligns with HTF bearish stack vs conflicting HTF.',
  },
  {
    id: 'lower_low',
    name: 'Lower Low',
    shortCode: 'LL',
    category: 'Structure',
    definition: 'A confirmed swing low breaking strictly below the prior confirmed swing low.',
    mathRule: 'SL[k].price < SL[k-1].price confirmed with non-repainting right-side bars.',
    requiredConditions: 'At least 2 confirmed swing lows.',
    confirmationConditions: 'Prior candle body closed below SL[k-1] with range >= 1.0× ATR.',
    invalidatingConditions: 'Sharp V-reversal reclaiming SL[k-1] and closing above prior LH (bearish trap/sweep).',
    commonFalsePositives: 'Stop-hunt wicks beneath equal lows during New York open that snap back immediately.',
    entryImplications: 'Confirms bearish trend leg; signals patience for premium retracement rather than selling the trough.',
    stopLossConsiderations: 'Anchor stops above the originating LH, not mid-leg.',
    historicalTestingProcedure: 'Evaluate regime-conditioned short win rates strictly after closed LL confirmation.',
  },
  {
    id: 'bos',
    name: 'Break of Structure',
    shortCode: 'BOS',
    category: 'Structure',
    definition: 'A pro-trend candle body close beyond the latest external swing extreme, confirming trend continuation.',
    mathRule: 'Bullish BOS: prev_bias != BEARISH AND close[i] > SH[-1].price. Bearish BOS: prev_bias != BULLISH AND close[i] < SL[-1].price.',
    requiredConditions: 'Established directional bias and confirmed opposing swing point.',
    confirmationConditions: 'Full body closure beyond the level (wick alone is a liquidity sweep, NOT a BOS).',
    invalidatingConditions: 'Immediate opposing close back across the entire displacement candle.',
    commonFalsePositives: 'Counting wick pierces as BOS; low-volume choppy breaks when ADX < 17.',
    entryImplications: 'Establishes a fresh dealing range and validates the origin OB/FVG for continuation retest entries.',
    stopLossConsiderations: 'Below the protected swing low (bullish) or above the protected swing high (bearish) that caused the BOS.',
    historicalTestingProcedure: 'Walk-forward evaluation tracking MFE/MAE from retest of origin OB post-BOS with spread & slippage.',
  },
  {
    id: 'choch',
    name: 'Change of Character',
    shortCode: 'CHoCH',
    category: 'Structure',
    definition: 'The first counter-trend candle body close breaking the most recent opposing swing extreme, signaling a potential market-structure shift.',
    mathRule: 'Bullish CHoCH: prev_bias == BEARISH AND close[i] > SH[-1].price. Bearish CHoCH: prev_bias == BULLISH AND close[i] < SL[-1].price.',
    requiredConditions: 'Mature prior trend (HH/HL for bearish CHoCH, LH/LL for bullish CHoCH).',
    confirmationConditions: 'Strong displacement (>= 1.35× ATR) preferably preceded by a liquidity sweep into HTF S/R or OB.',
    invalidatingConditions: 'Price sweeps beyond the extreme low/high that initiated the CHoCH.',
    commonFalsePositives: 'Internal minor-swing breaks against a powerful HTF trend (ADX > 30 on 4H/1D).',
    entryImplications: 'High-value early reversal trigger — prefer BUY/SELL ON RETEST into newly printed OB/FVG after CHoCH.',
    stopLossConsiderations: 'Strictly outside the reversal extreme wick; never tight inside the displacement body.',
    historicalTestingProcedure: 'Isolate CHoCH-with-HTF-alignment vs CHoCH-counter-HTF across 3 walk-forward folds.',
  },
  {
    id: 'liquidity_pools',
    name: 'Liquidity Pools',
    shortCode: 'LIQ',
    category: 'Liquidity',
    definition: 'Price levels where resting stop-loss orders and breakout pending orders cluster above highs or below lows.',
    mathRule: 'Cluster swing highs (BSL) or swing lows (SSL) within tol = max(0.25× ATR, 0.0004× close); count touches >= 1.',
    requiredConditions: 'Visible prior swing extremes, PDH/PDL, PWH/PWL, or range boundaries.',
    confirmationConditions: 'Repeated rejections without clean body breakout build deeper resting liquidity.',
    invalidatingConditions: 'Sustained multi-bar acceptance and close far beyond the pool.',
    commonFalsePositives: 'Micro noise swings inside illiquid overnight sessions.',
    entryImplications: 'Use opposing unswept liquidity pools as take-profit magnets, NOT blind stop-loss locations.',
    stopLossConsiderations: 'Avoid placing stops right at obvious liquidity levels — add volatility buffer or wait for the sweep.',
    historicalTestingProcedure: 'Measure magnet hit rate of nearest unswept pool relative to equal-distance random targets.',
  },
  {
    id: 'equal_highs',
    name: 'Equal Highs',
    shortCode: 'EQH',
    category: 'Liquidity',
    definition: 'Two or more confirmed swing highs clustered at nearly the same price, signaling concentrated buy-side stop orders.',
    mathRule: '|SH[a].price - SH[b].price| <= max(0.25× ATR, 0.0004× close) with bar separation >= 5.',
    requiredConditions: 'At least 2 distinct confirmed swing highs separated by an intervening pullback.',
    confirmationConditions: 'Price approaches from below with compression or declining highs/rising lows.',
    invalidatingConditions: 'Clean impulsive body break and acceptance above the EQH band.',
    commonFalsePositives: 'Flat illiquid feed prints with identical quotes across weekend/holiday candles.',
    entryImplications: 'Retail views EQH as double-top resistance; institutional SMC treats it as a high-probability sweep target before reversal or continuation.',
    stopLossConsiderations: 'Never place a tight short stop right above EQH; wait for the sweep + rejection close back below.',
    historicalTestingProcedure: 'Compare short trade outcomes entered BEFORE EQH sweep vs AFTER EQH sweep across FX & XAUUSD.',
  },
  {
    id: 'equal_lows',
    name: 'Equal Lows',
    shortCode: 'EQL',
    category: 'Liquidity',
    definition: 'Two or more confirmed swing lows clustered at nearly the same price, concentrating sell-side stop orders underneath.',
    mathRule: '|SL[a].price - SL[b].price| <= max(0.25× ATR, 0.0004× close) with bar separation >= 5.',
    requiredConditions: 'At least 2 confirmed swing lows with intervening bounce.',
    confirmationConditions: 'Repeated bounces without clean downward breakdown.',
    invalidatingConditions: 'High-momentum candle close below EQL continuing without reclaim.',
    commonFalsePositives: 'Zero-range stale bars or exchange tick-rounding plateaus on ultra-low-price crypto.',
    entryImplications: 'Prime draw-on-liquidity target for shorts, or post-sweep spring trigger for bullish reversals.',
    stopLossConsiderations: 'Do not park long stops 1 pip below EQL; size stop beyond potential sweep wick or enter after reclaim.',
    historicalTestingProcedure: 'Evaluate SSL-sweep-reclaim expectancy at EQL vs isolated single swing lows.',
  },
  {
    id: 'bsl',
    name: 'Buy-Side Liquidity',
    shortCode: 'BSL',
    category: 'Liquidity',
    definition: 'Resting buy-stop orders (short-seller stop losses + breakout buy stops) sitting above swing highs, PDH, PWH, and EQH.',
    mathRule: 'All unswept confirmed swing highs SH[k] > current_price plus PDH/PWH above spot.',
    requiredConditions: 'Clear external or session high resting above current market price.',
    confirmationConditions: 'Price draws up toward the level during active session overlap (London/NY).',
    invalidatingConditions: 'Level is cleanly swept or broken with multi-bar acceptance above.',
    commonFalsePositives: 'Ancient swings from unrelated volatility regimes far beyond multi-day ATR.',
    entryImplications: 'Logical TP1/TP2/TP3 target zone for longs; potential reversal trap trigger for shorts if swept and rejected.',
    stopLossConsiderations: 'Short entries near BSL must anticipate brief pierces above the exact high.',
    historicalTestingProcedure: 'Log distance-in-ATR to nearest BSL at signal open and correlate with realized MFE.',
  },
  {
    id: 'ssl',
    name: 'Sell-Side Liquidity',
    shortCode: 'SSL',
    category: 'Liquidity',
    definition: 'Resting sell-stop orders (long-holder stop losses + breakdown sell stops) below swing lows, PDL, PWL, and EQL.',
    mathRule: 'All unswept confirmed swing lows SL[k] < current_price plus PDL/PWL below spot.',
    requiredConditions: 'Clear external or session low beneath current market price.',
    confirmationConditions: 'Approaching impulse into active session volume window.',
    invalidatingConditions: 'Sustained close below SSL without bullish reclaim.',
    commonFalsePositives: 'Micro 1m lows inside wide higher-timeframe expansions.',
    entryImplications: 'Primary target magnet for short setups; bullish reversal catalyst when swept and reclaimed.',
    stopLossConsiderations: 'Long stops placed below SSL should include volatility cushion after sweep confirmation.',
    historicalTestingProcedure: 'Measure hit probability and time-to-sweep across London vs Asian session windows.',
  },
  {
    id: 'liquidity_sweep',
    name: 'Liquidity Sweep (Stop Run)',
    shortCode: 'SWP',
    category: 'Liquidity',
    definition: 'A brief wick spike beyond a BSL/SSL pool that triggers resting stops and immediately closes back inside the range.',
    mathRule: 'BSL Sweep: H[k] > pool.level AND close[k] < pool.level. SSL Sweep: L[k] < pool.level AND close[k] > pool.level (within 5 bars).',
    requiredConditions: 'Confirmed resting pool (swing high/low, EQH/EQL, PDH/PDL).',
    confirmationConditions: 'Candle closes decisively back inside range with rejection wick >= 40% of range, ideally followed by CHoCH.',
    invalidatingConditions: 'Next candle closes outside the swept extreme wick.',
    commonFalsePositives: 'True high-momentum macro news breakouts (CPI/NFP/FOMC) that pause 1 bar before continuing.',
    entryImplications: 'Highest-weight reversal catalyst in GoldHunterZ & Trade Eyes when aligned with HTF structure.',
    stopLossConsiderations: 'Place stop strictly beyond the sweep wick extreme (H[k] for shorts, L[k] for longs) + spread buffer.',
    historicalTestingProcedure: 'Verify out-of-sample Sharpe & profit factor of sweeps during high-liquidity vs low-liquidity hours.',
  },
  {
    id: 'fvg',
    name: 'Fair Value Gap (Imbalance)',
    shortCode: 'FVG',
    category: 'Imbalance',
    definition: 'A 3-candle price inefficiency where aggressive displacement leaves an unfilled gap between candle 1 and candle 3 wicks.',
    mathRule: 'Bullish FVG: L[i] - H[i-2] > 0.2× ATR. Bearish FVG: L[i-2] - H[i] > 0.2× ATR. Midpoint (CE) = (gapLow + gapHigh)/2.',
    requiredConditions: 'Three consecutive closed candles with impulsive middle candle [i-1].',
    confirmationConditions: 'Gap remains unmitigated (no subsequent wick reaching 50% midpoint) and aligns with BOS/CHoCH.',
    invalidatingConditions: 'Full candle body close completely through the far boundary of the FVG (converts to Inverse FVG).',
    commonFalsePositives: 'Micro gaps < 0.2× ATR, weekend opening gaps, or low-liquidity rollover prints.',
    entryImplications: 'High-precision retest entry zone (BUY/SELL ON RETEST near 50% consequent encroachment midpoint).',
    stopLossConsiderations: 'Beyond the far edge of the FVG plus 0.5–0.8× ATR or behind the adjacent Order Block.',
    historicalTestingProcedure: 'Backtest midpoint limit fills vs market entry after displacement over 3 walk-forward folds.',
  },
  {
    id: 'ifvg',
    name: 'Inverse Fair Value Gap',
    shortCode: 'IFVG',
    category: 'Imbalance',
    definition: 'A failed Fair Value Gap that price closes decisively through, flipping its role from support to resistance (or vice versa).',
    mathRule: 'Bearish IFVG: prior Bullish FVG with subsequent close[k] < gapLow (not reclaimed). Bullish IFVG: prior Bearish FVG with close[k] > gapHigh.',
    requiredConditions: 'Valid historical FVG (>= 0.2× ATR) within lookback followed by decisive opposing body close.',
    confirmationConditions: 'Retest of the inverted gap zone accompanied by rejection wick or lower-TF momentum shift.',
    invalidatingConditions: 'Candle closes back completely through the opposite side of the original gap.',
    commonFalsePositives: 'Choppy sideways ranges where price saws back and forth across micro gaps repeatedly.',
    entryImplications: 'Confirms trapped counterparties; supports continuation retest entries in the new inverted direction.',
    stopLossConsiderations: 'Beyond the opposing boundary of the IFVG plus ATR cushion.',
    historicalTestingProcedure: 'Validated via automated quantitative unit test test_inverse_fvg_detection and OOS regime testing.',
  },
  {
    id: 'order_block',
    name: 'Order Block',
    shortCode: 'OB',
    category: 'Institutional Zones',
    definition: 'The final opposing-color candle immediately preceding an institutional displacement impulse (>= 1.35× ATR).',
    mathRule: 'Bullish OB: close[i] < open[i] AND (close[i+1] - open[i+1]) >= 1.35× ATR; zone = [low[i], open[i]]. Bearish OB symmetric.',
    requiredConditions: 'Clear impulsive follow-through breaking structure or leaving an FVG.',
    confirmationConditions: 'Zone remains unmitigated (no close past zoneLow/zoneHigh) and sits inside discount (bull) or premium (bear).',
    invalidatingConditions: 'Full candle body close beyond the distal edge of the OB (may flip into a Breaker Block).',
    commonFalsePositives: 'Every random down-candle in a choppy range without displacement >= 1.35× ATR or BOS.',
    entryImplications: 'Institutional retest limit zone; mean threshold = (zoneLow + zoneHigh)/2.',
    stopLossConsiderations: 'Distal OB edge plus 0.45–0.65× ATR to survive exact-edge liquidity tags.',
    historicalTestingProcedure: 'Measure fill rate, win rate, and expectancy of unmitigated vs already-touched OBs out-of-sample.',
  },
  {
    id: 'breaker_block',
    name: 'Breaker Block',
    shortCode: 'BB-SMC',
    category: 'Institutional Zones',
    definition: 'A failed Order Block formed right before a liquidity sweep that is subsequently broken through, flipping polarity into an opposing institutional zone.',
    mathRule: 'Mitigated Bullish OB with prior BSL sweep AND close < zoneLow → Bearish Breaker. Mitigated Bearish OB with prior SSL sweep AND close > zoneHigh → Bullish Breaker.',
    requiredConditions: 'Liquidity sweep of prior high/low followed by strong opposing break through the original OB.',
    confirmationConditions: 'Price retraces back into [zoneLow, zoneHigh] and prints rejection candle in the new direction.',
    invalidatingConditions: 'Clean close back through the distal edge of the breaker zone.',
    commonFalsePositives: 'Failed OBs during news spikes lacking genuine prior sweep structure.',
    entryImplications: 'Strong mitigation/reversal retest zone when fresh OBs are too far away for entry.',
    stopLossConsiderations: 'Outside the breaker range plus 0.5× ATR.',
    historicalTestingProcedure: 'Track breaker retest performance separately from virgin OB retests across regimes.',
  },
  {
    id: 'mitigation_block',
    name: 'Mitigation Block',
    shortCode: 'MB',
    category: 'Institutional Zones',
    definition: 'A failed swing Order Block broken by a structure shift WITHOUT a prior liquidity sweep (failure swing).',
    mathRule: 'Mitigated OB broken decisively (close outside zone) with NO preceding swept external pool in same leg.',
    requiredConditions: 'Failure swing (lower high in bearish reversal, higher low in bullish reversal) breaking origin candle.',
    confirmationConditions: 'Retest of failed block coinciding with EMA 20/50 or Fibonacci 50–61.8% retracement.',
    invalidatingConditions: 'Close back past the distal boundary of the mitigation block.',
    commonFalsePositives: 'Low-momentum drift across minor candles inside RANGING_LOW_VOL regimes.',
    entryImplications: 'Allows institutional counterparties trapped at the failed swing to exit near breakeven, fueling continuation.',
    stopLossConsiderations: 'Above the failure-swing high (bearish) or below failure-swing low (bullish).',
    historicalTestingProcedure: 'Compare expectancy of Mitigation Blocks vs Breaker Blocks on 15m/1H/4H historical datasets.',
  },
  {
    id: 'displacement',
    name: 'Displacement',
    shortCode: 'DISP',
    category: 'Imbalance',
    definition: 'High-conviction energetic price expansion showing unambiguous institutional order-flow dominance.',
    mathRule: '|close - open| >= 1.35× ATR(14) AND body/range >= 0.65 AND close in top 25% (bullish) or bottom 25% (bearish) of bar range.',
    requiredConditions: 'Elevated impulse relative to recent 14-bar Wilder ATR.',
    confirmationConditions: 'Leaves an FVG and/or breaks a confirmed swing high/low.',
    invalidatingConditions: 'Immediate opposing engulfing candle erasing > 100% of the displacement body.',
    commonFalsePositives: 'Exhaustion climax candles late in an overextended move (RSI > 78 or < 22) into HTF S/R.',
    entryImplications: 'Do not blindly chase peak displacement — wait for pullback into FVG/OB unless verified early breakout.',
    stopLossConsiderations: 'Never tighter than 0.75× ATR during volatility expansion.',
    historicalTestingProcedure: 'Compare breakout follow-through with displacement >= 1.35× ATR vs weak closes < 0.8× ATR.',
  },
  {
    id: 'premium_discount',
    name: 'Premium & Discount',
    shortCode: 'P/D',
    category: 'Range & Pricing',
    definition: 'Relative valuation of current price inside the active dealing range: > 60% = Premium (expensive), < 40% = Discount (cheap), 40–60% = Equilibrium.',
    mathRule: 'pctInRange = ((close - rangeLow) / (rangeHigh - rangeLow)) × 100 over active 50-bar dealing range.',
    requiredConditions: 'Valid dealing range where rangeHigh > rangeLow.',
    confirmationConditions: 'Long setups execute in Discount (<= 40–50%); Short setups execute in Premium (>= 50–60%).',
    invalidatingConditions: 'Break beyond rangeHigh or rangeLow resets the dealing range.',
    commonFalsePositives: 'Shorting strictly because price is in Premium during a parabolic ADX > 35 breakout.',
    entryImplications: 'Filters poor R:R entries (prevents buying the top of a range or selling the bottom).',
    stopLossConsiderations: 'Discount longs enjoy tighter distance to rangeLow stop and wider distance to rangeHigh target.',
    historicalTestingProcedure: 'Evaluate long win rate & avg R:R conditioned on entry pctInRange <= 40% vs >= 60%.',
  },
  {
    id: 'dealing_range',
    name: 'Dealing Range & OTE',
    shortCode: 'DR',
    category: 'Range & Pricing',
    definition: 'The active institutional price bracket defined by external swing low and swing high, including Equilibrium (50%) and Optimal Trade Entry (61.8%–78.6%).',
    mathRule: 'Eq = low + 0.5×(high-low); Bull OTE = [high - 0.786×span, high - 0.618×span]; Bear OTE = [low + 0.618×span, low + 0.786×span].',
    requiredConditions: 'Identifiable external swing extremes spanning >= 3× ATR.',
    confirmationConditions: 'Confluence between OTE pocket and an unmitigated OB or FVG.',
    invalidatingConditions: 'External range break establishing a new macro dealing range.',
    commonFalsePositives: 'Arbitrary fixed window ranges ignoring true structural break.',
    entryImplications: 'Provides structured BUY/SELL ON RETEST pricing bands with mathematically favorable R:R.',
    stopLossConsiderations: 'Below dealing-range low (bullish) or above dealing-range high (bearish) + buffer.',
    historicalTestingProcedure: 'Verified via automated unit test test_dealing_range_ote_ordering and OOS retest tests.',
  },
  {
    id: 'inducement',
    name: 'Inducement',
    shortCode: 'IDM',
    category: 'Liquidity',
    definition: 'An internal minor swing high/low resting directly in front of a higher-probability Order Block, engineered to lure early entries before sweeping into the real OB.',
    mathRule: 'Bullish IDM: internal swing low SL[m] with index > bullOB.index AND bullOB.zoneHigh < SL[m].price < close. Bearish IDM symmetric.',
    requiredConditions: 'Active unmitigated OB plus an intervening minor pullback swing between OB and spot price.',
    confirmationConditions: 'Sweep of the IDM level immediately followed by tap into the deeper OB and rejection.',
    invalidatingConditions: 'Full close through the deeper OB itself.',
    commonFalsePositives: 'Treating strong trends that never pull back to IDM as invalid forever.',
    entryImplications: 'Encourages patience: WAIT FOR CONFIRMATION when unswept IDM sits right below a premature long.',
    stopLossConsiderations: 'Avoid setting stops right at the IDM swing — place below the protected deeper OB.',
    historicalTestingProcedure: 'Compare OB bounce rate when an internal IDM was swept beforehand vs untouched.',
  },
];

// ── PART 3B: PRICE ACTION (11 MANDATORY PATTERNS EVALUATED IN CONTEXT) ──
export const PRICE_ACTION_SPECS: PriceActionSpec[] = [
  { id: 'bull_engulfing', name: 'Bullish Engulfing', bias: 'BULLISH', mathRule: 'close[0] > open[1] AND open[0] <= close[1] AND body[0] > 1.05× body[1] (prior bearish bar)', contextRequirement: 'Valid near demand, support, EMA 20/50 pullback, or after SSL sweep — not inside mid-range chop.', invalidation: 'Close below engulfing candle low.' },
  { id: 'bear_engulfing', name: 'Bearish Engulfing', bias: 'BEARISH', mathRule: 'close[0] < open[1] AND open[0] >= close[1] AND body[0] > 1.05× body[1] (prior bullish bar)', contextRequirement: 'Valid near supply, resistance, PDH/PWH, or after BSL sweep in premium.', invalidation: 'Close above engulfing candle high.' },
  { id: 'pin_bar', name: 'Pin Bar (Hammer / Shooting Star)', bias: 'CONTEXTUAL', mathRule: 'Dominant wick >= 2.0× body, opposing wick <= 25% of range, total range >= 0.5× ATR(14)', contextRequirement: 'Requires structural level rejection (S/R, Fib 61.8%, OB, Bollinger outer band).', invalidation: 'Full close past the rejection wick tip.' },
  { id: 'rejection_candle', name: 'Rejection Candle', bias: 'CONTEXTUAL', mathRule: 'Upper or lower wick >= 45% of total bar range with opposing wick <= 25%', contextRequirement: 'Weighted heavily in GoldHunterZ when occurring across PDH/PDL or session liquidity sweeps.', invalidation: 'Subsequent close absorbing > 100% of wick.' },
  { id: 'inside_bar', name: 'Inside Bar', bias: 'CONTEXTUAL', mathRule: 'high[0] < high[1] AND low[0] > low[1]', contextRequirement: 'Signals short-term volatility compression; wait for breakout close beyond mother bar range.', invalidation: 'False break whipsawing both sides of mother bar.' },
  { id: 'outside_bar', name: 'Outside Bar', bias: 'CONTEXTUAL', mathRule: 'high[0] > high[1] AND low[0] < low[1] AND range[0] >= 0.7× ATR(14)', contextRequirement: 'Shows two-sided liquidity sweep followed by directional resolution toward close.', invalidation: 'Close back past the opposing extreme of the outside bar.' },
  { id: 'momentum_candle', name: 'Momentum / Displacement Candle', bias: 'CONTEXTUAL', mathRule: 'body[0] >= 1.25× ATR(14) AND body/range >= 0.65 (Marubozu >= 0.80)', contextRequirement: 'Confirms breakout authenticity when exiting squeeze; avoid entering late at RSI extremes.', invalidation: 'Opposing close reclaiming 100% of body.' },
  { id: 'consolidation', name: 'Consolidation Box', bias: 'CONTEXTUAL', mathRule: 'Bollinger bandwidth in bottom 20% of 60 bars AND 20-bar Donchian width <= 4.5× ATR', contextRequirement: 'Triggers NO TRADE / WAIT FOR CONFIRMATION inside the box; watch for expansion release.', invalidation: 'Sustained close outside box edge with range >= 1.2× ATR.' },
  { id: 'breakout_candle', name: 'Breakout Candle', bias: 'CONTEXTUAL', mathRule: 'close[0] > max(high[-21:-1]) (bull) OR close[0] < min(low[-21:-1]) (bear)', contextRequirement: 'Must close decisively outside level (not wick-only) with expanding momentum.', invalidation: 'Re-entry close back inside prior Donchian channel.' },
  { id: 'retest_candle', name: 'Retest Candle', bias: 'CONTEXTUAL', mathRule: 'Prior 1–3 bar close beyond Donchian level + current wick returns within 0.25× ATR of level + close holds outside', contextRequirement: 'Primary trigger for BUY ON RETEST / SELL ON RETEST precision entries.', invalidation: 'Close back inside broken structure.' },
  { id: 'failed_breakout', name: 'Failed Breakout (Fakeout)', bias: 'CONTEXTUAL', mathRule: 'high[0] > donchianHigh20 AND close[0] <= donchianHigh20 (or symmetric low breach + close inside)', contextRequirement: 'Explicitly blocks breakout chasing and flags potential liquidity-sweep reversal.', invalidation: 'Next candle forcefully closes outside the fakeout wick.' },
];

export const TREND_INDICATORS_SPEC = [
  { name: 'EMA 20', role: 'Short-term dynamic momentum & pullback anchor', formula: 'EMA_t = α·C_t + (1-α)·EMA_{t-1}, α = 2/21' },
  { name: 'EMA 50', role: 'Intermediate swing structure & trend bias divider', formula: 'α = 2/51, seeded with SMA(50)' },
  { name: 'EMA 100', role: 'Medium-term institutional mean-reversion reference', formula: 'α = 2/101, seeded with SMA(100)' },
  { name: 'EMA 200', role: 'Macro secular trend filter (bullish above / bearish below)', formula: 'α = 2/201, seeded with SMA(200)' },
  { name: 'SMA 20 / 50 / 200', role: 'Equal-weighted benchmark averages & BB centerline', formula: '(1/N) · Σ C_{t-i}' },
  { name: 'RSI (14, Wilder)', role: 'Momentum oscillator & swing divergence detector', formula: '100 - 100 / (1 + AvgGain / AvgLoss), Wilder smoothing' },
  { name: 'MACD (12, 26, 9)', role: 'Trend velocity, histogram expansion & signal crossovers', formula: 'Line = EMA12 - EMA26; Signal = EMA9(Line); Hist = Line - Signal' },
  { name: 'ADX (14, +DI / -DI)', role: 'Trend strength gate (filters choppy < 17–18 markets)', formula: 'Wilder-smoothed DX = 100 · |+DI - -DI| / (+DI + -DI)' },
  { name: 'ATR (14, Wilder)', role: 'Volatility sizing, stop-loss buffer, displacement & percentile rank', formula: 'TR = max(H-L, |H-C_{-1}|, |L-C_{-1}|); Wilder smooth' },
  { name: 'Bollinger Bands (20, 2σ)', role: 'Volatility envelope, %B position & 20th-percentile squeeze', formula: 'SMA20 ± 2 · σ_pop(20)' },
  { name: 'Session VWAP', role: 'Volume-weighted fair value (strictly gated on verified non-zero volume)', formula: 'Σ(TypicalPrice · Vol) / Σ(Vol) per UTC session' },
];

export const SR_METHODS_SPEC = [
  'Swing-based support (fractal L=3/R=3 pivot lows)',
  'Swing-based resistance (fractal L=3/R=3 pivot highs)',
  'Supply zones (displacement bearish origin Order Blocks)',
  'Demand zones (displacement bullish origin Order Blocks)',
  'Dynamic support (rising EMA 20 / 50 / 100 / 200 below price)',
  'Dynamic resistance (falling EMA 20 / 50 / 100 / 200 above price)',
  'Previous-day high & low (PDH / PDL — UTC daily anchor)',
  'Previous-week high & low (PWH / PWL — weekly institutional anchor)',
  'Multiple-touch zones (clustered within 0.35× ATR, ranked by touch count)',
  'Breakout & retest role-reversal zones (polarity flip verification)',
];

export const BREAKOUT_RETEST_CRITERIA = [
  { step: 1, title: 'Meaningful Level', rule: '20-bar Donchian extreme, multi-touch S/R cluster, PDH/PDL, or PWH/PWL (not random noise).' },
  { step: 2, title: 'Confirmed Breakout Condition', rule: 'Price pushes decisively beyond the level with range expansion ratio >= 1.0× ATR.' },
  { step: 3, title: 'Appropriate Candle Closure', rule: 'Full body close strictly beyond the level (wick-only breach is labeled FAILED BREAKOUT).' },
  { step: 4, title: 'Momentum Evaluation', rule: 'MACD histogram expanding in breakout direction; ADX >= 18 or exiting Bollinger squeeze.' },
  { step: 5, title: 'Retest Identification', rule: 'Within 1–4 bars post-breakout, price returns within 0.25× ATR of the broken level.' },
  { step: 6, title: 'Rejection or Acceptance Confirmation', rule: 'Retest candle holds/closes outside level with rejection wick or engulfing confirmation.' },
  { step: 7, title: 'Entry Calculation', rule: 'Theoretical zone centered at broken level; executable entry adds spread + slippage.' },
  { step: 8, title: 'Invalidation Calculation', rule: 'Close decisively back inside broken range beyond stop buffer (0.35–0.55× ATR).' },
];

export const FIBONACCI_RATIOS_SPEC = [
  { ratio: '23.6%', type: 'Retracement', role: 'Shallow pullback inside strong parabolic momentum legs (ADX > 30).' },
  { ratio: '38.2%', type: 'Retracement', role: 'Standard shallow-to-moderate trend continuation zone (often aligns with EMA 20).' },
  { ratio: '50.0%', type: 'Equilibrium', role: 'Dealing-range midpoint dividing Premium (>50%) and Discount (<50%).' },
  { ratio: '61.8%', type: 'Retracement (Golden Ratio)', role: 'Upper bound of Optimal Trade Entry (OTE); high confluence with OB/FVG.' },
  { ratio: '78.6%', type: 'Retracement (Deep OTE)', role: 'Final deep discount/premium zone prior to full swing invalidation.' },
  { ratio: '127.2%', type: 'Extension', role: 'Conservative measured-move target beyond swing extreme (TP1/TP2 anchor).' },
  { ratio: '161.8%', type: 'Extension', role: 'Primary institutional expansion projection target (TP2/TP3 anchor).' },
];

export const MARKET_REGIME_SPECS: Array<{
  id: DetailedMarketRegime;
  label: string;
  rule: string;
  guidance: string;
}> = [
  { id: 'TRENDING_BULLISH', label: 'Trending Bullish', rule: 'ADX(14) >= 23 AND trend == BULLISH (HH/HL or bullish EMA stack + positive slope)', guidance: 'Favor BUY NOW / BUY ON RETEST pullbacks in discount; avoid counter-trend shorts.' },
  { id: 'TRENDING_BEARISH', label: 'Trending Bearish', rule: 'ADX(14) >= 23 AND trend == BEARISH (LH/LL or bearish EMA stack + negative slope)', guidance: 'Favor SELL NOW / SELL ON RETEST rallies into premium; avoid catching falling knives.' },
  { id: 'SIDEWAYS', label: 'Sideways / Range-Bound', rule: 'ADX(14) < 18 without extreme volatility expansion', guidance: 'Disable trend-chasing breakouts; prefer NO TRADE or strict liquidity-sweep fades at range edges.' },
  { id: 'HIGH_VOLATILITY', label: 'High Volatility', rule: 'ATR(14) percentile rank >= 72nd (EXTREME >= 92nd)', guidance: 'Widen stops proportionally to ATR, reduce position size, dampen net conviction.' },
  { id: 'LOW_VOLATILITY', label: 'Low Volatility', rule: 'ATR(14) percentile rank < 25th with ADX < 18', guidance: 'Tight noise compresses R:R after spreads; stand aside (NO TRADE) until expansion.' },
  { id: 'VOLATILITY_EXPANSION', label: 'Volatility Expansion', rule: 'ATR(14) >= 1.18× ATR(5 bars prior) during high-percentile move', guidance: 'Active breakout or macro news impulse — guard against wide slippage and wait for retest.' },
  { id: 'VOLATILITY_CONTRACTION', label: 'Volatility Contraction', rule: 'ATR(14) <= 0.85× ATR(5 bars prior) OR Bollinger bandwidth in bottom 20%', guidance: 'Coiling energy ahead of directional break — WAIT FOR CONFIRMATION outside range.' },
  { id: 'UNCERTAIN_TRANSITIONING', label: 'Uncertain / Transitioning', rule: '18 <= ADX < 23 or conflicting swing sequence vs EMA alignment', guidance: 'Demand higher multi-timeframe confirmation and smaller size or hold NO TRADE.' },
];

// ── PART 4: SIX 15-LESSON OPERATIONAL STRATEGY CURRICULA ──
function make15Lessons(cfg: {
  concept: string;
  math: string;
  chartAppearance: string;
  bullish: string;
  bearish: string;
  invalid: string;
  entry: string;
  sl: string;
  tp: string;
  risk: string;
  historicalExample: string;
  unitTest: string;
  oosProtocol: string;
  outcomeRecording: string;
  updateRule: string;
}): StrategyLesson[] {
  return [
    { lessonNumber: 1, title: 'Concept & Theoretical Premise', content: cfg.concept },
    { lessonNumber: 2, title: 'Mathematical Identification Process', content: cfg.math },
    { lessonNumber: 3, title: 'Real Price Chart Appearance', content: cfg.chartAppearance },
    { lessonNumber: 4, title: 'Bullish Applications', content: cfg.bullish },
    { lessonNumber: 5, title: 'Bearish Applications', content: cfg.bearish },
    { lessonNumber: 6, title: 'Invalid Setups & Common Traps', content: cfg.invalid },
    { lessonNumber: 7, title: 'Entry Conditions & Precision Triggers', content: cfg.entry },
    { lessonNumber: 8, title: 'Stop-Loss Placement', content: cfg.sl },
    { lessonNumber: 9, title: 'Take-Profit Selection', content: cfg.tp },
    { lessonNumber: 10, title: 'Risk & Position Management', content: cfg.risk },
    { lessonNumber: 11, title: 'Illustrative Historical Example (Non-Proof)', content: `${cfg.historicalExample} [Educational only — NOT evidence of future profitability.]` },
    { lessonNumber: 12, title: 'Automated Test Cases', content: cfg.unitTest },
    { lessonNumber: 13, title: 'Out-of-Sample Testing Protocol', content: cfg.oosProtocol },
    { lessonNumber: 14, title: 'Outcome Recording (Wins & Losses)', content: cfg.outcomeRecording },
    { lessonNumber: 15, title: 'Updating Verified Performance Estimates', content: cfg.updateRule },
  ];
}

export const STRATEGY_CURRICULA: StrategyCurriculum[] = [
  {
    id: 'smc_liquidity_sweep',
    name: 'SMC Liquidity Sweep + OB / FVG Retest',
    primaryEngineId: 'gold_hunterz',
    primaryEngineName: 'GoldHunterZ Engine',
    methodologyCategory: 'Smart Money Concepts & Session Liquidity',
    preferredTimeframes: ['1d', '4h', '1h', '15m', '5m'],
    defaultHierarchyId: 'gold_hunterz_smc',
    automatedUnitTestName: 'test_inverse_fvg_detection + test_dealing_range_ote_ordering',
    publicMethodologyNote: 'Independently engineered from public institutional Smart Money Concepts & session-liquidity literature; not derived from any private proprietary source code.',
    lessons: make15Lessons({
      concept: 'Large participants require resting counterparty orders (stops above highs / below lows) to fill institutional inventory. A sweep clears those stops, then displacement confirms true directional intent.',
      math: 'SSL sweep: L[k] < pool.level AND C[k] > pool.level within 5 bars. BOS/CHoCH: C[i] > SH[-1] (bull) or C[i] < SL[-1] (bear). FVG: L[i] - H[i-2] > 0.2×ATR. OB impulse: |C-O| >= 1.35×ATR.',
      chartAppearance: 'A long wick puncturing equal highs/lows or PDH/PDL during London/NY open, snapping back inside the level, followed by an energetic displacement candle leaving a visible 3-bar gap (FVG).',
      bullish: 'In HTF bullish or discount (< 40% dealing range), price sweeps SSL/EQL/PDL, prints lower rejection wick (>= 45%), breaks minor swing high (CHoCH), and returns into the unmitigated bullish OB or FVG midpoint.',
      bearish: 'In HTF bearish or premium (> 60% dealing range), price sweeps BSL/EQH/PDH, leaves upper wick rejection, triggers bearish CHoCH, and retests the bearish OB/FVG or bearish IFVG.',
      invalid: 'Asian off-hours low-liquidity whipsaw; wickless macro CPI/NFP impulse continuing straight through pool; sweeping SSL when Daily & 4H are in strong ADX > 32 downtrend without CHoCH.',
      entry: 'Prefer BUY ON RETEST / SELL ON RETEST at the FVG midpoint (50% CE) or OB mean threshold. Add estimated spread & slippage to distinguish executable broker fill from theoretical chart line.',
      sl: 'Beyond distal OB edge minus/plus 0.55× ATR (or beyond the liquidity sweep wick extreme) plus typical instrument spread.',
      tp: 'TP1 at 1.5R (partial / nearest internal liquidity), TP2 at 2.5R (opposing dealing-range pool or PDH/PDL), TP3 at 3.5R (external weekly pool).',
      risk: 'Default 0.5% account equity risk per trade. Never increase risk after a loss. Skip if XAUUSD + XAGUSD combined correlated exposure exceeds guardrail.',
      historicalExample: 'Example: During a 12:30–14:00 UTC London/NY overlap on XAUUSD 15m, spot sweeps prior session low by 0.6× ATR, closes back above with a 58% lower wick, then prints a 1.8× ATR bullish bar creating an unmitigated FVG.',
      unitTest: 'Verified in TypeScript quantitative test suite (src/server/quantIndicators.test.ts): test_swings_non_repainting_boundary, test_inverse_fvg_detection, test_dealing_range_ote_ordering, test_pdh_pdl_and_pwh_pwl.',
      oosProtocol: 'Run 3-fold strictly causal walk-forward backtest (60% IS / 40% OOS) with spread, commission, slippage & conservative intrabar SL-before-TP simulation. Requires >= 30 OOS trades and PF >= 1.25.',
      outcomeRecording: 'Every generated signal writes an immutable row in PostgreSQL signals table with tradeDecision, entry, SL, TP1-3, MFE/MAE in R, and outcome (TP/SL/EXPIRED). Losing runs are NEVER deleted.',
      updateRule: 'Once >= 15 verified OOS trades exist for an (engine, symbol, timeframe) tuple, empirical win rate replaces "Uncalibrated" and mildly scales consensus weight within [0.6, 1.4].',
    }),
  },
  {
    id: 'early_entry_breakout_retest',
    name: 'Early-Entry Momentum & Breakout-Retest',
    primaryEngineId: 'minute_fx',
    primaryEngineName: 'Minute FX Engine',
    methodologyCategory: 'Momentum, EMA Reclaim & Donchian Breakout/Retest',
    preferredTimeframes: ['4h', '1h', '15m', '5m', '1m'],
    defaultHierarchyId: 'minute_fx_scalp',
    automatedUnitTestName: 'test_failed_bull_breakout_detection + test_ema_exact',
    publicMethodologyNote: 'Independent public technical-analysis implementation of intraday EMA crossover, RSI divergence, ADX chop gating, and Donchian breakout/retest rules.',
    lessons: make15Lessons({
      concept: 'Captures directional expansion exiting consolidation or early trend reclaims while filtering out low-ADX chop and chasing overextended candles.',
      math: 'EMA9/EMA20 crossover; Donchian20 = max(H[-21:-1]) / min(L[-21:-1]) strictly excluding current bar; ADX(14) >= 17 gate; failed breakout flag when H[0] > DonHi AND C[0] <= DonHi.',
      chartAppearance: 'Price compresses near EMA 20, closes cleanly above the 20-bar channel with expanding MACD histogram, pulls back gently toward the broken edge without closing back inside, then resumes.',
      bullish: 'HTF not bearish, bullish structure or EMA9 > EMA20 cross, clean Donchian close above high (or bullish retest), RSI between 50 and 72, MACD histogram rising.',
      bearish: 'HTF not bullish, bearish EMA9 < EMA20 cross, clean close below 20-bar low (or bearish retest), RSI between 28 and 50, MACD histogram falling.',
      invalid: 'ADX < 17 with no breakout (NO TRADE); wick-only FAILED_BULL_BREAKOUT / FAILED_BEAR_BREAKOUT; RSI > 75 chasing longs or < 25 chasing shorts; extreme ATR spike > 92nd percentile.',
      entry: 'BUY NOW / SELL NOW when distance from EMA20 <= 1.15× ATR and candle closed beyond level; switches automatically to BUY ON RETEST / SELL ON RETEST when extended > 1.15× ATR.',
      sl: 'Below nearest clustered support minus 0.35× ATR (bounded between 0.85× and 2.4× ATR), fallback 1.45–1.5× ATR.',
      tp: 'Scaled targets at 1.5R (TP1), 2.5R (TP2), and 3.5R (TP3), adjusted for opposing S/R clearance.',
      risk: 'Strict 0.5% default risk; halt after 3 consecutive losses or 2% daily drawdown limit.',
      historicalExample: 'Example: On EUR/USD 15m following European open, price exits a 4-hour tight compression closing 0.9× ATR above 20-bar high with ADX lifting from 15 to 22; next candle wicks down to the breakout line and closes green.',
      unitTest: 'Verified in TypeScript quantitative test suite: test_ema_exact, test_macd_identity, test_adx_trending_vs_flat, test_failed_bull_breakout_detection.',
      oosProtocol: 'Test across multiple FX majors, minors & crypto 15m/1h windows with realistic spread (0.8–2.4 pips FX; 5–15 USD BTC) and 0.4-pip slippage.',
      outcomeRecording: 'Persist all BUY NOW, BUY ON RETEST, WAIT FOR CONFIRMATION, and NO TRADE decisions in the immutable database and run forward-bar MFE/MAE audits.',
      updateRule: 'Update historical probability only after >= 15 OOS trades; inspect regime breakdown to see if strategy bleeds in SIDEWAYS/LOW_VOLATILITY.',
    }),
  },
  {
    id: 'twelve_factor_scorecard',
    name: '12-Factor Quantitative Confluence Model',
    primaryEngineId: 'signals_trading',
    primaryEngineName: 'SignalsTrading 12-Factor Engine',
    methodologyCategory: 'Multi-Factor Weighted Quantitative Scoring',
    preferredTimeframes: ['1d', '4h', '1h', '15m'],
    defaultHierarchyId: 'signals_trading_balanced',
    automatedUnitTestName: 'test_full_snapshot_integrity + test_rsi_bounds_and_monotonic',
    publicMethodologyNote: 'Independent transparent linear-weighted 12-factor model where every factor displays its exact raw metric, threshold rule, vote, and weight contribution.',
    lessons: make15Lessons({
      concept: 'Eliminates single-indicator bias by scoring 12 orthogonal & semi-orthogonal technical dimensions and requiring broad consensus before emitting an actionable decision.',
      math: 'Score = round((Σ w_i · s_i / Σ w_i) × 100), s_i ∈ [-1, +1]. Requires |Score| >= 32, aligned factor count >= 6/12, and ADX(14) >= 16.',
      chartAppearance: 'Clean visual alignment: price above stacked EMAs, healthy mid-band RSI (55–70), positive MACD, clean S/R room (>= 1.8R to opposing zone), and higher-timeframe agreement.',
      bullish: 'At least 6 of 12 factors voting BULLISH, weighted score >= +32, no immediate major resistance blocking < 1.2R clearance, ADX >= 16.',
      bearish: 'At least 6 of 12 factors voting BEARISH, weighted score <= -32, clear room to support below, ADX >= 16.',
      invalid: 'Split scorecard (e.g. 4 Bull / 4 Bear / 4 Neutral), strong counter-trend score blocked by opposing S/R < 1.2R away, or dead ADX < 16 range.',
      entry: 'BUY/SELL NOW when score >= ±38 and >= 7 factors agree; BUY/SELL ON RETEST when extended; WAIT FOR CONFIRMATION when score is between ±18 and ±31.',
      sl: 'Structural S/R stop buffer (1.45× ATR baseline, clamped by swing protection).',
      tp: 'TP1 = 1.5R, TP2 = 2.5R, TP3 = 3.5R — audited directly against Factor 12 opposing S/R clearance.',
      risk: 'Standard 0.5% risk per trade; never mistake a 9/12 factor score for a 75% win rate (factors share price input correlation).',
      historicalExample: 'Example: On GBP/USD 1H, 8/12 factors align bullish (Trend +1, EMA +1, RSI +0.9, MACD +0.75, Structure +0.9, HTF +1, R:R +0.9) producing net score +58/100.',
      unitTest: 'Verified across all 23 automated indicator & strategy unit tests covering SMA, EMA, RSI, MACD, ATR, ADX, BB, Stochastic, VWAP, Pivots, Fibonacci, Swings, Candles, causality & chop gates.',
      oosProtocol: 'Run walk-forward optimization check keeping factor weights fixed out-of-sample (zero post-hoc curve fitting).',
      outcomeRecording: 'Stores full 12-factor breakdown inside immutable structuredPayload JSONB so every historical signal can be audited factor-by-factor.',
      updateRule: 'Track win rate separately by engine, strategy, asset, timeframe, and detailed market regime in Performance Analytics.',
    }),
  },
  {
    id: 'fib_bollinger_eight_module',
    name: '8-Module Fibonacci, Bollinger & Macro Synthesis',
    primaryEngineId: 'chart_views',
    primaryEngineName: 'ChartViews 8-Module Engine',
    methodologyCategory: 'Visual Technical Modules, Fibonacci & Volatility Envelopes',
    preferredTimeframes: ['1w', '1d', '4h', '1h'],
    defaultHierarchyId: 'swing_position',
    automatedUnitTestName: 'test_fibonacci_exact + test_bollinger_bands_exact',
    publicMethodologyNote: 'Independent 8-module chart-analysis framework supporting both live OHLC feeds and multimodal screenshot inspection (with neutral macro weighting unless verified news wire exists).',
    lessons: make15Lessons({
      concept: 'Combines 8 distinct visual inspection lenses (Price Action, Market Structure, Fibonacci, Bollinger Bands, Liquidity, Macro Context, Bias, Trade Plan) into one auditable checklist.',
      math: 'Fib anchored to 60-bar swing high/low (23.6/38.2/50/61.8/78.6% retracements; 127.2/161.8% extensions). BB(20, 2σ) %B = (C - Lower)/(Upper - Lower); Squeeze = BW <= P20(60).',
      chartAppearance: 'Price retraces into the 38.2%–61.8% golden zone coinciding with the Bollinger middle or lower band after a volatility contraction squeeze.',
      bullish: 'Upswing Fibonacci retracement holding 38.2%–61.8%, %B between 0.62 and 0.96 (or squeeze release up), >= 3/5 technical modules BULLISH, score >= +35.',
      bearish: 'Downswing retracement rejecting 38.2%–61.8%, %B between 0.04 and 0.38, >= 3/5 technical modules BEARISH, score <= -35.',
      invalid: 'Bollinger squeeze with no directional break yet; fabricated macro bias; screenshot older than current live market price (flagged by live-price delta check).',
      entry: 'Retest limit entry during/after BB squeeze; market entry on clean 3+ module alignment.',
      sl: 'Beyond opposing Bollinger band or Fibonacci 78.6% invalidation plus ATR buffer.',
      tp: 'Aligned with 1.5R / 2.5R / 3.5R and cross-checked against Fibonacci 127.2% & 161.8% extensions.',
      risk: '0.5% risk; screenshot uploads automatically cross-check live feed and block false confidence if price drifted > 1%.',
      historicalExample: 'Example: On NAS100 4H, an upswing retraces precisely to the 61.8% Fib retracement and Bollinger midline while Bandwidth compresses into a 20th-percentile squeeze.',
      unitTest: 'Verified via test_fibonacci_exact and test_bollinger_bands_exact in src/server/quantIndicators.test.ts.',
      oosProtocol: 'Causal historical OHLC evaluation on 1H/4H/1D timeframes with spread & slippage deductions.',
      outcomeRecording: 'Both live OHLC runs and uploaded screenshot analyses are logged immutably (screenshots stamped with SHA-256 hash).',
      updateRule: 'Only update probability estimates when OOS trade count reaches >= 15 for the tested instrument and timeframe.',
    }),
  },
  {
    id: 'regime_pattern_recognition',
    name: 'Market Regime & Geometric Pattern Classifier',
    primaryEngineId: 'trenaly',
    primaryEngineName: 'Trenaly Pattern & Regime Engine',
    methodologyCategory: 'Statistical Regression, Regime Classification & Chart Patterns',
    preferredTimeframes: ['1w', '1d', '4h', '1h'],
    defaultHierarchyId: 'swing_position',
    automatedUnitTestName: 'test_linear_regression + test_outside_bar_and_momentum_candle',
    publicMethodologyNote: 'Independent statistical & geometric classifier computing OLS regression slope/R², fractal chart patterns, candlestick setups, and strictly out-of-sample calibrated probabilities.',
    lessons: make15Lessons({
      concept: 'Adapts trading posture to the underlying statistical regime (Trending vs Sideways vs Volatility Expansion/Contraction) before validating geometric patterns.',
      math: '30-bar OLS regression slope (%/bar) and R² ∈ [0,1]; fractal vertex comparison for Double Top/Bottom, Ascending/Descending/Symmetrical Triangles & Channels.',
      chartAppearance: 'Ordered swing peaks & troughs forming clean channels or compressing triangles, backed by smooth regression slope (R² >= 0.45) and confirming engulfing/outside/star candles.',
      bullish: 'Classified BULLISH (score >= +36, ADX >= 18) with ascending channel/triangle or double bottom + bullish momentum.',
      bearish: 'Classified BEARISH (score <= -36, ADX >= 18) with descending channel/triangle or double top + bearish momentum.',
      invalid: 'Classified SIDEWAYS (ADX < 18 or |score| < 25); R² near 0 indicating random walk noise.',
      entry: 'BUY ON RETEST / SELL ON RETEST toward the dynamic regression/EMA20 pullback line after pattern confirmation.',
      sl: 'Outside the opposing pattern boundary / swing vertex plus ATR buffer.',
      tp: '1.5R / 2.5R / 3.5R scaled targets proportional to pattern height and volatility.',
      risk: 'Withholds directional probability completely (shows Uncalibrated) when OOS n < 15 — never fabricates AI percentages.',
      historicalExample: 'Example: On BTC/USD 1D, R² hits 0.68 with an ascending triangle pressing against flat resistance and ADX at 27.',
      unitTest: 'Verified via test_linear_regression, test_candlestick_engulfing_and_pin, and test_outside_bar_and_momentum_candle.',
      oosProtocol: 'Strict Brier-score and walk-forward OOS win-rate calibration check separating IN_SAMPLE from OUT_OF_SAMPLE.',
      outcomeRecording: 'Immutable ledger records marketRegime + detailedRegime tags on every signal for regime-by-regime audits.',
      updateRule: 'Recalibrate probabilities strictly after accumulating >= 15 closed out-of-sample trades per regime/timeframe.',
    }),
  },
  {
    id: 'institutional_cv_smc_zones',
    name: 'Computer-Vision & Deep Institutional SMC Mapping',
    primaryEngineId: 'trade_eyes',
    primaryEngineName: 'Trade Eyes CV & SMC Engine',
    methodologyCategory: 'Institutional OB/Breaker/Mitigation/IFVG & CV Overlay Extraction',
    preferredTimeframes: ['4h', '1h', '15m', '5m'],
    defaultHierarchyId: 'gold_hunterz_smc',
    automatedUnitTestName: 'test_inverse_fvg_detection + test_swings_non_repainting_boundary',
    publicMethodologyNote: 'Independent SMC zone-extraction engine combining causal TypeScript institutional block detection with multimodal Gemini Vision bounding-box overlay generation on uploaded screenshots.',
    lessons: make15Lessons({
      concept: 'Maps the full institutional footprint — Order Blocks, Breaker Blocks, Mitigation Blocks, FVGs, Inverse FVGs, Inducement, and liquidity pools — on both live OHLC feeds and uploaded screenshots.',
      math: 'Unmitigated OB imbalance, Breaker (swept failed OB), Mitigation (unswept failed OB), IFVG (inverted 3-bar gap), Inducement (internal swing ahead of OB).',
      chartAppearance: 'Distinct stacked supply/demand rectangles, open fair value gaps, and annotated MSS/BOS horizontal lines with normalized SVG bounding boxes on uploaded charts.',
      bullish: 'Bullish CHoCH/BOS + net surplus of open bullish OBs/FVGs/bullish IFVGs + swept SSL or discount pricing.',
      bearish: 'Bearish CHoCH/BOS + net surplus of open bearish OBs/FVGs/bearish IFVGs + swept BSL or premium pricing.',
      invalid: 'Unswept inducement sitting directly beneath a premature long; balanced opposing OB counts; blurry screenshot missing price axis (triggers user clarification request).',
      entry: 'Precision SMC zone limit/retest at OB/FVG/Breaker midpoint once MSS confirms.',
      sl: 'Distal edge of OB/Breaker plus 0.55× ATR.',
      tp: 'Opposing resting liquidity pools aligned with 1.5R / 2.5R / 3.5R risk multiples.',
      risk: 'Note high methodology correlation (ρ = 0.74) with GoldHunterZ — Consensus Engine discounts duplicate SMC votes via Kish N_eff.',
      historicalExample: 'Example: On ETH/USDT 1H, a failed bullish OB after a BSL sweep flips into a Bearish Breaker coinciding with a Bearish IFVG; price retests both and rejects.',
      unitTest: 'Verified via test_inverse_fvg_detection, test_swings_non_repainting_boundary, and image magic-byte validation.',
      oosProtocol: 'Run walk-forward backtests comparing OB-only vs sweep+OB+IFVG confluence with realistic exchange spreads.',
      outcomeRecording: 'Records every live and screenshot-derived SMC zone assessment without erasing losing outcomes.',
      updateRule: 'Refreshes verified profit factor and OOS win rate from persisted PostgreSQL backtest_runs & strategy_lab_runs.',
    }),
  },
];

// ── PART 5: ENGINE STRATEGY PROFILES & PUBLIC METHODOLOGY DISCLOSURES ──
export const ENGINE_STRATEGY_PROFILES: Record<EngineId, EngineStrategyProfile> = {
  minute_fx: {
    engineId: 'minute_fx',
    engineName: 'Minute FX Engine',
    primaryStrategyId: 'early_entry_breakout_retest',
    preferredTimeframes: ['4h', '1h', '15m', '5m', '1m'],
    defaultHierarchyId: 'minute_fx_scalp',
    marketFilters: ['ADX(14) >= 17 (unless active Donchian breakout)', 'Blocks trades against opposing HTF trend', 'Extreme ATR > P92 dampens score × 0.70', 'Blocks wick-only failed breakouts'],
    entryConditions: ['Net model score >= ±38/100', 'EMA 9/20 reclaim, Donchian breakout/retest, or RSI divergence + Stochastic cross', 'Expanding MACD histogram'],
    exitConditions: ['TP1 = 1.5R (partial profit)', 'TP2 = 2.5R (primary target)', 'TP3 = 3.5R (runner)'],
    invalidationRules: ['Full candle close beyond stop-loss', 'EMA 9 recrossing EMA 20 with opposing MACD flip'],
    taughtConcepts: ['Trend Analysis (EMA/MACD/RSI/ADX)', 'Breakout & Retest (8 rules)', 'Failed Breakout Filter', 'Candlestick Momentum'],
    publicMethodologyDisclosure: 'Independently engineered using public intraday momentum, EMA, and Donchian breakout-retest mathematics. Does NOT claim access to any private commercial algorithm.',
  },
  signals_trading: {
    engineId: 'signals_trading',
    engineName: 'SignalsTrading 12-Factor Engine',
    primaryStrategyId: 'twelve_factor_scorecard',
    preferredTimeframes: ['1d', '4h', '1h', '15m'],
    defaultHierarchyId: 'signals_trading_balanced',
    marketFilters: ['ADX(14) >= 16', 'Minimum 6/12 aligned factors', 'Factor 12 R:R clearance penalty when opposing S/R < 1.2R away'],
    entryConditions: ['Weighted normalized score >= ±32/100 across all 12 measurable factors'],
    exitConditions: ['TP1 = 1.5R', 'TP2 = 2.5R', 'TP3 = 3.5R'],
    invalidationRules: ['Close past structural SL', 'Aligned factor count falls below 5/12'],
    taughtConcepts: ['12-Factor Weighted Scorecard', 'Multi-Touch S/R & Dynamic EMAs', 'Liquidity & Premium/Discount', 'HTF Confirmation & R:R'],
    publicMethodologyDisclosure: 'Independently built transparent 12-factor quantitative scorecard using public technical indicators. No private third-party formula claimed.',
  },
  gold_hunterz: {
    engineId: 'gold_hunterz',
    engineName: 'GoldHunterZ Engine',
    primaryStrategyId: 'smc_liquidity_sweep',
    preferredTimeframes: ['1d', '4h', '1h', '15m', '5m'],
    defaultHierarchyId: 'gold_hunterz_smc',
    marketFilters: ['Metals off-hours liquidity throttle (×0.72 during rollover/weekend)', 'US scheduled macro window warning (12:30–14:30 & 18:00–19:30 UTC)', 'Premium/Discount discipline'],
    entryConditions: ['SMC confluence score >= ±34/100', 'Weighted around Liquidity Sweep + BOS/CHoCH + unmitigated OB/FVG/IFVG + rejection wick'],
    exitConditions: ['TP1 = 1.5R', 'TP2 = 2.5R (opposing BSL/SSL target)', 'TP3 = 3.5R'],
    invalidationRules: ['Close past distal OB/demand/supply stop', 'Opposing CHoCH structural break'],
    taughtConcepts: ['All 23 Smart Money Concepts', 'PDH/PDL & Session Overlaps', 'Breaker & Mitigation Blocks', 'Rejection Candles & Displacement'],
    publicMethodologyDisclosure: 'Independently implemented from documented public Smart Money Concepts & precious-metals session liquidity rules. Not affiliated with or reverse-engineered from private signals.',
  },
  chart_views: {
    engineId: 'chart_views',
    engineName: 'ChartViews 8-Module Engine',
    primaryStrategyId: 'fib_bollinger_eight_module',
    preferredTimeframes: ['1w', '1d', '4h', '1h'],
    defaultHierarchyId: 'swing_position',
    marketFilters: ['Module 6 Macro stays NEUTRAL unless verified external wire attached', 'Bollinger squeeze shifts entry style to retest/confirmation'],
    entryConditions: ['At least 3 of 5 directional modules aligned', 'Composite score >= ±35/100 including HTF'],
    exitConditions: ['TP1 = 1.5R', 'TP2 = 2.5R (cross-checked vs Fib 127.2%/161.8%)', 'TP3 = 3.5R'],
    invalidationRules: ['Close beyond SL or reversal across Bollinger 20-SMA midline'],
    taughtConcepts: ['Fibonacci (7 ratios)', 'Bollinger Bands & Squeeze', 'Price Action Context', 'Multimodal Chart Vision'],
    publicMethodologyDisclosure: 'Independently created 8-module technical synthesis for live OHLC & uploaded screenshots using public indicator formulas.',
  },
  trenaly: {
    engineId: 'trenaly',
    engineName: 'Trenaly Pattern & Regime Engine',
    primaryStrategyId: 'regime_pattern_recognition',
    preferredTimeframes: ['1w', '1d', '4h', '1h'],
    defaultHierarchyId: 'swing_position',
    marketFilters: ['Classifies BULLISH / BEARISH / SIDEWAYS; SIDEWAYS forces non-actionable decision', 'ADX(14) >= 18 required for directional regime'],
    entryConditions: ['Directional market class + score >= ±36/100 from regime, chart patterns, candles & OLS R²'],
    exitConditions: ['TP1 = 1.5R', 'TP2 = 2.5R', 'TP3 = 3.5R'],
    invalidationRules: ['Regime flip to opposing/sideways or close past pattern boundary stop'],
    taughtConcepts: ['8-Class Market Regime Analysis', 'OLS Regression Persistence', 'Geometric Chart Patterns', 'OOS Probability Calibration'],
    publicMethodologyDisclosure: 'Independently coded statistical regression & geometric pattern engine. Probabilities are strictly withheld unless calibrated on >= 15 OOS trades.',
  },
  trade_eyes: {
    engineId: 'trade_eyes',
    engineName: 'Trade Eyes CV & SMC Engine',
    primaryStrategyId: 'institutional_cv_smc_zones',
    preferredTimeframes: ['4h', '1h', '15m', '5m'],
    defaultHierarchyId: 'gold_hunterz_smc',
    marketFilters: ['Minimum 1.35× ATR displacement required for OB qualification', 'Flags unswept internal inducement ahead of OB', 'Requires readable screenshot axes for CV'],
    entryConditions: ['Institutional zone score >= ±36/100 across MSS/BOS, OB, Breaker, FVG, IFVG & sweeps'],
    exitConditions: ['TP1 = 1.5R', 'TP2 = 2.5R', 'TP3 = 3.5R'],
    invalidationRules: ['Mitigation close past distal OB/Breaker stop'],
    taughtConcepts: ['OB, Breaker & Mitigation Blocks', 'FVG & Inverse FVG', 'Inducement & Dealing Ranges', 'CV Bounding-Box Preprocessing'],
    publicMethodologyDisclosure: 'Independently developed SMC detection & Gemini Vision screenshot preprocessing pipeline using public methodologies.',
  },
};
