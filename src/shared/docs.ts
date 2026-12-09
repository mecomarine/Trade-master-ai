export const DOCUMENTATION_SECTIONS = {
  architecture: [
    {
      title: '1. Quantitative Core (Python 3.11)',
      body: 'Every technical indicator (EMA, SMA, Wilder RSI, MACD, Wilder ATR, Wilder ADX, Bollinger Bands, Stochastic, session VWAP, Fibonacci, Floor Pivots, fractal non-repainting swings, S/R clustering, candlestick & chart patterns, Donchian breakouts, BOS/CHoCH, Order Blocks, FVGs, liquidity sweeps) executes inside quant_engine/indicators.py via safe stdin/stdout IPC. Language models never compute or replace indicator math. A standalone FastAPI wrapper (quant_engine/fastapi_app.py) is also included for independent microservice deployment.',
    },
    {
      title: '2. Seven Independent Analytical Engines',
      body: 'Engines 1–6 evaluate the same verified OHLC bars using distinct methodologies (momentum/breakout, 12-factor weighted scorecard, metals SMC/session liquidity, 8-module visual structure, pattern/regime classification, and CV/SMC zone mapping). Engine 7 (TradeMaster Consensus) combines them using a pairwise methodology correlation matrix and Kish’s effective independent count N_eff = (Σw)² / ΣΣ w_i w_j ρ_ij so correlated agreements (e.g., 5/6) are never falsely presented as an 83% winning probability.',
    },
    {
      title: '3. Empirical Probability Calibration',
      body: 'Directional probabilities remain NULL ("Uncalibrated") unless backed by at least 15 out-of-sample (OOS) trades from persisted walk-forward backtests on the same instrument and timeframe. Signal strength scores (-100 to +100) represent deterministic rule alignment, never win probability.',
    },
    {
      title: '4. Real Market Data & Feed Transparency',
      body: 'Every response discloses provider name, exact mapped symbol, exchange label, timezone, data delay, and proxy notice. COMEX futures proxies (GC=F, SI=F, NQ=F) and crypto exchange feeds (Coinbase spot USD, Binance USDT, Kraken PAXG) are never silently equated to OTC broker CFD quotes. If an upstream provider fails, live-price-dependent signal generation is explicitly blocked with HTTP 503 DATA_UNAVAILABLE.',
    },
    {
      title: '5. Immutable Signal Performance Database',
      body: 'All signals persist to Cloud SQL PostgreSQL (managed via Drizzle ORM). No API endpoint deletes or edits original entry, stop-loss, take-profit, direction, or timestamp columns. Forward outcome verification inspects subsequent real OHLC candles strictly after signal_timestamp and logs every state transition in signal_audit_events.',
    },
  ],
  schemaSql: `-- Managed via Drizzle ORM (src/db/schema.ts) on Cloud SQL PostgreSQL
-- 10 normalized relational tables with foreign keys & indexes:

users                 (id, uid UNIQUE, email, display_name, role, subscription_tier, trading_mode, created_at, updated_at)
risk_profiles         (id, user_uid UNIQUE FK->users.uid, account_balance, account_currency, risk_per_trade_pct DEFAULT 0.5, max_daily_loss_pct, max_open_risk_pct, leverage, max_consecutive_losses, consecutive_losses_current, daily_loss_current_pct, open_positions JSONB, correlation_warning_enabled, updated_at)
watchlist_items       (id, user_uid FK->users.uid, symbol, preferred_timeframe, preferred_provider, notes, sort_order, created_at) -- UNIQUE(user_uid, symbol)
signals               (id, user_uid FK->users.uid, batch_id, engine_id, engine_name, symbol, timeframe, direction, consensus_verdict, signal_type, source_type, signal_timestamp, current_market_price, entry_price, entry_zone_low, entry_zone_high, stop_loss, take_profit_1..3, risk_to_reward, directional_probability NULLABLE, probability_calibration_note, market_regime, engine_agreement_count, engine_agreement_total, effective_independent_engines, data_provider, mapped_symbol, data_timestamp, data_delay_seconds, signal_expiration, invalidation_conditions, reason_summary, structured_payload JSONB, outcome, subsequent_high, subsequent_low, mfe_price, mae_price, mfe_r, mae_r, last_evaluated_price, last_evaluated_at, is_immutable DEFAULT true, created_at)
signal_audit_events   (id, signal_id FK->signals.id ON DELETE RESTRICT, previous_outcome, new_outcome, evaluated_price, candles_inspected, mfe_r, mae_r, provider_used, evaluated_at)
backtest_runs         (id, user_uid FK->users.uid, engine_id, symbol, timeframe, data_provider, mapped_symbol, candle_count, start_timestamp, end_timestamp, spread_pips, commission_per_lot, slippage_pips, risk_per_trade_pct, in_sample_ratio, total_trades, winning_trades, losing_trades, win_rate, profit_factor, net_return_pct, max_drawdown_pct, avg_risk_to_reward, expectancy_r, sharpe_ratio, max_consecutive_wins, max_consecutive_losses, oos_total_trades, oos_win_rate, oos_profit_factor, oos_expectancy_r, production_ready, readiness_reasons JSONB, regime_breakdown JSONB, walk_forward_folds JSONB, equity_curve JSONB, trades_sample JSONB, created_at)
chart_analyses        (id, user_uid FK->users.uid, image_sha256, mime_type, file_size_bytes, target_mode, target_engine, detected_symbol, detected_timeframe, live_price_at_analysis, screenshot_price_delta_pct, uncertainty_flags JSONB, pipeline_result JSONB, created_at)
notification_rules    (id, user_uid FK->users.uid, symbol, timeframe, min_consensus, channel_in_app, channel_email, channel_telegram, enabled, created_at)
notification_logs     (id, user_uid FK->users.uid, symbol, timeframe, channel, verdict, message, delivery_status, read, created_at)
audit_logs            (id, user_uid, user_email, action, resource, status, details JSONB, ip_hash, created_at)`,
  deploymentSteps: [
    'Provision PostgreSQL (Cloud SQL Developer Edition in AI Studio) and verify SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME runtime variables.',
    'Configure GEMINI_API_KEY in Settings > Secrets. Optionally add TWELVEDATA_API_KEY (spot XAU/USD upgrade), TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID, RESEND_API_KEY, and ADMIN_EMAILS.',
    'Push relational schema via Drizzle Kit (src/db/drizzle.config.ts) and confirm all 10 tables in information_schema.columns.',
    'Run the Python quantitative test suite: npm run test:quant (python3 -m unittest discover -s quant_engine -v).',
    'Build the frontend bundle (npm run build) and verify TypeScript compilation (npm run lint). Start the server via npm start (Express + static dist on port 3000).',
    'Optional standalone Python microservice: install fastapi & uvicorn and launch uvicorn quant_engine.fastapi_app:app --port 8000.',
  ],
  roadmap: [
    { phase: 'Stage 1 — Core Quantitative & Multi-Engine Foundation (Completed)', items: ['Python 3.11 textbook indicator service + 15 unit tests', '6 independent analytical engines + correlation-adjusted Consensus (N_eff)', 'Live public OHLC feeds (Yahoo, Coinbase, Binance, Kraken, ECB) + Twelve Data connector', 'Cloud SQL PostgreSQL immutable signal ledger + Firebase Google Auth + RBAC'] },
    { phase: 'Stage 2 — Vision Pipeline, Walk-Forward Backtesting & Risk Desk (Completed)', items: ['11-step Gemini Vision chart screenshot analysis with magic-byte upload validation', 'Trade Eyes normalized SVG bounding-box overlays & live price delta drift warning', 'Zero-lookahead historical backtesting with spread, commission, slippage & 3-fold walk-forward', 'Position sizing, dynamic FX pip conversion, drawdown & correlation warnings'] },
    { phase: 'Stage 3 — Extended Institutional Feeds & Calibration (Planned)', items: ['WebSocket tick-level streaming for broker-specific spot XAUUSD bid/ask spreads', 'Real-time macroeconomic calendar wire (CPI, NFP, FOMC high-impact auto-blackout)', 'Platt / Isotonic probability calibration across ≥200 rolling OOS trades per engine', 'Multi-year tick backtest store with survivorship-adjusted equity basket testing'] },
    { phase: 'Stage 4 — Paper-Trading Execution Bridge (Planned)', items: ['Broker paper-trading ledger simulator with partial TP scaling and trailing stops', 'Automated scheduled cron evaluation of all open immutable signals', 'Independent third-party audit report export (CSV / signed JSON ledger)'] },
  ],
  subscriptionTiers: [
    {
      id: 'research' as const,
      name: 'Research',
      audience: 'For independent traders & methodology testing',
      price: '$0',
      cadence: 'Free forever · Analysis-only mode',
      limits: [
        'All 7 engines on live public feeds',
        '16 supported instruments (XAUUSD prioritized)',
        '15m – 1W timeframes + interactive Lightweight Charts',
        '10 screenshot vision runs / day',
        'Walk-forward backtester (single asset)',
        'Immutable PostgreSQL signal audit log',
      ],
    },
    {
      id: 'professional' as const,
      name: 'Professional',
      audience: 'For active systematic & discretionary traders',
      price: '$49',
      cadence: 'per month · Paper-trading mode included',
      limits: [
        'Everything in Research + 1m & 5m execution feeds',
        'Twelve Data spot XAU/USD & FX provider routing',
        '120 screenshot vision runs / day (all 6 side-by-side)',
        'Unlimited walk-forward backtests & OOS calibration',
        'Telegram & Email consensus alert rules',
        'Portfolio correlation & consecutive-loss risk desk',
      ],
    },
    {
      id: 'institutional' as const,
      name: 'Institutional',
      audience: 'For prop desks, RIAs & quant research teams',
      price: '$199',
      cadence: 'per seat / month · Dedicated API & RBAC',
      limits: [
        'Role-based team access (Admin / Analyst / Viewer)',
        'Full security audit logs & immutable export API',
        'Standalone FastAPI Python quantitative worker',
        'Custom correlation matrix & engine weight governance',
        'Zero exchange withdrawal permissions enforced',
        'Priority data provider health SLA monitoring',
      ],
    },
  ],
};
