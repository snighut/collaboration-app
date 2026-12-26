'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  Database,
  Newspaper,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { PricePoint } from '@/lib/stockAnalysis';
import {
  MacroRegimeResponse,
  OpportunitiesResponse,
  OpportunitySortBy,
  TickerOpportunitySnapshot,
} from '@/lib/quantTypes';
import StockFocusPanel, {
  humanSignalLabel,
  signalDotClass,
} from '@/components/StockFocusPanel';
import ThesisModal from '@/components/ThesisModal';
import CorporateEventModal from '@/components/CorporateEventModal';
import PaperTradingPanel from '@/components/PaperTradingPanel';
import Footer from '@/components/Footer';

const MAX_POINTS = 240;
const OPPORTUNITIES_POLL_INTERVAL_MS = 60_000;
const DEFAULT_TICKERS = ['MSFT', 'AAPL', 'TGT', 'CLX', 'ADBE', 'BRK-B'];

type ListFilter = 'all' | 'top6' | 'held' | 'weak';

function mergeSeries(existing: PricePoint[], incoming: PricePoint[]): PricePoint[] {
  if (incoming.length === 0) return existing;
  const merged = new Map<number, number>();
  for (const pt of existing) merged.set(pt.timestamp, pt.price);
  for (const pt of incoming) merged.set(pt.timestamp, pt.price);
  return [...merged.entries()]
    .sort((a, b) => a[0] - b[0])
    .slice(-MAX_POINTS)
    .map(([timestamp, price]) => ({ timestamp, price }));
}

export default function StockAnalysisPage() {
  const router = useRouter();

  const [tickers, setTickers] = useState<string[]>(DEFAULT_TICKERS);
  const [watchlistPersisted, setWatchlistPersisted] = useState(false);
  const [isStreaming, setIsStreaming] = useState(true);
  const [marketStatusLabel, setMarketStatusLabel] = useState('Market status');
  const [lastUpdateAt, setLastUpdateAt] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<OpportunitySortBy>('score');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [priceSeriesByTicker, setPriceSeriesByTicker] = useState<Record<string, PricePoint[]>>({});

  // Core data state
  const [opportunities, setOpportunities] = useState<TickerOpportunitySnapshot[]>([]);
  const [macroRegime, setMacroRegime] = useState<MacroRegimeResponse | null>(null);
  const [failedSymbols, setFailedSymbols] = useState<Array<{ symbol: string; reason: string }>>([]);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const userSelectedRef = useRef(false);
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Quiet Tools drawer & modals
  const [showTools, setShowTools] = useState(false);
  const [tickerInput, setTickerInput] = useState('');
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSyncingSignals, setIsSyncingSignals] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [thesisModalSymbol, setThesisModalSymbol] = useState<string | null>(null);
  const [corpModalSymbol, setCorpModalSymbol] = useState<string | null>(null);

  // Tabs & active bot hydration
  const [activeTab, setActiveTab] = useState<'scanner' | 'paper'>('scanner');
  const [activePortfolioId, setActivePortfolioId] = useState<string | null>(null);
  const [botCount, setBotCount] = useState<number>(0);
  const [heldSymbols, setHeldSymbols] = useState<Set<string>>(new Set());
  const [paperRefreshTick, setPaperRefreshTick] = useState(0);

  const hydratedLiveTickersRef = useRef<Set<string>>(new Set());

  // 1. Load persistent watchlist
  useEffect(() => {
    let active = true;
    fetch('/api/stock/watchlist', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active || !payload) return;
        setWatchlistPersisted(true);
        const items: Array<{ symbol: string }> = Array.isArray(payload.items) ? payload.items : [];
        if (items.length > 0) setTickers(items.map((i) => i.symbol));
      })
      .catch(() => {
        if (active) setWatchlistPersisted(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 2. Load live Macro & FRED 12m/18m/24m Recession Regime
  useEffect(() => {
    let active = true;
    const loadMacro = () => {
      fetch('/api/stock/macro-regime', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload: MacroRegimeResponse | null) => {
          if (active && payload && payload.spy) setMacroRegime(payload);
        })
        .catch(() => {
          // Non-blocking
        });
    };
    loadMacro();
    const id = setInterval(loadMacro, 5 * 60_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  // 3. Hydrate active bots & held tickers
  useEffect(() => {
    let active = true;
    const loadPortfolios = async () => {
      try {
        const res = await fetch('/api/stock/paper', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const items: Array<{ id: string; name: string; policyId: string }> = Array.isArray(data?.items)
          ? data.items
          : [];
        if (!active) return;
        setBotCount(items.length);
        if (items.length === 0) return;

        const chosen =
          items.find((p) => p.id === activePortfolioId) ??
          items.find((p) => p.policyId === 'leader-pullback-top6-20d-spy200') ??
          items[0];
        if (!activePortfolioId) setActivePortfolioId(chosen.id);

        const detailRes = await fetch(
          `/api/stock/paper?portfolioId=${encodeURIComponent(chosen.id)}`,
          { cache: 'no-store' },
        );
        if (!detailRes.ok || !active) return;
        const detail = await detailRes.json();
        const openPos: Array<{ symbol: string }> = Array.isArray(detail?.details?.openPositions)
          ? detail.details.openPositions
          : [];
        setHeldSymbols(new Set(openPos.map((p) => p.symbol)));
      } catch {
        // Non-blocking
      }
    };
    loadPortfolios();
    return () => {
      active = false;
    };
  }, [activePortfolioId, paperRefreshTick]);

  // 4. Fetch ranked opportunities
  const fetchOpportunities = useCallback(async () => {
    if (tickers.length === 0) {
      setOpportunities([]);
      setFailedSymbols([]);
      return;
    }
    try {
      const qs = new URLSearchParams({
        symbols: tickers.join(','),
        sortBy,
        sortOrder,
        includeIntraday: 'true',
      });
      const res = await fetch(`/api/stock/opportunities?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as OpportunitiesResponse;
      const rankedItems = Array.isArray(payload.ranked) ? payload.ranked : [];
      setOpportunities(rankedItems);
      setFailedSymbols(Array.isArray(payload.failed) ? payload.failed : []);
      setLastUpdateAt(payload.timestamp || Date.now());

      const states = rankedItems
        .map((i) => (i.meta?.marketState ?? 'UNKNOWN').toUpperCase())
        .filter((s) => s !== 'UNKNOWN');
      if (states.some((s) => s === 'REGULAR')) setMarketStatusLabel('Market Open');
      else if (states.some((s) => ['PRE', 'POST', 'PREPRE', 'POSTPOST'].includes(s))) {
        setMarketStatusLabel('Extended Hours');
      } else if (states.length > 0 && states.every((s) => s === 'CLOSED')) {
        setMarketStatusLabel('Market Closed');
      }
    } catch {
      // Keep previous list on transient blip
    }
  }, [tickers, sortBy, sortOrder]);

  useEffect(() => {
    fetchOpportunities();
    if (!isStreaming) return;
    const id = setInterval(fetchOpportunities, OPPORTUNITIES_POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [fetchOpportunities, isStreaming]);

  // 5. Intraday 1D series for active selected ticker only (saves bandwidth & keeps UI snappy)
  useEffect(() => {
    if (!isStreaming || !selectedSymbol) return;
    const sym = selectedSymbol;
    const fetchOneIntraday = async () => {
      const mode = hydratedLiveTickersRef.current.has(sym) ? 'latest' : 'historical';
      try {
        const res = await fetch(
          `/api/stock/prices?symbols=${encodeURIComponent(sym)}&mode=${mode}`,
          { cache: 'no-store' },
        );
        if (!res.ok) return;
        const payload = await res.json();
        const incoming: PricePoint[] = payload?.data?.[sym] ?? [];
        if (incoming.length === 0) return;
        setPriceSeriesByTicker((prev) => {
          const curr = prev[sym] ?? [];
          const nextPts =
            !hydratedLiveTickersRef.current.has(sym) || curr.length === 0
              ? incoming.slice(-MAX_POINTS)
              : mergeSeries(curr, incoming);
          hydratedLiveTickersRef.current.add(sym);
          return { ...prev, [sym]: nextPts };
        });
      } catch {
        // Non-blocking
      }
    };
    fetchOneIntraday();
    const id = setInterval(fetchOneIntraday, 30_000);
    return () => clearInterval(id);
  }, [isStreaming, selectedSymbol]);

  const opportunityBySymbol = useMemo(() => {
    const map: Record<string, TickerOpportunitySnapshot> = {};
    for (const item of opportunities) map[item.symbol] = item;
    return map;
  }, [opportunities]);

  const orderedSymbols = useMemo(() => {
    const rankedSymbols = opportunities.map((item) => item.symbol);
    const remaining = tickers.filter((t) => !rankedSymbols.includes(t));
    return [...rankedSymbols, ...remaining];
  }, [opportunities, tickers]);

  const rankBySymbol = useMemo(() => {
    const map: Record<string, number> = {};
    orderedSymbols.forEach((sym, i) => {
      map[sym] = i + 1;
    });
    return map;
  }, [orderedSymbols]);

  // Keep a valid default selected ticker (auto-follow #1 until user manually clicks a row)
  useEffect(() => {
    if (orderedSymbols.length === 0) {
      setSelectedSymbol(null);
      return;
    }
    if (!userSelectedRef.current || !selectedSymbol || !orderedSymbols.includes(selectedSymbol)) {
      setSelectedSymbol(orderedSymbols[0]);
    }
  }, [orderedSymbols, selectedSymbol]);

  const filteredSymbols = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return orderedSymbols.filter((sym) => {
      if (q && !sym.includes(q)) return false;
      const opp = opportunityBySymbol[sym];
      const rank = rankBySymbol[sym] ?? 999;
      if (listFilter === 'top6') return rank <= 6 && !opp?.scoring.fallingKnifeFlag;
      if (listFilter === 'held') return heldSymbols.has(sym);
      if (listFilter === 'weak') {
        return Boolean(
          opp?.scoring.fallingKnifeFlag || opp?.scoring.actionLabel === 'AVOID',
        );
      }
      return true;
    });
  }, [orderedSymbols, searchQuery, listFilter, opportunityBySymbol, rankBySymbol, heldSymbols]);

  const handleAddTicker = async () => {
    const normalized = tickerInput.trim().toUpperCase();
    if (!normalized || !/^[A-Z0-9.\-^]{1,12}$/.test(normalized)) return;
    setTickerInput('');
    if (tickers.includes(normalized)) {
      setSelectedSymbol(normalized);
      return;
    }
    setTickers((prev) => [normalized, ...prev]);
    setSelectedSymbol(normalized);
    if (watchlistPersisted) {
      try {
        await fetch('/api/stock/watchlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: normalized }),
        });
      } catch {
        // Optimistic update kept
      }
    }
  };

  const handleRemoveTicker = async (symbolToRemove: string) => {
    setTickers((prev) => prev.filter((t) => t !== symbolToRemove));
    if (watchlistPersisted) {
      try {
        await fetch(`/api/stock/watchlist?symbol=${encodeURIComponent(symbolToRemove)}`, {
          method: 'DELETE',
        });
      } catch {
        // Optimistic update kept
      }
    }
  };

  const handleSyncSignals = async () => {
    setIsSyncingSignals(true);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/stock/signals/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: tickers,
          includeReddit: true,
          includeNews: true,
          includeSec: true,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.message || payload?.error || 'Sync failed');
      const inserted = Array.isArray(payload.results)
        ? payload.results.reduce((s: number, r: { inserted?: number }) => s + Number(r.inserted || 0), 0)
        : 0;
      setStatusNotice(`Synced ${payload.syncedCount} tickers (${inserted} new docs).`);
      await fetchOpportunities();
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Unable to sync signals');
    } finally {
      setIsSyncingSignals(false);
    }
  };

  const handleCaptureSnapshots = async () => {
    setIsCapturing(true);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/stock/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: tickers,
          includeIntraday: true,
          includeOptionsFlow: false,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.message || payload?.error || 'Capture failed');
      setStatusNotice(`Captured ${payload.capturedCount} snapshots.`);
      await fetchOpportunities();
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Unable to capture snapshots');
    } finally {
      setIsCapturing(false);
    }
  };

  const lastUpdateLabel = lastUpdateAt
    ? new Date(lastUpdateAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  const activeModalOpportunity = thesisModalSymbol
    ? opportunityBySymbol[thesisModalSymbol] ?? null
    : null;

  const fred = macroRegime?.fredMacro ?? null;
  const forecast = fred?.recessionForecast ?? null;

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      {/* Calm Single-Row Header */}
      <header className="h-14 border-b border-zinc-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition"
          >
            <ArrowLeft size={15} />
            <span className="hidden sm:inline">Home</span>
          </button>

          <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Markets
          </span>

          <nav className="inline-flex items-center bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-0.5">
            <button
              onClick={() => setActiveTab('scanner')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                activeTab === 'scanner'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              Scanner
            </button>
            <button
              onClick={() => setActiveTab('paper')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                activeTab === 'paper'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              Bots{botCount > 0 ? ` (${botCount})` : ''}
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden md:inline text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {marketStatusLabel}
            {lastUpdateLabel ? ` · ${lastUpdateLabel}` : ''}
          </span>

          <button
            onClick={() => setShowTools((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition ${
              showTools
                ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
            }`}
          >
            <SlidersHorizontal size={13} />
            Tools
          </button>
        </div>
      </header>

      {/* Compact 1-Line Live Macro & Recession Strip */}
      {macroRegime && (
        <div className="border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/40 px-4 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-xs tabular-nums">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span className="text-zinc-600 dark:text-zinc-300">
                <span className="font-medium text-zinc-900 dark:text-zinc-100">SPY</span>{' '}
                {macroRegime.spy.price !== null ? `$${macroRegime.spy.price.toFixed(2)}` : '—'}{' '}
                <span
                  className={
                    macroRegime.spy.aboveSma200
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }
                >
                  ({macroRegime.spy.priceVsSma200Pct !== null
                    ? `${macroRegime.spy.priceVsSma200Pct >= 0 ? '+' : ''}${macroRegime.spy.priceVsSma200Pct.toFixed(2)}%`
                    : '—'}{' '}
                  vs 200D)
                </span>
              </span>

              {forecast && (
                <span className="text-zinc-500 dark:text-zinc-400">
                  Recession risk:{' '}
                  <span className="text-zinc-800 dark:text-zinc-200 font-medium">
                    12m {forecast.m12.nberRecessionProbPct.toFixed(0)}%
                  </span>
                  {' · '}
                  <span
                    className={
                      forecast.m18.riskLevel !== 'NORMAL'
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : 'text-zinc-800 dark:text-zinc-200 font-medium'
                    }
                  >
                    18m {forecast.m18.nberRecessionProbPct.toFixed(0)}%
                  </span>
                  {' · '}
                  <span
                    className={
                      forecast.m24.riskLevel !== 'NORMAL'
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : 'text-zinc-800 dark:text-zinc-200 font-medium'
                    }
                  >
                    24m {forecast.m24.nberRecessionProbPct.toFixed(0)}%
                  </span>
                </span>
              )}
            </div>

            {fred && (
              <div className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    fred.bearPutGateActive ? 'bg-rose-500' : 'bg-zinc-400 dark:bg-zinc-600'
                  }`}
                />
                <span>
                  R12 Bear Puts:{' '}
                  <span
                    className={
                      fred.bearPutGateActive
                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                        : 'text-zinc-700 dark:text-zinc-300 font-medium'
                    }
                  >
                    {fred.bearPutGateActive ? 'Active' : 'Off (Cash)'}
                  </span>
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Watchlist & Sync Tools Drawer (Hidden by Default) */}
      {showTools && (
        <div className="border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 sm:px-6 py-4">
          <div className="max-w-7xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <input
                  value={tickerInput}
                  onChange={(e) => setTickerInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTicker();
                    }
                  }}
                  placeholder="Add ticker (e.g. NVDA)"
                  className="w-48 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-xs focus:outline-none focus:border-zinc-400"
                />
                <button
                  onClick={handleAddTicker}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium hover:opacity-90 transition"
                >
                  <Plus size={13} />
                  Add
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={fetchOpportunities}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  <RefreshCw size={12} />
                  Refresh
                </button>
                <button
                  onClick={handleSyncSignals}
                  disabled={isSyncingSignals || tickers.length === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  <Newspaper size={12} />
                  {isSyncingSignals ? 'Syncing…' : 'Sync News & Reddit'}
                </button>
                <button
                  onClick={handleCaptureSnapshots}
                  disabled={isCapturing || tickers.length === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  <Database size={12} />
                  {isCapturing ? 'Saving…' : 'Capture Snapshot'}
                </button>
                <button
                  onClick={() => setIsStreaming((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  {isStreaming ? <Pause size={12} /> : <Play size={12} />}
                  {isStreaming ? 'Pause polling' : 'Resume polling'}
                </button>
              </div>
            </div>

            {statusNotice && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">{statusNotice}</p>
            )}

            {failedSymbols.length > 0 && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                Unavailable: {failedSymbols.map((f) => `${f.symbol} (${f.reason})`).join(', ')}
              </p>
            )}

            <div className="flex flex-wrap gap-1.5">
              {tickers.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  {t}
                  <button
                    onClick={() => handleRemoveTicker(t)}
                    className="text-zinc-400 hover:text-rose-500 transition"
                    aria-label={`Remove ${t}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'paper' ? (
          <PaperTradingPanel
            tickers={tickers}
            activePortfolioId={activePortfolioId}
            onSelectPortfolio={setActivePortfolioId}
            refreshSignal={paperRefreshTick}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Calm Ranked Watchlist */}
            <section className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
              <div className="p-3.5 border-b border-zinc-100 dark:border-zinc-800 space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search
                      size={13}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
                    />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter ticker…"
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs focus:outline-none focus:border-zinc-400"
                    />
                  </div>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as OpportunitySortBy)}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none"
                    aria-label="Sort watchlist"
                  >
                    <option value="score">Score</option>
                    <option value="range52w">52W Range</option>
                    <option value="inflow">Order Flow</option>
                    <option value="upside">Upside</option>
                    <option value="price">Price</option>
                  </select>

                  <button
                    onClick={() => setSortOrder((o) => (o === 'desc' ? 'asc' : 'desc'))}
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                    title={sortOrder === 'desc' ? 'Highest first' : 'Lowest first'}
                  >
                    {sortOrder === 'desc' ? <ArrowDown size={13} /> : <ArrowUp size={13} />}
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {(
                    [
                      ['all', `All (${orderedSymbols.length})`],
                      ['top6', 'Top 6'],
                      ['held', `Held (${heldSymbols.size})`],
                      ['weak', 'Weak'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setListFilter(key)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                        listFilter === key
                          ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 max-h-[calc(100vh-230px)] overflow-y-auto">
                {filteredSymbols.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-400">
                    No matching tickers.
                  </div>
                ) : (
                  filteredSymbols.map((sym) => {
                    const opp = opportunityBySymbol[sym] ?? null;
                    const rank = rankBySymbol[sym];
                    const isSelected = sym === selectedSymbol;
                    const isHeld = heldSymbols.has(sym);
                    const dayPct = opp?.valuation.dayChangePct ?? null;
                    const flowLabel = opp?.orderFlow.flowLabel;
                    const flowArrow =
                      flowLabel === 'STRONG_INFLOW' || flowLabel === 'NET_INFLOW'
                        ? '↑'
                        : flowLabel === 'STRONG_OUTFLOW' || flowLabel === 'NET_OUTFLOW'
                          ? '↓'
                          : '·';

                    return (
                      <button
                        key={sym}
                        onClick={() => {
                          userSelectedRef.current = true;
                          setSelectedSymbol(sym);
                        }}
                        className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition ${
                          isSelected
                            ? 'bg-zinc-100/90 dark:bg-zinc-800/80'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-3">
                          <span className="text-[11px] text-zinc-400 tabular-nums w-5 shrink-0">
                            {rank}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {sym}
                              </span>
                              {isHeld && (
                                <span
                                  className="text-[10px] text-zinc-400 dark:text-zinc-500"
                                  title="Held in active bot portfolio"
                                >
                                  • held
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {opp ? (
                                <>
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${signalDotClass(
                                      opp.scoring.actionLabel,
                                      opp.scoring.fallingKnifeFlag,
                                    )}`}
                                  />
                                  <span>{humanSignalLabel(opp.scoring.actionLabel)}</span>
                                  <span className="text-zinc-300 dark:text-zinc-700">·</span>
                                  <span
                                    className={
                                      flowArrow === '↑'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : flowArrow === '↓'
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-zinc-400'
                                    }
                                  >
                                    Flow {flowArrow}
                                  </span>
                                </>
                              ) : (
                                <span>Loading…</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-5 shrink-0 tabular-nums">
                          <div className="text-right">
                            <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                              {opp ? `$${opp.valuation.currentPrice.toFixed(2)}` : '—'}
                            </div>
                            <div
                              className={`text-[11px] ${
                                dayPct === null
                                  ? 'text-zinc-400'
                                  : dayPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {dayPct !== null
                                ? `${dayPct >= 0 ? '+' : ''}${dayPct.toFixed(2)}%`
                                : '—'}
                            </div>
                          </div>

                          <div className="w-10 text-right">
                            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {opp ? opp.scoring.opportunityScore.toFixed(0) : '—'}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Right Column: Single-Stock Sticky Focus Panel */}
            <section className="lg:col-span-7 lg:sticky lg:top-20">
              {selectedSymbol ? (
                <StockFocusPanel
                  ticker={selectedSymbol}
                  rank={rankBySymbol[selectedSymbol]}
                  isHeld={heldSymbols.has(selectedSymbol)}
                  opportunity={opportunityBySymbol[selectedSymbol] ?? null}
                  intradaySeries={priceSeriesByTicker[selectedSymbol] ?? []}
                  onOpenThesis={(sym) => setThesisModalSymbol(sym)}
                  onOpenCorporateEvent={(sym) => setCorpModalSymbol(sym)}
                />
              ) : (
                <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-12 text-center text-sm text-zinc-400">
                  Select a ticker to inspect its chart and score breakdown.
                </div>
              )}
            </section>
          </div>
        )}

        <p className="mt-10 text-center text-[11px] text-zinc-400 dark:text-zinc-500">
          Experimental paper-trading research tool — not financial advice.
        </p>
      </main>

      <ThesisModal
        symbol={thesisModalSymbol}
        currentPrice={activeModalOpportunity?.valuation.currentPrice}
        existingThesis={activeModalOpportunity?.activeThesis ?? null}
        onClose={() => setThesisModalSymbol(null)}
        onSaved={() => {
          fetchOpportunities();
        }}
      />

      <CorporateEventModal
        symbol={corpModalSymbol}
        onClose={() => setCorpModalSymbol(null)}
        onSaved={() => {
          fetchOpportunities();
        }}
      />

      <Footer showFullSections={false} />
    </div>
  );
}
