import type { ConsensusAnalysis } from '../shared/types.ts';
import { listNotificationRules, logNotification } from './dbRepo.ts';

function matchesThreshold(verdict: string, minConsensus: string): boolean {
  if (minConsensus === 'STRONG_ONLY') {
    return verdict === 'STRONG BUY BIAS' || verdict === 'STRONG SELL BIAS';
  }
  if (minConsensus === 'BUY_OR_SELL') {
    return ['STRONG BUY BIAS', 'BUY', 'SELL', 'STRONG SELL BIAS'].includes(verdict);
  }
  return [
    'STRONG BUY BIAS',
    'BUY',
    'BUY ON RETEST',
    'SELL ON RETEST',
    'SELL',
    'STRONG SELL BIAS',
  ].includes(verdict);
}

async function sendTelegramMessage(text: string): Promise<'sent' | 'skipped_unconfigured' | 'failed'> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return 'skipped_unconfigured';
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

async function sendEmailAlert(
  toEmail: string,
  subject: string,
  text: string
): Promise<'sent' | 'skipped_unconfigured' | 'failed'> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.ALERT_FROM_EMAIL?.trim() || 'alerts@trademaster-ai.local';
  if (!apiKey) return 'skipped_unconfigured';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ from, to: [toEmail], subject, text }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function dispatchMatchingAlerts(params: {
  userUid: string;
  userEmail: string;
  consensus: ConsensusAnalysis;
}) {
  const { userUid, userEmail, consensus } = params;
  const sig = consensus.signal;
  let rules;
  try {
    rules = await listNotificationRules(userUid);
  } catch {
    return;
  }

  const matching = rules.filter(
    (r) =>
      r.enabled &&
      (r.symbol === 'ALL' || r.symbol === sig.asset) &&
      (r.timeframe === 'ALL' || r.timeframe === sig.timeframe) &&
      matchesThreshold(consensus.verdict, r.minConsensus)
  );

  if (!matching.length) return;

  const message = `TRADEMASTER AI | ${sig.asset} (${sig.timeframeLabel}) — ${consensus.verdict} | Price ${sig.currentMarketPrice} | Entry ${sig.entryPrice ?? 'N/A'} | SL ${sig.stopLoss ?? 'N/A'} | TP1 ${sig.takeProfit1 ?? 'N/A'} | Engines: ${consensus.agreement.buyCount}B/${consensus.agreement.sellCount}S/${consensus.agreement.waitCount}W (N_eff ${consensus.agreement.effectiveIndependentEngines}) | Source: ${sig.dataSource.provider}. Analysis-only; verify broker price before acting.`;

  for (const r of matching) {
    if (r.channelInApp) {
      await logNotification({
        userUid,
        symbol: sig.asset,
        timeframe: sig.timeframe,
        channel: 'in_app',
        verdict: consensus.verdict,
        message,
        deliveryStatus: 'logged',
      });
    }
    if (r.channelTelegram) {
      const st = await sendTelegramMessage(message);
      await logNotification({
        userUid,
        symbol: sig.asset,
        timeframe: sig.timeframe,
        channel: 'telegram',
        verdict: consensus.verdict,
        message,
        deliveryStatus: st,
      });
    }
    if (r.channelEmail) {
      const st = await sendEmailAlert(
        userEmail,
        `TRADEMASTER AI Alert: ${sig.asset} ${consensus.verdict}`,
        message
      );
      await logNotification({
        userUid,
        symbol: sig.asset,
        timeframe: sig.timeframe,
        channel: 'email',
        verdict: consensus.verdict,
        message,
        deliveryStatus: st,
      });
    }
  }
}
