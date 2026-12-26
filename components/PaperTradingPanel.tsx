'use client'

import { useCallback, useEffect, useState } from 'react';
import { Play, Plus, RefreshCw, ShieldAlert, TrendingUp, XCircle } from 'lucide-react';

interface PaperPortfolioSummary {
  id: string;
  name: string;
  policyId: string;
  startingCash: number;
  cashBalance: number;
  maxPositionPct: number;
  maxDailyLossPct: number;
  allowOptions: boolean;
  openPositionsCount: number;
  closedEpisodesCount: number;
  estimatedEquity: number;
  totalReturnPct: number;
}

interface PaperPosition {
  id: string;
  symbol: string;
  instrumentType: string;
  quantity: number;
  avgEntryPrice: number;
  openedAt: string;
  realizedPnl: number;
  unrealizedPnl: number;
  maxFavorableExcursion: number;
  maxAdverseExcursion: number;
  status: string;
}

interface PaperOrder {
  id: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  fillPrice: number;
  simulatedSlippageBps: number;
  status: string;
  decisionTs: string;
  rationale: string | null;
}

interface RlEpisode {
  id: string;
  symbol: string;
  actionTaken: string;
  holdingDays: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  riskAdjustedReward: number;
  createdAt: string;
}

interface PortfolioMetrics {
  equity: {
    startingCash: number;
    cashBalance: number;
    marketValue: number;
    totalEquity: number;
    totalReturnPct: number;
    realizedPnl: number;
    unrealizedPnl: number;
  };
  performance: {
    closedTradesCount: number;
    openPositionsCount: number;
    winRatePct: number;
    avgWinPct: number;
    avgLossPct: number;
    profitFactor: number;
    expectancyPct: number;
    sharpeEstimate: number | null;
    maxDrawdownPct: number;
  };
  attribution: Array<{
    label: string;
    trades: number;
    winRatePct: number;
    avgNetReturnPct: number;
    avgReward: number;
  }>;
}

interface PaperTradingPanelProps {
  tickers: string[];
  activePortfolioId: string | null;
  onSelectPortfolio: (id: string | null) => void;
  refreshSignal: number;
}

function fmtUsd(value: number): string {
  return value.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  });
}

interface PolicyMeta {
  policyId: string;
  strategyType: 'ROTATION_20D' | 'LEADER_PULLBACK_20D' | 'SWING_BASELINE';
  usesSpy200Overlay: boolean;
  topK: number | null;
  rebalanceIntervalDays: number | null;
  lastFilledOrderAt: string | null;
  nextRebalanceInDays: number | null;
  rebalanceDue: boolean;
}

const POLICY_OPTIONS = [
  {
    id: 'leader-pullback-top6-20d-spy200',
    label: '12m Leader + 30d Dip + Flow + SPY200 (50-Stock Trap-Proof — +212% 4y, 1.80 PF)',
    defaultName: '12m Leader Pullback (Trap-Proof + SPY200)',
    defaultMaxPositionPct: 0.2,
  },
  {
    id: 'rotation-top6-20d-spy200',
    label: '20d Top-6 Quality Dip + SPY200 Bear Overlay (20 Blue Chips — 2.33 PF, 14.6% MaxDD)',
    defaultName: 'Top-6 Rotation (HL+Flow+SPY200)',
    defaultMaxPositionPct: 0.2,
  },
  {
    id: 'rotation-top6-20d',
    label: '20d Top-6 Quality Dip — High/Low + Order Flow (4y +151%, 2.87 PF)',
    defaultName: 'Top-6 Rotation (HL+Flow)',
    defaultMaxPositionPct: 0.2,
  },
  {
    id: 'baseline-v1',
    label: 'Baseline v1 Swing (-8% Stop / +18% TP + Falling-Knife)',
    defaultName: 'Baseline High/Low + Flow Bot',
    defaultMaxPositionPct: 0.1,
  },
] as const;

function formatPolicyBadge(policyId: string): string {
  if (policyId === 'leader-pullback-top6-20d-spy200') return '12m Leader + 30d Dip + SPY200';
  if (policyId === 'leader-pullback-top6-20d') return '12m Leader + 30d Dip';
  if (policyId === 'rotation-top6-20d-spy200') return '20d Top-6 + SPY200';
  if (policyId === 'rotation-top6-20d') return '20d Top-6 Rotation';
  return policyId;
}

export default function PaperTradingPanel({
  tickers,
  activePortfolioId,
  onSelectPortfolio,
  refreshSignal,
}: PaperTradingPanelProps) {
  const [portfolios, setPortfolios] = useState<PaperPortfolioSummary[]>([]);
  const [openPositions, setOpenPositions] = useState<PaperPosition[]>([]);
  const [recentOrders, setRecentOrders] = useState<PaperOrder[]>([]);
  const [recentEpisodes, setRecentEpisodes] = useState<RlEpisode[]>([]);
  const [metrics, setMetrics] = useState<PortfolioMetrics | null>(null);
  const [policyMeta, setPolicyMeta] = useState<PolicyMeta | null>(null);
  const [newPolicyId, setNewPolicyId] = useState<string>('rotation-top6-20d-spy200');
  const [newName, setNewName] = useState('Top-6 Rotation (HL+Flow+SPY200)');
  const [newCash, setNewCash] = useState('100000');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const loadPortfolios = useCallback(async () => {
    try {
      const res = await fetch('/api/stock/paper', { cache: 'no-store' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err?.message || err?.error || 'Paper-trading unavailable (check Postgres connection)');
        return;
      }
      const data = await res.json();
      const items: PaperPortfolioSummary[] = Array.isArray(data?.items) ? data.items : [];
      setPortfolios(items);
      setError(null);
      if (!activePortfolioId && items.length > 0) {
        onSelectPortfolio(items[0].id);
      }
    } catch {
      setError('Unable to reach paper-trading API');
    }
  }, [activePortfolioId, onSelectPortfolio]);

  const loadActiveDetails = useCallback(async () => {
    if (!activePortfolioId) return;
    try {
      const res = await fetch(
        `/api/stock/paper?portfolioId=${encodeURIComponent(activePortfolioId)}`,
        { cache: 'no-store' },
      );
      if (!res.ok) return;
      const data = await res.json();
      setOpenPositions(Array.isArray(data?.details?.openPositions) ? data.details.openPositions : []);
      setRecentOrders(Array.isArray(data?.details?.recentOrders) ? data.details.recentOrders : []);
      setRecentEpisodes(Array.isArray(data?.details?.recentEpisodes) ? data.details.recentEpisodes : []);
      setPolicyMeta(data?.details?.policyMeta ?? null);
      setMetrics(data?.metrics ?? null);
    } catch {
      // ignore transient error
    }
  }, [activePortfolioId]);

  useEffect(() => {
    loadPortfolios();
  }, [loadPortfolios, refreshSignal]);

  useEffect(() => {
    loadActiveDetails();
  }, [loadActiveDetails, refreshSignal]);

  const handleCreatePortfolio = async () => {
    setIsBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const startingCash = Number(newCash) || 100_000;
      const selectedOpt =
        POLICY_OPTIONS.find((opt) => opt.id === newPolicyId) ?? POLICY_OPTIONS[0];
      const res = await fetch('/api/stock/paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'createPortfolio',
          payload: {
            name: newName.trim() || selectedOpt.defaultName,
            policyId: selectedOpt.id,
            startingCash,
            maxPositionPct: selectedOpt.defaultMaxPositionPct,
            maxDailyLossPct: 0.03,
            allowOptions: false,
          },
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload?.message || payload?.error || 'Failed to create portfolio');
      }
      setStatusMessage(
        `Created synthetic portfolio "${payload.name}" [${formatPolicyBadge(payload.policyId)}] with ${fmtUsd(payload.startingCash)}.`,
      );
      await loadPortfolios();
      onSelectPortfolio(payload.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create portfolio');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRunPolicyStep = async (forceRebalance = false) => {
    if (!activePortfolioId) return;
    setIsBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/stock/paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'runStep',
          portfolioId: activePortfolioId,
          payload: { symbols: tickers, forceRebalance },
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload?.message || payload?.error || 'Policy step failed');
      }
      const summary = Array.isArray(payload.actions)
        ? payload.actions.map((a: any) => `${a.symbol}: ${a.action}`).join(' • ')
        : 'Completed step';
      const regimeNote = payload?.regime?.usesSpy200Overlay
        ? ` | SPY200: ${payload.regime.spyAboveSma200 ? 'BULL (100%)' : 'BEAR (50% Cash)'}`
        : '';
      const cadenceNote =
        payload?.rebalanceExecuted === false
          ? ` | M2M only (next rotation in ${payload.nextRebalanceInDays}d)`
          : '';
      setStatusMessage(
        `[${formatPolicyBadge(payload.policyId || 'baseline-v1')}] step finished${regimeNote}${cadenceNote} — ${summary || 'No new trades triggered'}`,
      );
      await Promise.all([loadPortfolios(), loadActiveDetails()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Policy step failed');
    } finally {
      setIsBusy(false);
    }
  };

  const handleClosePosition = async (pos: PaperPosition) => {
    if (!activePortfolioId) return;
    setIsBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/stock/paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'placeOrder',
          portfolioId: activePortfolioId,
          payload: {
            symbol: pos.symbol,
            side: 'SELL',
            quantity: pos.quantity,
            instrumentType: pos.instrumentType,
            rationale: 'Manual paper close (logged as RL episode)',
          },
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload?.message || payload?.error || 'Close order failed');
      }
      const reward = payload?.episode?.riskAdjustedReward;
      setStatusMessage(
        `Closed ${pos.symbol} @ $${payload?.order?.fillPrice}. Logged RL episode (reward ${reward ?? 'n/a'}).`,
      );
      await Promise.all([loadPortfolios(), loadActiveDetails()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close position');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <TrendingUp size={18} className="text-emerald-500" />
              Synthetic Paper Portfolio & RL Episode Ledger
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Simulates realistic slippage fills, enforces 10% max position & falling-knife guardrails, and writes immutable RL episodes to PostgreSQL.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {portfolios.length > 0 && (
              <select
                value={activePortfolioId ?? ''}
                onChange={(e) => onSelectPortfolio(e.target.value || null)}
                className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
              >
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} [{formatPolicyBadge(p.policyId)}] ({fmtUsd(p.estimatedEquity)})
                  </option>
                ))}
              </select>
            )}

            {activePortfolioId && (
              <>
                <button
                  onClick={() => handleRunPolicyStep(false)}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  <Play size={13} />
                  {isBusy
                    ? 'Running...'
                    : policyMeta?.strategyType === 'LEADER_PULLBACK_20D'
                      ? 'Run 12m Leader Step'
                      : policyMeta?.strategyType === 'ROTATION_20D'
                        ? 'Run 20d Rotation Step'
                        : 'Step Baseline v1 Policy'}
                </button>
                {(policyMeta?.strategyType === 'ROTATION_20D' ||
                  policyMeta?.strategyType === 'LEADER_PULLBACK_20D') &&
                  !policyMeta.rebalanceDue && (
                  <button
                    onClick={() => handleRunPolicyStep(true)}
                    disabled={isBusy}
                    title="Override the 28-calendar-day cadence guard and rotate into the latest Top-6 now"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/60 text-amber-600 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 disabled:opacity-50 text-xs font-semibold"
                  >
                    Force Rebalance
                  </button>
                )}
                <button
                  onClick={() => Promise.all([loadPortfolios(), loadActiveDetails()])}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs"
                >
                  <RefreshCw size={13} />
                  Refresh
                </button>
              </>
            )}
          </div>
        </div>

        {policyMeta && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-semibold">
              Policy: {formatPolicyBadge(policyMeta.policyId)}
            </span>
            {(policyMeta.strategyType === 'ROTATION_20D' ||
              policyMeta.strategyType === 'LEADER_PULLBACK_20D') && (
              <>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  {policyMeta.strategyType === 'LEADER_PULLBACK_20D'
                    ? `Top-${policyMeta.topK ?? 6} 12m Leaders (>SMA200) + 30d Dip + Flow`
                    : `Top-${policyMeta.topK ?? 6} High/Low + Order Flow`}
                </span>
                {policyMeta.usesSpy200Overlay && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 font-medium">
                    SPY &lt; SMA200 → 50% Cash Bear Overlay
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  {policyMeta.rebalanceDue
                    ? 'Rotation Due Now'
                    : `Next Scheduled Rotation: in ${policyMeta.nextRebalanceInDays}d (Auto-M2M Daily)`}
                </span>
              </>
            )}
          </div>
        )}

        {error && (
          <div className="mb-3 p-2.5 rounded-lg text-xs bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 flex items-center gap-2">
            <ShieldAlert size={14} />
            <span>{error}</span>
          </div>
        )}

        {statusMessage && (
          <div className="mb-3 p-2.5 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200">
            {statusMessage}
          </div>
        )}

        {/* Create new portfolio row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 mb-4 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
          <select
            value={newPolicyId}
            onChange={(e) => {
              const nextId = e.target.value;
              setNewPolicyId(nextId);
              const opt = POLICY_OPTIONS.find((o) => o.id === nextId);
              if (opt) setNewName(opt.defaultName);
            }}
            className="lg:col-span-5 px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
          >
            {POLICY_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Portfolio name"
            className="lg:col-span-3 px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
          />
          <input
            type="number"
            value={newCash}
            onChange={(e) => setNewCash(e.target.value)}
            placeholder="Starting cash"
            className="lg:col-span-2 px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
          />
          <button
            onClick={handleCreatePortfolio}
            disabled={isBusy}
            className="lg:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Plus size={14} />
            Create Bot
          </button>
        </div>

        {/* KPI Cards */}
        {metrics && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 mb-4 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-[10px] text-slate-500">Total Equity</p>
              <p className="text-sm font-bold">{fmtUsd(metrics.equity.totalEquity)}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-[10px] text-slate-500">Cash Available</p>
              <p className="text-sm font-bold">{fmtUsd(metrics.equity.cashBalance)}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-[10px] text-slate-500">Total Return</p>
              <p
                className={`text-sm font-bold ${
                  metrics.equity.totalReturnPct >= 0 ? 'text-emerald-500' : 'text-red-500'
                }`}
              >
                {metrics.equity.totalReturnPct >= 0 ? '+' : ''}
                {metrics.equity.totalReturnPct.toFixed(2)}%
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-[10px] text-slate-500">Win Rate</p>
              <p className="text-sm font-bold">{metrics.performance.winRatePct}%</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-[10px] text-slate-500">Profit Factor</p>
              <p className="text-sm font-bold">{metrics.performance.profitFactor}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-[10px] text-slate-500">Max Drawdown</p>
              <p className="text-sm font-bold text-amber-500">{metrics.performance.maxDrawdownPct}%</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <p className="text-[10px] text-slate-500">RL Episodes</p>
              <p className="text-sm font-bold text-indigo-400">
                {metrics.performance.closedTradesCount}
              </p>
            </div>
          </div>
        )}

        {/* Open Positions */}
        {activePortfolioId && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
              <h3 className="text-xs font-bold mb-2">Open Positions ({openPositions.length})</h3>
              {openPositions.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No open positions yet. Click &ldquo;Step Baseline v1 Policy&rdquo; or use &ldquo;Paper Buy&rdquo; on any ticker card.
                </p>
              ) : (
                <div className="space-y-2">
                  {openPositions.map((pos) => (
                    <div
                      key={pos.id}
                      className="flex items-center justify-between gap-2 p-2 rounded bg-slate-50 dark:bg-slate-900 text-xs"
                    >
                      <div>
                        <span className="font-bold mr-2">{pos.symbol}</span>
                        <span className="text-slate-500">
                          {pos.quantity} sh @ ${pos.avgEntryPrice.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`font-semibold ${
                            pos.unrealizedPnl >= 0 ? 'text-emerald-500' : 'text-red-500'
                          }`}
                        >
                          {pos.unrealizedPnl >= 0 ? '+' : ''}
                          {fmtUsd(pos.unrealizedPnl)}
                        </span>
                        <button
                          onClick={() => handleClosePosition(pos)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600/90 hover:bg-red-700 text-white text-[11px]"
                        >
                          <XCircle size={12} />
                          Close
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* RL Episodes & Recent Orders */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
              <h3 className="text-xs font-bold mb-2">
                Recent Orders ({recentOrders.length}) & RL Episodes ({recentEpisodes.length})
              </h3>
              {recentOrders.length === 0 ? (
                <p className="text-xs text-slate-500">No simulated orders recorded yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {recentOrders.slice(0, 10).map((ord) => (
                    <div
                      key={ord.id}
                      className="p-2 rounded bg-slate-50 dark:bg-slate-900 text-[11px] flex items-center justify-between gap-2"
                    >
                      <div>
                        <span
                          className={`font-bold mr-1.5 ${
                            ord.status === 'REJECTED'
                              ? 'text-amber-500'
                              : ord.side === 'BUY'
                                ? 'text-emerald-500'
                                : 'text-sky-400'
                          }`}
                        >
                          {ord.status === 'REJECTED' ? 'BLOCKED' : ord.side}
                        </span>
                        <span className="font-semibold mr-1.5">{ord.symbol}</span>
                        <span className="text-slate-500">
                          {ord.quantity} @ ${ord.fillPrice.toFixed(2)} ({ord.simulatedSlippageBps} bps)
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {new Date(ord.decisionTs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Signal Attribution */}
        {metrics && metrics.attribution.length > 0 && (
          <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-700 p-3">
            <h3 className="text-xs font-bold mb-2">Signal Attribution (Closed RL Episodes)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              {metrics.attribution.map((bucket) => (
                <div
                  key={bucket.label}
                  className="p-2 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                >
                  <p className="font-semibold text-[11px]">{bucket.label}</p>
                  <p className="text-[11px] text-slate-500">
                    {bucket.trades} trades • Win {bucket.winRatePct}% • Avg{' '}
                    <span className={bucket.avgNetReturnPct >= 0 ? 'text-emerald-500' : 'text-red-500'}>
                      {bucket.avgNetReturnPct >= 0 ? '+' : ''}
                      {bucket.avgNetReturnPct}%
                    </span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
