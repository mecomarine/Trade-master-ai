import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Play, RefreshCw, ShieldCheck } from 'lucide-react';
import { DOCUMENTATION_SECTIONS } from '../shared/docs.ts';
import { useAuth } from '../lib/authContext.tsx';

type SubTab = 'providers' | 'subscriptions' | 'account' | 'tests' | 'docs';

interface ProviderHealthRow {
  id: string;
  name: string;
  assetCoverage: string;
  requiresKey: boolean;
  keyConfigured: boolean;
  envVar: string | null;
  status: string;
  httpStatus: number | null;
  latencyMs: number | null;
  checkedAt: string;
  note: string;
}

interface ConfigIntegration {
  key: string;
  label: string;
  configured: boolean;
  required: boolean;
  scope: string;
}

export function SettingsAndDocsView({ initialTab = 'providers' }: { initialTab?: SubTab }) {
  const { firebaseUser, profile, signInWithGoogle, refreshProfile, authFetch } = useAuth();
  const [subTab, setSubTab] = useState<SubTab>(initialTab);
  const [providers, setProviders] = useState<ProviderHealthRow[]>([]);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [integrations, setIntegrations] = useState<ConfigIntegration[]>([]);
  const [testResult, setTestResult] = useState<{
    passed: boolean;
    totalTests: number;
    durationSec: number | null;
    output: string;
  } | null>(null);
  const [runningTests, setRunningTests] = useState(false);
  const [prefMsg, setPrefMsg] = useState<string | null>(null);
  const [auditRows, setAuditRows] = useState<
    Array<{ id: number; userEmail: string | null; action: string; resource: string; status: string; createdAt: string }>
  >([]);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const probeHealth = async () => {
    setCheckingHealth(true);
    try {
      const [hRes, cRes] = await Promise.all([
        fetch('/api/providers/health'),
        fetch('/api/config/status'),
      ]);
      if (hRes.ok) {
        const d = await hRes.json();
        setProviders(d.providers ?? []);
      }
      if (cRes.ok) {
        const c = await cRes.json();
        setIntegrations(c.integrations ?? []);
      }
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    void probeHealth();
  }, []);

  useEffect(() => {
    if (subTab === 'account' && profile?.role === 'admin') {
      void (async () => {
        const r = await authFetch('/api/admin/audit-logs');
        if (r.ok) {
          const d = await r.json();
          setAuditRows(d.logs ?? []);
        }
      })();
    }
  }, [subTab, profile?.role, authFetch]);

  const handleRunTests = async () => {
    setRunningTests(true);
    try {
      const r = await fetch('/api/quant/run-tests', { method: 'POST' });
      if (r.ok) setTestResult(await r.json());
    } finally {
      setRunningTests(false);
    }
  };

  const updatePref = async (patch: { subscriptionTier?: string; tradingMode?: string }) => {
    setPrefMsg(null);
    if (!firebaseUser) {
      await signInWithGoogle();
      return;
    }
    const r = await authFetch('/api/account/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (r.ok) {
      await refreshProfile();
      setPrefMsg('Account preferences updated.');
    } else {
      const d = await r.json();
      setPrefMsg(d.error || 'Could not update preference.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1 p-1 bg-[#11161F] border border-[#212A38] rounded-lg overflow-x-auto">
        {(
          [
            ['providers', 'API & Provider Health'],
            ['subscriptions', 'Subscription Plans'],
            ['account', 'Settings & Security'],
            ['tests', 'Python Quant Tests'],
            ['docs', 'Docs, Schema & Roadmap'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === id ? 'bg-[#1D2533] text-[#F8FAFC]' : 'text-[#8B98AB] hover:text-[#CBD5E1]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'providers' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#F8FAFC]">Live Data Provider Health</h2>
              <p className="text-xs text-[#8B98AB] mt-0.5">
                Real-time server-side connectivity probes · API credentials stay strictly in server Secrets (Settings → Secrets)
              </p>
            </div>
            <button
              type="button"
              onClick={() => void probeHealth()}
              disabled={checkingHealth}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#18202D] hover:bg-[#232F42] text-[#E6ECF5] border border-[#2C384D] rounded cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
              Re-Probe Providers
            </button>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#7A889B] border-b border-[#1E2736]">
                    <th className="text-left px-4 py-2.5 font-medium">Provider</th>
                    <th className="text-left px-4 py-2.5 font-medium">Asset Coverage</th>
                    <th className="text-left px-4 py-2.5 font-medium">Status</th>
                    <th className="text-right px-4 py-2.5 font-medium">Latency</th>
                    <th className="text-left px-4 py-2.5 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2230]">
                  {providers.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 text-[#F1F5F9] font-medium whitespace-nowrap">{p.name}</td>
                      <td className="px-4 py-3 text-[#CBD5E1]">{p.assetCoverage}</td>
                      <td
                        className={`px-4 py-3 num font-semibold whitespace-nowrap ${
                          p.status === 'healthy' || p.status === 'configured'
                            ? 'text-[#10B981]'
                            : p.status === 'not_configured'
                            ? 'text-[#94A3B8]'
                            : p.status === 'degraded' || p.status === 'missing_key'
                            ? 'text-[#D97706]'
                            : 'text-[#EF4444]'
                        }`}
                      >
                        {p.status.replace('_', ' ').toUpperCase()}
                        {p.httpStatus ? ` (${p.httpStatus})` : ''}
                      </td>
                      <td className="px-4 py-3 text-right num text-[#CBD5E1]">
                        {p.latencyMs !== null ? `${p.latencyMs} ms` : '—'}
                      </td>
                      <td className="px-4 py-3 text-[#8B98AB] text-[11px]">{p.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2736]">
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Server Environment Configuration (Read-Only)</h3>
              <p className="text-xs text-[#7A889B] mt-0.5">
                Private secrets are never entered in browser forms or exposed to client bundles. Manage optional environment variables in your host Secrets panel.
              </p>
            </div>
            <div className="divide-y divide-[#1A2230] text-xs">
              {integrations.map((it) => (
                <div key={it.key} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[#E6ECF5] font-medium">
                      {it.label} · <span className="num text-[#7A889B] text-[11px]">{it.key}</span>
                    </div>
                    <div className="text-[11px] text-[#7A889B]">{it.scope}</div>
                  </div>
                  <div className={`num text-xs font-semibold ${it.configured ? 'text-[#10B981]' : 'text-[#94A3B8]'}`}>
                    {it.configured ? 'CONFIGURED' : it.required ? 'REQUIRED — UNSET' : 'OPTIONAL — UNSET'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'subscriptions' && (
        <div className="space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-[#F8FAFC]">Subscription & Workspace Tiers</h2>
            <p className="text-xs text-[#8B98AB] mt-0.5">
              Select a workspace tier configuration (plan selection saved to your account; no live payment charge performed in preview).
            </p>
          </div>
          {prefMsg && <div className="text-xs text-[#10B981]">{prefMsg}</div>}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {DOCUMENTATION_SECTIONS.subscriptionTiers.map((tier) => {
              const current = (profile?.subscriptionTier ?? 'research') === tier.id;
              return (
                <div
                  key={tier.id}
                  className={`bg-[#11161F] border rounded-lg p-6 flex flex-col justify-between ${
                    current ? 'border-[#D4A843]' : 'border-[#212A38]'
                  }`}
                >
                  <div className="space-y-4">
                    <div>
                      <div className="text-xs text-[#8B98AB]">{tier.audience}</div>
                      <h3 className="text-lg font-semibold text-[#F8FAFC] mt-1">{tier.name}</h3>
                      <div className="mt-3 flex items-baseline gap-2">
                        <span className="text-3xl font-display font-bold num text-[#F8FAFC]">{tier.price}</span>
                        <span className="text-xs text-[#7A889B]">{tier.cadence}</span>
                      </div>
                    </div>
                    <ul className="space-y-2 pt-4 border-t border-[#1E2736] text-xs text-[#CBD5E1]">
                      {tier.limits.map((lim) => (
                        <li key={lim} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#D4A843] shrink-0 mt-0.5" />
                          <span>{lim}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => void updatePref({ subscriptionTier: tier.id })}
                    disabled={current && Boolean(firebaseUser)}
                    className={`mt-6 w-full py-2 text-xs font-semibold rounded transition-colors cursor-pointer ${
                      current && firebaseUser
                        ? 'bg-[#1D2533] text-[#D4A843] cursor-default'
                        : 'bg-[#D4A843] hover:bg-[#E1B95A] text-[#0A0D12]'
                    }`}
                  >
                    {current && firebaseUser ? 'Current Plan' : firebaseUser ? `Select ${tier.name}` : 'Sign in to Select'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'account' && (
        <div className="space-y-6">
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <ShieldCheck className="w-4 h-4 text-[#10B981]" />
              Execution Safety & Mode Controls
            </div>
            <p className="text-[#CBD5E1] leading-relaxed">
              TRADEMASTER AI enforces analysis-only and paper-trading execution modes by default. Automatic live broker trading is disabled and exchange withdrawal permissions are never requested.
            </p>
            {prefMsg && <div className="text-[#10B981]">{prefMsg}</div>}
            <div className="flex flex-wrap items-center gap-2">
              {(['analysis_only', 'paper_trading'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => void updatePref({ tradingMode: m })}
                  className={`px-3.5 py-2 rounded border font-medium cursor-pointer ${
                    (profile?.tradingMode ?? 'analysis_only') === m
                      ? 'bg-[#1D2533] border-[#D4A843] text-[#F8FAFC]'
                      : 'bg-[#0B0F15] border-[#263143] text-[#8B98AB]'
                  }`}
                >
                  {m === 'analysis_only' ? 'Analysis-Only Mode' : 'Paper-Trading Mode'}
                </button>
              ))}
              <button
                type="button"
                disabled
                className="px-3.5 py-2 rounded border border-[#1E2736] bg-[#0B0F15] text-[#475569] cursor-not-allowed"
              >
                Auto Live Trading (Locked Off)
              </button>
            </div>
            {profile && (
              <div className="pt-3 border-t border-[#1E2736] text-[#8B98AB] num">
                Signed in as {profile.email} · Role: {profile.role.toUpperCase()} · Tier: {profile.subscriptionTier.toUpperCase()}
              </div>
            )}
          </div>

          {profile?.role === 'admin' && (
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-[#1E2736] text-xs font-semibold text-[#F1F5F9]">
                Admin Security & Operational Audit Log ({auditRows.length})
              </div>
              <div className="overflow-x-auto max-h-[340px]">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#7A889B] border-b border-[#1E2736]">
                      <th className="text-left px-4 py-2 font-medium">Time (UTC)</th>
                      <th className="text-left px-4 py-2 font-medium">Action</th>
                      <th className="text-left px-4 py-2 font-medium">Resource</th>
                      <th className="text-left px-4 py-2 font-medium">User</th>
                      <th className="text-left px-4 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2230] num text-[11px]">
                    {auditRows.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2 text-[#7A889B]">{a.createdAt.replace('T', ' ').slice(0, 19)}</td>
                        <td className="px-4 py-2 text-[#E6ECF5]">{a.action}</td>
                        <td className="px-4 py-2 text-[#CBD5E1]">{a.resource}</td>
                        <td className="px-4 py-2 text-[#94A3B8] font-sans">{a.userEmail ?? 'Anonymous'}</td>
                        <td className="px-4 py-2 text-[#10B981]">{a.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'tests' && (
        <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">Python 3.11 Indicator Unit Test Suite</h2>
              <p className="text-xs text-[#8B98AB] mt-0.5">
                Executes quant_engine/test_indicators.py live on the server verifying EMA, SMA, Wilder RSI, MACD, ATR, ADX, Bollinger Bands, Stochastic, VWAP, Pivots, Fibonacci, swings, candlesticks & regression.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRunTests()}
              disabled={runningTests}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D4A843] text-[#0A0D12] rounded cursor-pointer"
            >
              {runningTests ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Run Unit Tests
            </button>
          </div>
          {testResult && (
            <div className="space-y-2">
              <div className={`text-xs font-semibold num ${testResult.passed ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                {testResult.passed ? 'PASS' : 'FAIL'} · {testResult.totalTests} tests in {testResult.durationSec ?? '?'}s
              </div>
              <pre className="bg-[#090C11] border border-[#1E2736] rounded p-4 text-[11px] num text-[#CBD5E1] overflow-x-auto max-h-[360px] whitespace-pre-wrap">
                {testResult.output}
              </pre>
            </div>
          )}
        </div>
      )}

      {subTab === 'docs' && (
        <div className="space-y-6 text-xs">
          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#F8FAFC]">System Architecture Documentation</h3>
            <div className="divide-y divide-[#1A2230]">
              {DOCUMENTATION_SECTIONS.architecture.map((s) => (
                <div key={s.title} className="py-3 space-y-1">
                  <div className="font-semibold text-[#E6ECF5]">{s.title}</div>
                  <p className="text-[#CBD5E1] leading-relaxed">{s.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F8FAFC]">PostgreSQL Relational Schema Summary</h3>
            <pre className="bg-[#090C11] border border-[#1E2736] rounded p-4 text-[11px] num text-[#CBD5E1] overflow-x-auto">
              {DOCUMENTATION_SECTIONS.schemaSql}
            </pre>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#F8FAFC]">Deployment Guide</h3>
              <ol className="list-decimal pl-5 space-y-2 text-[#CBD5E1] leading-relaxed">
                {DOCUMENTATION_SECTIONS.deploymentSteps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
            <div className="bg-[#11161F] border border-[#212A38] rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#F8FAFC]">Engineering Roadmap</h3>
              <div className="space-y-3">
                {DOCUMENTATION_SECTIONS.roadmap.map((r) => (
                  <div key={r.phase}>
                    <div className="font-semibold text-[#D4A843]">{r.phase}</div>
                    <ul className="list-disc pl-5 mt-1 space-y-0.5 text-[#CBD5E1]">
                      {r.items.map((it) => (
                        <li key={it}>{it}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
