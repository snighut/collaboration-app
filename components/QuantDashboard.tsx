'use client'

import { useState } from 'react';
import { Plus, Trash2, ChevronDown, ChevronUp, Database, RefreshCw, Newspaper } from 'lucide-react';
import { OpportunitySortBy } from '@/lib/quantTypes';

interface QuantDashboardProps {
  sortBy: OpportunitySortBy;
  onSortByChange: (sortBy: OpportunitySortBy) => void;
  sortOrder: 'asc' | 'desc';
  onSortOrderChange: (sortOrder: 'asc' | 'desc') => void;
  feedStatus: string;
  dataMode: 'live' | 'simulated';
  marketStatusLabel: string;
  lastUpdateLabel: string;
  quantStatus: string;
  quantConnected: boolean;
  watchlistPersisted: boolean;
  benchmark: { symbol: string; momentum20dPct: number | null } | null;
  failedSymbols: Array<{ symbol: string; reason: string }>;
  isCapturing: boolean;
  isSyncingSignals: boolean;
  captureStatus: string | null;
  onCaptureSnapshots: () => void;
  onSyncSignals: () => void;
  onRefreshOpportunities: () => void;
  tickers: string[];
  onAddTicker: (ticker: string) => void;
  onRemoveTicker: (ticker: string) => void;
}

export default function QuantDashboard({
  sortBy,
  onSortByChange,
  sortOrder,
  onSortOrderChange,
  feedStatus,
  dataMode,
  marketStatusLabel,
  lastUpdateLabel,
  quantStatus,
  quantConnected,
  watchlistPersisted,
  benchmark,
  failedSymbols,
  isCapturing,
  isSyncingSignals,
  captureStatus,
  onCaptureSnapshots,
  onSyncSignals,
  onRefreshOpportunities,
  tickers,
  onAddTicker,
  onRemoveTicker,
}: QuantDashboardProps) {
  const [tickerInput, setTickerInput] = useState('');

  const handleAddTicker = () => {
    const normalized = tickerInput.trim().toUpperCase();
    if (!normalized) return;
    if (!/^[A-Z0-9.\-^]{1,12}$/.test(normalized)) return;
    if (tickers.includes(normalized)) {
      setTickerInput('');
      return;
    }
    onAddTicker(normalized);
    setTickerInput('');
  };

  return (
    <section className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-4 sm:p-5">
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 mb-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold">Quant High/Low & Order Flow Dashboard</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            5-pillar valuation combining High/Low ranges, order inflow/outflow, Reddit sentiment, CEO/SEC/news signals, and your theses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-400">Rank by:</span>
          <select
            value={sortBy}
            onChange={(e) => onSortByChange(e.target.value as OpportunitySortBy)}
            className="px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs sm:text-sm"
          >
            <option value="score">Opportunity Score</option>
            <option value="range52w">52w High/Low Position</option>
            <option value="inflow">Order Inflow (5d Buy %)</option>
            <option value="upside">Upside to 52w High</option>
            <option value="price">Price</option>
          </select>
          <button
            onClick={() => onSortOrderChange(sortOrder === 'asc' ? 'desc' : 'asc')}
            className="p-1.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-gray-50 dark:hover:bg-slate-800"
            title={sortOrder === 'asc' ? 'Ascending (lowest first)' : 'Descending (highest first)'}
          >
            {sortOrder === 'desc' ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>

          <button
            onClick={onRefreshOpportunities}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-gray-50 dark:hover:bg-slate-700 text-xs font-medium"
          >
            <RefreshCw size={14} />
            Refresh
          </button>

          <button
            onClick={onSyncSignals}
            disabled={isSyncingSignals || tickers.length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-medium"
            title="Fetch & score latest Reddit tracker, Yahoo News RSS, and SEC EDGAR filings into Postgres"
          >
            <Newspaper size={14} />
            {isSyncingSignals ? 'Syncing Signals...' : 'Sync Reddit & News'}
          </button>

          <button
            onClick={onCaptureSnapshots}
            disabled={isCapturing || tickers.length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-medium"
            title="Persist OHLCV bars, order flow, and point-in-time feature snapshots to PostgreSQL"
          >
            <Database size={14} />
            {isCapturing ? 'Capturing...' : 'Capture Snapshot'}
          </button>
        </div>
      </div>

      <div className="my-4 flex flex-wrap gap-2">
        <div className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
          <span className={`w-2 h-2 rounded-full ${quantConnected ? 'bg-emerald-500' : 'bg-red-500'}`} />
          <span>{quantStatus}</span>
        </div>

        <div className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
          <span className={`w-2 h-2 rounded-full ${watchlistPersisted ? 'bg-indigo-500' : 'bg-amber-500'}`} />
          <span>Watchlist: {watchlistPersisted ? 'Postgres Synced' : 'Local Session'}</span>
        </div>

        {benchmark && (
          <div className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
            <span>
              Benchmark {benchmark.symbol} 20d:{' '}
              <strong
                className={
                  (benchmark.momentum20dPct ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }
              >
                {benchmark.momentum20dPct !== null
                  ? `${benchmark.momentum20dPct >= 0 ? '+' : ''}${benchmark.momentum20dPct.toFixed(2)}%`
                  : 'n/a'}
              </strong>
            </span>
          </div>
        )}

        <div className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
          <span className={`w-2 h-2 rounded-full ${dataMode === 'live' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          <span>{feedStatus}</span>
        </div>

        <div className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
          <span>{marketStatusLabel} • {lastUpdateLabel}</span>
        </div>
      </div>

      {captureStatus && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200">
          {captureStatus}
        </div>
      )}

      {failedSymbols.length > 0 && (
        <div className="mb-3 px-3 py-2 rounded-lg text-xs bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
          <strong>Unavailable tickers (no synthetic fallback):</strong>{' '}
          {failedSymbols.map((item) => `${item.symbol} (${item.reason})`).join(', ')}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          value={tickerInput}
          onChange={(event) => setTickerInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              handleAddTicker();
            }
          }}
          placeholder="Add ticker (e.g., NVDA, BRK-B, SPY)"
          className="w-full sm:w-72 px-3 py-2 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
        />
        <button
          onClick={handleAddTicker}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium"
        >
          <Plus size={16} />
          Add Ticker
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {tickers.map((ticker) => (
          <span
            key={ticker}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
          >
            {ticker}
            <button
              onClick={() => onRemoveTicker(ticker)}
              className="text-slate-500 hover:text-red-500 dark:text-slate-300 dark:hover:text-red-400"
              aria-label={`Remove ${ticker}`}
            >
              <Trash2 size={13} />
            </button>
          </span>
        ))}
      </div>
    </section>
  );
}
