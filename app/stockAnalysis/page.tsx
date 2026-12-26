'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Play, Pause, Activity } from 'lucide-react';
import { PricePoint, classifyStock, StockSignalResult } from '@/lib/stockAnalysis';
import {
  OpportunitiesResponse,
  OpportunitySortBy,
  TickerOpportunitySnapshot,
} from '@/lib/quantTypes';
import QuantDashboard from '@/components/QuantDashboard';
import DecisionWeightsPanel from '@/components/DecisionWeightsPanel';
import TickerSection from '@/components/TickerSection';
import ThesisModal from '@/components/ThesisModal';
import CorporateEventModal from '@/components/CorporateEventModal';
import PaperTradingPanel from '@/components/PaperTradingPanel';
import Footer from '@/components/Footer';

const MAX_POINTS = 240;
const OPPORTUNITIES_POLL_INTERVAL_MS = 60000;
const SENTIMENT_POLL_INTERVAL_MS = 180000;
const DEFAULT_TICKERS = ['MSFT', 'AAPL', 'TGT', 'CLX', 'ADBE', 'BRK-B'];

interface SentimentEntry {
  timestamp: number;
  confidence: number;
  reputation: 'HIGH' | 'MEDIUM' | 'LOW' | string;
  sentimentText: string;
  futurePredictions: {
    days: any[];
    months: any[];
    years: any[];
  };
}

function mergeSeries(existing: PricePoint[], incoming: PricePoint[]): PricePoint[] {
  if (incoming.length === 0) return existing;
  const mergedByTimestamp = new Map<number, number>();
  for (const point of existing) mergedByTimestamp.set(point.timestamp, point.price);
  for (const point of incoming) mergedByTimestamp.set(point.timestamp, point.price);

  return [...mergedByTimestamp.entries()]
    .sort((left, right) => left[0] - right[0])
    .slice(-MAX_POINTS)
    .map(([timestamp, price]) => ({ timestamp, price }));
}

export default function StockAnalysisPage() {
  const router = useRouter();

  const [tickers, setTickers] = useState<string[]>(DEFAULT_TICKERS);
  const [watchlistPersisted, setWatchlistPersisted] = useState(false);
  const [isStreaming, setIsStreaming] = useState(true);
  const [dataMode, setDataMode] = useState<'live' | 'simulated'>('live');
  const [feedStatus, setFeedStatus] = useState('Connecting to live market feed...');
  const [marketStatusLabel, setMarketStatusLabel] = useState('Market status unknown');
  const [marketStateByTicker, setMarketStateByTicker] = useState<Record<string, string>>({});
  const [sentimentByTicker, setSentimentByTicker] = useState<Record<string, SentimentEntry[]>>({});
  const [lastUpdateAt, setLastUpdateAt] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<OpportunitySortBy>('score');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [priceSeriesByTicker, setPriceSeriesByTicker] = useState<Record<string, PricePoint[]>>({});

  // Quant v2 state
  const [opportunities, setOpportunities] = useState<TickerOpportunitySnapshot[]>([]);
  const [failedSymbols, setFailedSymbols] = useState<Array<{ symbol: string; reason: string }>>([]);
  const [benchmark, setBenchmark] = useState<{ symbol: string; momentum20dPct: number | null } | null>(null);
  const [quantStatus, setQuantStatus] = useState('Loading Quant v2 engine...');
  const [quantConnected, setQuantConnected] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSyncingSignals, setIsSyncingSignals] = useState(false);
  const [captureStatus, setCaptureStatus] = useState<string | null>(null);
  const [thesisModalSymbol, setThesisModalSymbol] = useState<string | null>(null);
  const [corpModalSymbol, setCorpModalSymbol] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'scanner' | 'paper'>('scanner');
  const [activePortfolioId, setActivePortfolioId] = useState<string | null>(null);
  const [activePortfolioMeta, setActivePortfolioMeta] = useState<{ name: string; policyId: string } | null>(null);
  const [heldSymbols, setHeldSymbols] = useState<Set<string>>(new Set());
  const [paperRefreshTick, setPaperRefreshTick] = useState(0);

  const pageLoadTimestampRef = useRef(Date.now());
  const hydratedLiveTickersRef = useRef<Set<string>>(new Set());

  // Hydrate persistent watchlist from Postgres if available
  useEffect(() => {
    let active = true;
    const loadWatchlist = async () => {
      try {
        const response = await fetch('/api/stock/watchlist', { cache: 'no-store' });
        if (!response.ok) {
          if (active) setWatchlistPersisted(false);
          return;
        }
        const payload = await response.json();
        const items: Array<{ symbol: string }> = Array.isArray(payload?.items) ? payload.items : [];
        if (active) {
          setWatchlistPersisted(true);
          if (items.length > 0) {
            setTickers(items.map((item) => item.symbol));
          }
        }
      } catch {
        if (active) setWatchlistPersisted(false);
      }
    };
    loadWatchlist();
    return () => {
      active = false;
    };
  }, []);

  // Auto-hydrate active synthetic portfolio & its open holdings so Buy $5k & HELD badges work immediately on load
  useEffect(() => {
    let active = true;
    const loadActivePortfolio = async () => {
      try {
        const res = await fetch('/api/stock/paper', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const items: Array<{ id: string; name: string; policyId: string }> = Array.isArray(data?.items)
          ? data.items
          : [];
        if (!active || items.length === 0) return;

        const chosen =
          items.find((p) => p.id === activePortfolioId) ??
          items.find((p) => p.policyId === 'rotation-top6-20d-spy200') ??
          items[0];
        if (!activePortfolioId) setActivePortfolioId(chosen.id);
        setActivePortfolioMeta({ name: chosen.name, policyId: chosen.policyId });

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
    loadActivePortfolio();
    return () => {
      active = false;
    };
  }, [activePortfolioId, paperRefreshTick]);

  // Fetch Quant v2 Opportunities (High/Low + Order Flow + User Thesis)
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
      const response = await fetch(`/api/stock/opportunities?${qs.toString()}`, {
        cache: 'no-store',
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const payload = (await response.json()) as OpportunitiesResponse;
      const rankedItems = Array.isArray(payload.ranked) ? payload.ranked : [];
      setOpportunities(rankedItems);
      setFailedSymbols(Array.isArray(payload.failed) ? payload.failed : []);
      setBenchmark(payload.benchmark ?? null);
      setQuantConnected(true);
      setQuantStatus(`Quant v2 active (${payload.provider}, ${payload.count} ranked)`);
      setLastUpdateAt(payload.timestamp || Date.now());

      // Derive clean Market Open/Closed status from quant-service's accurate trading-period detector
      const quantStates = rankedItems
        .map((item) => (item.meta?.marketState ?? 'UNKNOWN').toUpperCase())
        .filter((s) => s !== 'UNKNOWN');
      if (quantStates.some((s) => s === 'REGULAR')) setMarketStatusLabel('Market Open');
      else if (quantStates.some((s) => ['PRE', 'POST', 'PREPRE', 'POSTPOST'].includes(s))) {
        setMarketStatusLabel('Extended Hours');
      } else if (quantStates.length > 0 && quantStates.every((s) => s === 'CLOSED')) {
        setMarketStatusLabel('Market Closed');
      }
    } catch {
      setQuantConnected(false);
      setQuantStatus('Quant v2 service unavailable');
    }
  }, [tickers, sortBy, sortOrder]);

  useEffect(() => {
    fetchOpportunities();
    if (!isStreaming) return;
    const intervalId = setInterval(fetchOpportunities, OPPORTUNITIES_POLL_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [fetchOpportunities, isStreaming]);

  // Clean up per-ticker maps when watchlist changes
  useEffect(() => {
    setPriceSeriesByTicker((previous) => {
      const nextState = { ...previous };
      for (const ticker of tickers) {
        if (!nextState[ticker]) nextState[ticker] = [];
      }
      for (const existingTicker of Object.keys(nextState)) {
        if (!tickers.includes(existingTicker)) {
          delete nextState[existingTicker];
          hydratedLiveTickersRef.current.delete(existingTicker);
        }
      }
      return nextState;
    });
  }, [tickers]);

  // Legacy sentiments feed (for collapsible history detail)
  useEffect(() => {
    if (!isStreaming || tickers.length === 0) return;

    const fetchSentiments = async () => {
      try {
        const response = await fetch(
          `/api/stock/sentiments?symbols=${encodeURIComponent(tickers.join(','))}`,
          { cache: 'no-store' },
        );
        if (!response.ok) return;
        const payload = await response.json();
        const data = (payload?.data ?? {}) as Record<string, SentimentEntry[]>;
        setSentimentByTicker((previous) => {
          const nextState = { ...previous };
          for (const ticker of tickers) {
            nextState[ticker] = Array.isArray(data[ticker]) ? data[ticker] : [];
          }
          return nextState;
        });
      } catch {
        // Non-blocking secondary feed
      }
    };

    fetchSentiments();
    const intervalId = setInterval(fetchSentiments, SENTIMENT_POLL_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [isStreaming, tickers]);

  // Live intraday sparkline polling
  useEffect(() => {
    if (!isStreaming || tickers.length === 0) return;

    const fetchLivePrices = async () => {
      const needHistorical = tickers.filter((t) => !hydratedLiveTickersRef.current.has(t));
      const needLatest = tickers.filter((t) => hydratedLiveTickersRef.current.has(t));

      try {
        let incomingData: Record<string, PricePoint[]> = {};
        let metadata: Record<string, { marketState?: string; latestTimestamp?: number | null }> = {};

        if (needHistorical.length > 0) {
          const res = await fetch(
            `/api/stock/prices?symbols=${encodeURIComponent(needHistorical.join(','))}&mode=historical`,
            { cache: 'no-store' },
          );
          if (res.ok) {
            const payload = await res.json();
            incomingData = { ...incomingData, ...(payload?.data ?? {}) };
            metadata = { ...metadata, ...(payload?.metadata ?? {}) };
          }
        }

        if (needLatest.length > 0) {
          const res = await fetch(
            `/api/stock/prices?symbols=${encodeURIComponent(needLatest.join(','))}&mode=latest`,
            { cache: 'no-store' },
          );
          if (res.ok) {
            const payload = await res.json();
            incomingData = { ...incomingData, ...(payload?.data ?? {}) };
            metadata = { ...metadata, ...(payload?.metadata ?? {}) };
          }
        }

        if (Object.keys(incomingData).length === 0) {
          throw new Error('No intraday price data');
        }

        setMarketStateByTicker((previous) => {
          const nextState = { ...previous };
          for (const ticker of tickers) {
            nextState[ticker] = (metadata[ticker]?.marketState ?? previous[ticker] ?? 'UNKNOWN').toUpperCase();
          }
          return nextState;
        });

        const states = Object.values(metadata).map((m) => (m.marketState ?? 'UNKNOWN').toUpperCase());
        if (states.some((s) => s === 'REGULAR')) setMarketStatusLabel('Market Open');
        else if (states.some((s) => ['PRE', 'POST', 'PREPRE', 'POSTPOST'].includes(s))) {
          setMarketStatusLabel('Extended Hours');
        } else if (states.length > 0 && states.every((s) => s === 'CLOSED')) {
          setMarketStatusLabel('Market Closed');
        }

        setPriceSeriesByTicker((previous) => {
          const nextState = { ...previous };
          for (const ticker of tickers) {
            const current = previous[ticker] ?? [];
            const incoming = incomingData[ticker] ?? [];
            if (incoming.length > 0) {
              if (!hydratedLiveTickersRef.current.has(ticker) || current.length === 0) {
                nextState[ticker] = incoming.slice(-MAX_POINTS);
                hydratedLiveTickersRef.current.add(ticker);
              } else {
                nextState[ticker] = mergeSeries(current, incoming);
              }
            }
          }
          return nextState;
        });

        setDataMode('live');
        setFeedStatus('Intraday feed active (Yahoo 1m)');
      } catch {
        setDataMode('simulated');
        setFeedStatus('Intraday chart feed paused (using daily Quant v2 snapshots)');
      }
    };

    fetchLivePrices();
    const intervalId = setInterval(fetchLivePrices, 30000);
    return () => clearInterval(intervalId);
  }, [isStreaming, tickers]);

  const legacySignalMap = useMemo(() => {
    const map: Record<string, StockSignalResult> = {};
    for (const ticker of tickers) {
      const series = priceSeriesByTicker[ticker] ?? [];
      if (series.length > 0) {
        map[ticker] = classifyStock(ticker, series);
      }
    }
    return map;
  }, [tickers, priceSeriesByTicker]);

  const opportunityBySymbol = useMemo(() => {
    const map: Record<string, TickerOpportunitySnapshot> = {};
    for (const item of opportunities) {
      map[item.symbol] = item;
    }
    return map;
  }, [opportunities]);

  const orderedSymbols = useMemo(() => {
    const rankedSymbols = opportunities.map((item) => item.symbol);
    const remaining = tickers.filter((t) => !rankedSymbols.includes(t));
    return [...rankedSymbols, ...remaining];
  }, [opportunities, tickers]);

  const handleAddTicker = async (ticker: string) => {
    setTickers((previous) => (previous.includes(ticker) ? previous : [ticker, ...previous]));
    if (watchlistPersisted) {
      try {
        await fetch('/api/stock/watchlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: ticker }),
        });
      } catch {
        // Keep optimistic UI state
      }
    }
  };

  const handleRemoveTicker = async (tickerToDelete: string) => {
    setTickers((previous) => previous.filter((ticker) => ticker !== tickerToDelete));
    if (watchlistPersisted) {
      try {
        await fetch(`/api/stock/watchlist?symbol=${encodeURIComponent(tickerToDelete)}`, {
          method: 'DELETE',
        });
      } catch {
        // Keep optimistic UI state
      }
    }
  };

  const handleSyncSignals = async () => {
    setIsSyncingSignals(true);
    setCaptureStatus(null);
    try {
      const response = await fetch('/api/stock/signals/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: tickers,
          includeReddit: true,
          includeNews: true,
          includeSec: true,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.error || 'Signal sync failed');
      }
      const inserted = Array.isArray(payload.results)
        ? payload.results.reduce((sum: number, r: any) => sum + Number(r.inserted || 0), 0)
        : 0;
      setCaptureStatus(
        `Synced Reddit, News RSS & SEC EDGAR for ${payload.syncedCount} tickers (${inserted} new scored documents saved).`,
      );
      await fetchOpportunities();
    } catch (err) {
      setCaptureStatus(err instanceof Error ? err.message : 'Unable to sync qualitative signals');
    } finally {
      setIsSyncingSignals(false);
    }
  };

  const handleQuickPaperBuy = async (symbol: string) => {
    if (!activePortfolioId) {
      setCaptureStatus('Create or select a synthetic portfolio in the Paper Portfolio tab first.');
      setActiveTab('paper');
      return;
    }
    try {
      const response = await fetch('/api/stock/paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'placeOrder',
          portfolioId: activePortfolioId,
          payload: {
            symbol,
            side: 'BUY',
            notionalUsd: 5000,
            instrumentType: 'EQUITY',
            rationale: `Quick $5k paper BUY from scanner (${symbol})`,
          },
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const reasons = Array.isArray(payload?.reasons) ? payload.reasons.join(' ') : '';
        throw new Error(reasons || payload?.message || payload?.error || 'Paper order blocked');
      }
      setCaptureStatus(
        `Paper BUY filled: ${payload.order?.quantity} ${symbol} @ $${payload.order?.fillPrice} (cash left $${payload.cashBalance}).`,
      );
      setPaperRefreshTick((t) => t + 1);
    } catch (err) {
      setCaptureStatus(err instanceof Error ? err.message : 'Unable to execute paper BUY');
    }
  };

  const handleCaptureSnapshots = async () => {
    setIsCapturing(true);
    setCaptureStatus(null);
    try {
      const response = await fetch('/api/stock/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: tickers,
          includeIntraday: true,
          includeOptionsFlow: false,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.error || 'Snapshot capture failed');
      }
      setCaptureStatus(
        `Captured ${payload.capturedCount} point-in-time snapshots${payload.persistedToDb ? ' to PostgreSQL' : ' (stateless)'}.`,
      );
      await fetchOpportunities();
    } catch (err) {
      setCaptureStatus(err instanceof Error ? err.message : 'Unable to capture snapshots');
    } finally {
      setIsCapturing(false);
    }
  };

  const lastUpdateLabel = lastUpdateAt
    ? new Date(lastUpdateAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'N/A';

  const activeModalOpportunity = thesisModalSymbol
    ? opportunityBySymbol[thesisModalSymbol] ?? null
    : null;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100">
      <header className="h-16 border-b border-gray-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 backdrop-blur-md px-4 sm:px-8 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push('/')}
            className="inline-flex items-center gap-2 text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400"
          >
            <ArrowLeft size={18} />
            <span className="font-medium">Home</span>
          </button>
          <div className="hidden sm:flex items-center gap-2 text-blue-600 dark:text-blue-400">
            <Activity size={18} />
            <span className="font-semibold">Stock Quant Analysis v2</span>
          </div>
        </div>

        <button
          onClick={() => setIsStreaming((previous) => !previous)}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
        >
          {isStreaming ? <Pause size={16} /> : <Play size={16} />}
          {isStreaming ? 'Pause Live Updates' : 'Resume Live Updates'}
        </button>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-8 py-6 space-y-6">
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1 shadow-sm">
          <button
            onClick={() => setActiveTab('scanner')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === 'scanner'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Scanner & 5-Pillar Signals
          </button>
          <button
            onClick={() => setActiveTab('paper')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === 'paper'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Paper Portfolio & RL Ledger
          </button>
        </div>

        <QuantDashboard
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortOrder={sortOrder}
          onSortOrderChange={setSortOrder}
          feedStatus={feedStatus}
          dataMode={dataMode}
          marketStatusLabel={marketStatusLabel}
          lastUpdateLabel={lastUpdateLabel}
          quantStatus={quantStatus}
          quantConnected={quantConnected}
          watchlistPersisted={watchlistPersisted}
          benchmark={benchmark}
          failedSymbols={failedSymbols}
          isCapturing={isCapturing}
          isSyncingSignals={isSyncingSignals}
          captureStatus={captureStatus}
          onCaptureSnapshots={handleCaptureSnapshots}
          onSyncSignals={handleSyncSignals}
          onRefreshOpportunities={fetchOpportunities}
          tickers={tickers}
          onAddTicker={handleAddTicker}
          onRemoveTicker={handleRemoveTicker}
        />

        {activeTab === 'paper' ? (
          <PaperTradingPanel
            tickers={tickers}
            activePortfolioId={activePortfolioId}
            onSelectPortfolio={setActivePortfolioId}
            refreshSignal={paperRefreshTick}
          />
        ) : (
          <div className="space-y-5">
            <DecisionWeightsPanel
              opportunities={opportunities}
              heldSymbols={heldSymbols}
              activePortfolioName={activePortfolioMeta?.name ?? null}
              activePolicyId={activePortfolioMeta?.policyId ?? null}
              onJumpToTicker={(symbol) => {
                const el = document.getElementById(`ticker-card-${symbol}`);
                el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              onOpenThesis={(sym) => setThesisModalSymbol(sym)}
            />

            <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {orderedSymbols.map((ticker, idx) => (
                <TickerSection
                  key={ticker}
                  ticker={ticker}
                  rank={idx + 1}
                  isHeldInPortfolio={heldSymbols.has(ticker)}
                  opportunity={opportunityBySymbol[ticker] ?? null}
                  legacySignal={legacySignalMap[ticker] ?? null}
                  series={priceSeriesByTicker[ticker] ?? []}
                  marketState={(marketStateByTicker[ticker] ?? 'UNKNOWN').toUpperCase()}
                  sentimentSeries={sentimentByTicker[ticker] ?? []}
                  pageLoadTimestamp={pageLoadTimestampRef.current}
                  onOpenThesis={(sym) => setThesisModalSymbol(sym)}
                  onOpenCorporateEvent={(sym) => setCorpModalSymbol(sym)}
                  onQuickPaperBuy={handleQuickPaperBuy}
                  hasActivePortfolio={Boolean(activePortfolioId)}
                />
              ))}
            </section>
          </div>
        )}

        <div className="mt-8 p-4 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg">
          <p className="text-sm text-yellow-800 dark:text-yellow-200 text-center">
            ⚠️ <strong>Experimental Research Tool:</strong> High/Low range valuation, order-flow proxies, and composite scores are for experimental paper-trading calibration only—not financial advice.
          </p>
        </div>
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

      <Footer showFullSections={true} />
    </div>
  );
}
