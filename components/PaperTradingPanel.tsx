'use client'

import { useCallback, useEffect, useState } from 'react';
import { Play, Plus, RefreshCw, X } from 'lucide-react';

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

interface OptionContractSpec {
  contractSymbol?: string;
  expirationDate: string;
  strike: number;
  shortStrike?: number;
  strategy?: 'OUTRIGHT' | 'BEAR_PUT_SPREAD';
  optionType: 'CALL' | 'PUT';
  multiplier: number;
}

interface PaperPosition {
  id: string;
  symbol: string;
  instrumentType: 'EQUITY' | 'OPTION' | string;
  optionContract?: OptionContractSpec | null;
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
  instrumentType?: string;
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

interface PolicyMeta {
  policyId: string;
  strategyType: 'ROTATION_20D' | 'LEADER_PULLBACK_20D' | 'BEAR_PUT_SPREAD_R12' | 'SWING_BASELINE';
  usesSpy200Overlay: boolean;
  usesR12MacroGate?: boolean;
  topK: number | null;
  rebalanceIntervalDays: number | null;
  lastFilledOrderAt: string | null;
  nextRebalanceInDays: number | null;
  rebalanceDue: boolean;
}

interface PaperTradingPanelProps {
  tickers: string[];
  activePortfolioId: string | null;
  onSelectPortfolio: (id: string | null) => void;
  refreshSignal: number;
}

const POLICY_OPTIONS = [
  {
    id: 'leader-pullback-top6-20d-spy200',
    label: '12m Leader Pullback + SPY200 (Champion)',
    defaultName: '12m Leader Pullback (Trap-Proof + SPY200)',
    defaultMaxPositionPct: 0.2,
    allowOptions: false,
  },
  {
    id: 'rotation-top6-20d-spy200',
    label: '20d Quality Dip + SPY200',
    defaultName: 'Top-6 Rotation (HL+Flow+SPY200)',
    defaultMaxPositionPct: 0.2,
    allowOptions: false,
  },
  {
    id: 'bear-put-spread-r12-30d',
    label: 'R12 Bear Put Debit Spread (60-DTE)',
    defaultName: 'Bear Put Debit Spread Bot (R12 Strict, 60-DTE)',
    defaultMaxPositionPct: 0.05,
    allowOptions: true,
  },
  {
    id: 'bear-put-spread-r12-20d',
    label: 'R12 Bear Put Debit Spread — Fast 20d (45-DTE)',
    defaultName: 'Bear Put Debit Spread Bot (R12 Strict, 45-DTE)',
    defaultMaxPositionPct: 0.05,
    allowOptions: true,
  },
  {
    id: 'baseline-v1',
    label: 'Baseline Swing Control (-8% SL / +18% TP)',
    defaultName: 'Baseline High/Low + Flow Bot',
    defaultMaxPositionPct: 0.1,
    allowOptions: false,
  },
] as const;

function formatPolicyShort(policyId: string): string {
  if (policyId === 'leader-pullback-top6-20d-spy200') return '12m Leader · SPY200';
  if (policyId === 'leader-pullback-top6-20d') return '12m Leader';
  if (policyId === 'rotation-top6-20d-spy200') return '20d Quality Dip · SPY200';
  if (policyId === 'rotation-top6-20d') return '20d Quality Dip';
  if (policyId === 'bear-put-spread-r12-30d') return 'R12 Bear Put · 60-DTE';
  if (policyId === 'bear-put-spread-r12-20d') return 'R12 Bear Put · 45-DTE';
  return 'Swing Control';
}

function fmtUsd(value: number): string {
  return value.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  });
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

  // Quiet drawers for Create Bot & Manual Trade
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showTradeForm, setShowTradeForm] = useState(false);
  const [newPolicyId, setNewPolicyId] = useState<string>('leader-pullback-top6-20d-spy200');
  const [newName, setNewName] = useState('12m Leader Pullback (Trap-Proof + SPY200)');
  const [newCash, setNewCash] = useState('100000');

  const [tradeSymbol, setTradeSymbol] = useState(tickers[0] ?? 'MSFT');
  const [tradeAmount, setTradeAmount] = useState('5000');

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (tickers.length > 0 && !tickers.includes(tradeSymbol)) {
      setTradeSymbol(tickers[0]);
    }
  }, [tickers, tradeSymbol]);

  const loadPortfolios = useCallback(async () => {
    try {
      const res = await fetch('/api/stock/paper', { cache: 'no-store' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err?.message || err?.error || 'Paper-trading unavailable');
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

  const activeBot = portfolios.find((p) => p.id === activePortfolioId) ?? null;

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
            allowOptions: selectedOpt.allowOptions,
          },
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.message || payload?.error || 'Failed to create bot');
      setStatusMessage(`Created "${payload.name}" (${fmtUsd(payload.startingCash)}).`);
      setShowCreateForm(false);
      await loadPortfolios();
      onSelectPortfolio(payload.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create bot');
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
      if (!res.ok) throw new Error(payload?.message || payload?.error || 'Policy step failed');

      if (payload?.regime?.usesR12MacroGate && !payload?.regime?.r12BearPutGateActive) {
        setStatusMessage(payload.regime.bearPutGateReason || 'R12 gate is off — bot stayed 100% cash.');
      } else {
        const count = Array.isArray(payload.actions) ? payload.actions.length : 0;
        const cadence =
          payload?.rebalanceExecuted === false && payload?.nextRebalanceInDays != null
            ? ` · M2M only (next rotation in ${payload.nextRebalanceInDays}d)`
            : '';
        setStatusMessage(`Step completed (${count} actions evaluated${cadence}).`);
      }
      await Promise.all([loadPortfolios(), loadActiveDetails()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Policy step failed');
    } finally {
      setIsBusy(false);
    }
  };

  const handleManualBuy = async () => {
    if (!activePortfolioId) return;
    const notionalUsd = Number(tradeAmount);
    if (!Number.isFinite(notionalUsd) || notionalUsd < 50) {
      setError('Enter an allocation of at least $50.');
      return;
    }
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
            symbol: tradeSymbol.trim().toUpperCase(),
            side: 'BUY',
            notionalUsd,
            instrumentType: 'EQUITY',
            rationale: `Manual simulated buy ($${notionalUsd})`,
          },
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reasons = Array.isArray(payload?.reasons) ? payload.reasons.join(' ') : '';
        throw new Error(reasons || payload?.message || payload?.error || 'Order blocked');
      }
      setStatusMessage(
        `Filled BUY ${payload.order?.quantity} ${tradeSymbol} @ $${payload.order?.fillPrice}.`,
      );
      setShowTradeForm(false);
      await Promise.all([loadPortfolios(), loadActiveDetails()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manual trade failed');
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
            optionContract: pos.optionContract ?? undefined,
            rationale: 'Manual close (logged as RL episode)',
          },
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.message || payload?.error || 'Close failed');
      setStatusMessage(`Closed ${pos.symbol} @ $${payload?.order?.fillPrice}.`);
      await Promise.all([loadPortfolios(), loadActiveDetails()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close position');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 4-Bot Summary Selector Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {portfolios.map((bot) => {
          const isSelected = bot.id === activePortfolioId;
          const isBearBot = bot.policyId.startsWith('bear-put-');
          return (
            <button
              key={bot.id}
              onClick={() => onSelectPortfolio(bot.id)}
              className={`text-left rounded-xl p-4 border transition ${
                isSelected
                  ? 'bg-white dark:bg-zinc-900 border-zinc-900 dark:border-zinc-200'
                  : 'bg-white/60 dark:bg-zinc-900/50 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {formatPolicyShort(bot.policyId)}
                </span>
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  {bot.openPositionsCount === 0 && isBearBot
                    ? 'Dormant'
                    : `${bot.openPositionsCount} open`}
                </span>
              </div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mt-1 truncate">
                {bot.name}
              </p>
              <div className="flex items-baseline justify-between mt-3 tabular-nums">
                <span className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                  {fmtUsd(bot.estimatedEquity)}
                </span>
                <span
                  className={`text-xs font-medium ${
                    bot.totalReturnPct > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : bot.totalReturnPct < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-zinc-400'
                  }`}
                >
                  {bot.totalReturnPct >= 0 ? '+' : ''}
                  {bot.totalReturnPct.toFixed(2)}%
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Bot Detail Container */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              {activeBot?.name ?? 'Paper Trading Bots'}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {policyMeta?.strategyType === 'BEAR_PUT_SPREAD_R12'
                ? '60-DTE 0.98/0.86 Bear Put Debit Spreads · strictly gated on R12 (10Y-2Y curve inverted in 12m + SPY < 200D) · stays 100% cash otherwise.'
                : policyMeta?.strategyType === 'LEADER_PULLBACK_20D'
                  ? `Top-${policyMeta.topK ?? 6} 12m leaders (>SMA200) on 30d pullbacks · 50% cash / 25% GLD bear overlay · ${policyMeta.rebalanceDue ? 'rebalance due' : `next rotation in ${policyMeta.nextRebalanceInDays}d`}.`
                  : policyMeta?.strategyType === 'ROTATION_20D'
                    ? `Top-${policyMeta.topK ?? 6} High/Low + Order Flow + CEO tone · 50% cash / 25% GLD bear overlay · ${policyMeta.rebalanceDue ? 'rebalance due' : `next rotation in ${policyMeta.nextRebalanceInDays}d`}.`
                    : 'Automated weekday close mark-to-market with realistic slippage fills and RL episode logging.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activePortfolioId && (
              <>
                <button
                  onClick={() => handleRunPolicyStep(false)}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 transition"
                >
                  <Play size={12} />
                  {isBusy ? 'Running…' : 'Run Step'}
                </button>
                {(policyMeta?.strategyType === 'ROTATION_20D' ||
                  policyMeta?.strategyType === 'LEADER_PULLBACK_20D') &&
                  !policyMeta.rebalanceDue && (
                    <button
                      onClick={() => handleRunPolicyStep(true)}
                      disabled={isBusy}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                    >
                      Force Rebalance
                    </button>
                  )}
                <button
                  onClick={() => {
                    setShowTradeForm((v) => !v);
                    setShowCreateForm(false);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  Manual Trade
                </button>
              </>
            )}

            <button
              onClick={() => {
                setShowCreateForm((v) => !v);
                setShowTradeForm(false);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              <Plus size={12} />
              New Bot
            </button>

            <button
              onClick={() => Promise.all([loadPortfolios(), loadActiveDetails()])}
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              title="Refresh portfolios"
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        {/* Status / Error Callouts (Subtle Left-Border Style) */}
        {error && (
          <div className="border-l-2 border-rose-500 pl-3 py-0.5 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="border-l-2 border-zinc-400 dark:border-zinc-600 pl-3 py-0.5 text-xs text-zinc-600 dark:text-zinc-300">
            {statusMessage}
          </div>
        )}

        {/* Collapsible Create Bot Drawer */}
        {showCreateForm && (
          <div className="rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Create Paper-Trading Bot
              </span>
              <button
                onClick={() => setShowCreateForm(false)}
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X size={14} />
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
              <select
                value={newPolicyId}
                onChange={(e) => {
                  const id = e.target.value;
                  setNewPolicyId(id);
                  const opt = POLICY_OPTIONS.find((o) => o.id === id);
                  if (opt) setNewName(opt.defaultName);
                }}
                className="lg:col-span-5 px-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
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
                placeholder="Bot name"
                className="lg:col-span-3 px-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              />
              <input
                type="number"
                value={newCash}
                onChange={(e) => setNewCash(e.target.value)}
                placeholder="Starting cash"
                className="lg:col-span-2 px-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              />
              <button
                onClick={handleCreatePortfolio}
                disabled={isBusy}
                className="lg:col-span-2 px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium disabled:opacity-50"
              >
                Create
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Manual Simulated Trade Drawer (User picks their own amount) */}
        {showTradeForm && activePortfolioId && (
          <div className="rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Simulate Manual Buy in {activeBot?.name}
              </span>
              <button
                onClick={() => setShowTradeForm(false)}
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X size={14} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={tradeSymbol}
                onChange={(e) => setTradeSymbol(e.target.value)}
                className="px-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              >
                {tickers.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={50}
                step={500}
                value={tradeAmount}
                onChange={(e) => setTradeAmount(e.target.value)}
                placeholder="USD amount"
                className="w-36 px-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 tabular-nums"
              />
              <button
                onClick={handleManualBuy}
                disabled={isBusy}
                className="px-3.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium disabled:opacity-50"
              >
                Place Simulated Buy
              </button>
            </div>
          </div>
        )}

        {/* Clean Tabular KPI Strip */}
        {metrics && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 py-4 border-y border-zinc-100 dark:border-zinc-800 tabular-nums">
            <div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Total Equity</p>
              <p className="text-base font-semibold text-zinc-900 dark:text-zinc-50 mt-0.5">
                {fmtUsd(metrics.equity.totalEquity)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Cash Available</p>
              <p className="text-base font-semibold text-zinc-900 dark:text-zinc-50 mt-0.5">
                {fmtUsd(metrics.equity.cashBalance)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Return</p>
              <p
                className={`text-base font-semibold mt-0.5 ${
                  metrics.equity.totalReturnPct > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : metrics.equity.totalReturnPct < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-zinc-900 dark:text-zinc-50'
                }`}
              >
                {metrics.equity.totalReturnPct >= 0 ? '+' : ''}
                {metrics.equity.totalReturnPct.toFixed(2)}%
              </p>
            </div>
            <div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Win Rate</p>
              <p className="text-base font-semibold text-zinc-900 dark:text-zinc-50 mt-0.5">
                {metrics.performance.closedTradesCount > 0
                  ? `${metrics.performance.winRatePct}%`
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Profit Factor</p>
              <p className="text-base font-semibold text-zinc-900 dark:text-zinc-50 mt-0.5">
                {metrics.performance.closedTradesCount > 0
                  ? metrics.performance.profitFactor
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Closed Episodes</p>
              <p className="text-base font-semibold text-zinc-900 dark:text-zinc-50 mt-0.5">
                {metrics.performance.closedTradesCount}
              </p>
            </div>
          </div>
        )}

        {/* Open Positions & Recent Orders */}
        {activePortfolioId && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-3">
                Open Positions ({openPositions.length})
              </h3>
              {openPositions.length === 0 ? (
                <p className="text-xs text-zinc-400 py-6 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg text-center">
                  {policyMeta?.strategyType === 'BEAR_PUT_SPREAD_R12'
                    ? '100% Cash — R12 macro bear gate is off (no active bear put spreads).'
                    : 'No open positions yet. Click Run Step to evaluate entries.'}
                </p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg">
                  {openPositions.map((pos) => (
                    <div
                      key={pos.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs tabular-nums"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 mr-2">
                          {pos.symbol}
                        </span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          {pos.instrumentType === 'OPTION' && pos.optionContract
                            ? `${pos.quantity}x ${pos.optionContract.strike}/${pos.optionContract.shortStrike ?? ''}P @ $${pos.avgEntryPrice.toFixed(2)}`
                            : `${pos.quantity} sh @ $${pos.avgEntryPrice.toFixed(2)}`}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`font-medium ${
                            pos.unrealizedPnl > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : pos.unrealizedPnl < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-zinc-500'
                          }`}
                        >
                          {pos.unrealizedPnl >= 0 ? '+' : ''}
                          {fmtUsd(pos.unrealizedPnl)}
                        </span>
                        <button
                          onClick={() => handleClosePosition(pos)}
                          disabled={isBusy}
                          className="text-[11px] font-medium text-zinc-400 hover:text-rose-500 transition disabled:opacity-50"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-3">
                Recent Orders ({recentOrders.length}) · Episodes ({recentEpisodes.length})
              </h3>
              {recentOrders.length === 0 ? (
                <p className="text-xs text-zinc-400 py-6 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg text-center">
                  No simulated orders recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg max-h-64 overflow-y-auto">
                  {recentOrders.slice(0, 12).map((ord) => (
                    <div
                      key={ord.id}
                      className="px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 tabular-nums"
                    >
                      <div className="min-w-0 truncate">
                        <span
                          className={`font-medium mr-2 ${
                            ord.status === 'REJECTED'
                              ? 'text-amber-600 dark:text-amber-400'
                              : ord.side === 'BUY'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {ord.status === 'REJECTED' ? 'Blocked' : ord.side === 'BUY' ? 'Buy' : 'Sell'}
                        </span>
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 mr-1.5">
                          {ord.symbol}
                        </span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          {ord.quantity} @ ${ord.fillPrice.toFixed(2)}
                        </span>
                      </div>
                      <span className="text-[11px] text-zinc-400 shrink-0">
                        {new Date(ord.decisionTs).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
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
          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-3">
              Signal Attribution (Closed Episodes)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
              {metrics.attribution.map((bucket) => (
                <div
                  key={bucket.label}
                  className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800"
                >
                  <p className="font-medium text-zinc-800 dark:text-zinc-200">{bucket.label}</p>
                  <p className="text-zinc-500 dark:text-zinc-400 mt-1">
                    {bucket.trades} trades · {bucket.winRatePct}% win ·{' '}
                    <span
                      className={
                        bucket.avgNetReturnPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {bucket.avgNetReturnPct >= 0 ? '+' : ''}
                      {bucket.avgNetReturnPct}%
                    </span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
