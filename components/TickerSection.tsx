'use client'

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  FileText,
  Lightbulb,
  Sparkles,
} from 'lucide-react';
import { PricePoint, StockSignalResult } from '@/lib/stockAnalysis';
import {
  ActionLabel,
  OrderFlowLabel,
  TickerOpportunitySnapshot,
} from '@/lib/quantTypes';

type SentimentRange = 'days' | 'months' | 'years';
type RangeHorizonKey = 'd30' | 'd90' | 'w52' | 'y2';
type ChartModeKey = RangeHorizonKey | '1d';

const HORIZON_LABEL: Record<ChartModeKey, string> = {
  '1d': '1D Live',
  d30: '30D',
  d90: '90D',
  w52: '52W',
  y2: '2Y',
};

interface SentimentPredictionPoint {
  [horizon: string]: {
    expected: string;
  };
}

interface SentimentEntry {
  timestamp: number;
  confidence: number;
  reputation: 'HIGH' | 'MEDIUM' | 'LOW' | string;
  sentimentText: string;
  futurePredictions: {
    days: SentimentPredictionPoint[];
    months: SentimentPredictionPoint[];
    years: SentimentPredictionPoint[];
  };
}

interface TickerSectionProps {
  ticker: string;
  rank?: number;
  isHeldInPortfolio?: boolean;
  opportunity: TickerOpportunitySnapshot | null;
  legacySignal: StockSignalResult | null;
  series: PricePoint[];
  marketState: string;
  sentimentSeries: SentimentEntry[];
  pageLoadTimestamp: number;
  onOpenThesis: (symbol: string) => void;
  onOpenCorporateEvent: (symbol: string) => void;
  onQuickPaperBuy?: (symbol: string) => void;
  hasActivePortfolio?: boolean;
}

function formatNumber(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return value.toFixed(decimals);
}

function formatCompactUsd(value: number): string {
  const sign = value >= 0 ? '+' : '-';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

function actionPillStyle(action: ActionLabel): string {
  switch (action) {
    case 'STRONG_BUY':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700';
    case 'ACCUMULATE':
      return 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300 border border-teal-300 dark:border-teal-700';
    case 'WATCH':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border border-blue-300 dark:border-blue-700';
    case 'OVEREXTENDED':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300 dark:border-amber-700';
    case 'AVOID':
    default:
      return 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300 border border-red-300 dark:border-red-700';
  }
}

function flowBadgeStyle(flow: OrderFlowLabel): string {
  if (flow === 'STRONG_INFLOW' || flow === 'NET_INFLOW') {
    return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400';
  }
  if (flow === 'STRONG_OUTFLOW' || flow === 'NET_OUTFLOW') {
    return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
  }
  return 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300';
}

function scoreBarColor(score: number, fallingKnife: boolean): string {
  if (fallingKnife) return 'bg-red-500';
  if (score >= 74) return 'bg-emerald-500';
  if (score >= 60) return 'bg-teal-500';
  if (score >= 45) return 'bg-blue-500';
  return 'bg-amber-500';
}

function SparklineChart({
  points,
  pageLoadTimestamp,
  chartMode,
  selectedHorizon,
  isLoading,
  onSelectChartMode,
}: {
  points: PricePoint[];
  pageLoadTimestamp: number;
  chartMode: ChartModeKey;
  selectedHorizon: RangeHorizonKey;
  isLoading: boolean;
  onSelectChartMode: (mode: ChartModeKey) => void;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const firstPrice = points.length > 0 ? points[0].price : null;
  const lastPrice = points.length > 0 ? points[points.length - 1].price : null;
  const periodChangePct =
    firstPrice && lastPrice && firstPrice > 0
      ? ((lastPrice - firstPrice) / firstPrice) * 100
      : null;
  const isPositive = (periodChangePct ?? 0) >= 0;

  if (points.length === 0) {
    return (
      <div className="mb-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2">
        <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
          <span className="font-semibold">{HORIZON_LABEL[chartMode]} Price Chart</span>
          <button
            onClick={() => onSelectChartMode('1d')}
            className={`px-1.5 py-0.5 rounded font-semibold ${
              chartMode === '1d'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            1D Live
          </button>
        </div>
        <div className="h-14 flex items-center justify-center text-xs text-slate-400">
          {isLoading ? `Loading ${HORIZON_LABEL[chartMode]} chart...` : 'No chart data available'}
        </div>
      </div>
    );
  }

  const minPrice = Math.min(...points.map((point) => point.price));
  const maxPrice = Math.max(...points.map((point) => point.price));
  const range = Math.max(0.0001, maxPrice - minPrice);

  const hoveredPoint = hoveredIndex !== null ? points[hoveredIndex] : null;
  const x = hoveredIndex !== null ? (hoveredIndex / Math.max(1, points.length - 1)) * 300 : null;
  const y = hoveredPoint ? 54 - ((hoveredPoint.price - minPrice) / range) * 46 : null;

  const polylinePoints = points
    .map((point, index) => {
      const chartX = (index / Math.max(1, points.length - 1)) * 300;
      const chartY = 54 - ((point.price - minPrice) / range) * 46;
      return `${chartX},${chartY}`;
    })
    .join(' ');

  const strokeColorClass =
    chartMode === '1d'
      ? 'text-blue-600 dark:text-blue-400'
      : isPositive
        ? 'text-emerald-500 dark:text-emerald-400'
        : 'text-red-500 dark:text-red-400';

  const formatTimestamp = (ts: number) =>
    chartMode === '1d'
      ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' });

  return (
    <div className="mb-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2 relative">
      <div className="flex items-center justify-between text-[10px] mb-1">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            {HORIZON_LABEL[chartMode]} Chart
          </span>
          {periodChangePct !== null && (
            <span
              className={`font-bold ${
                isPositive
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {periodChangePct >= 0 ? '+' : ''}
              {periodChangePct.toFixed(1)}%
            </span>
          )}
          {isLoading && <span className="text-slate-400">updating...</span>}
        </div>
        <div className="flex items-center gap-1 text-[9px] text-slate-400">
          <span>
            ${formatNumber(minPrice, 1)}–${formatNumber(maxPrice, 1)}
          </span>
          <button
            onClick={() => onSelectChartMode(chartMode === '1d' ? selectedHorizon : '1d')}
            className={`ml-1 px-1.5 py-0.5 rounded font-semibold ${
              chartMode === '1d'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
            }`}
            title="Toggle between selected High/Low range chart and 1D live intraday ticks"
          >
            1D
          </button>
        </div>
      </div>

      <div className="h-16 w-full relative">
        <svg
          viewBox="0 0 300 58"
          className="w-full h-full"
          preserveAspectRatio="none"
          onMouseMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const relativeX = event.clientX - bounds.left;
            const ratio = Math.max(0, Math.min(1, relativeX / bounds.width));
            setHoveredIndex(Math.round(ratio * Math.max(0, points.length - 1)));
          }}
          onMouseLeave={() => setHoveredIndex(null)}
        >
          <line
            x1={0}
            y1={8}
            x2={300}
            y2={8}
            stroke="currentColor"
            className="text-slate-300/60 dark:text-slate-700/70"
            strokeDasharray="3 3"
          />
          <line
            x1={0}
            y1={54}
            x2={300}
            y2={54}
            stroke="currentColor"
            className="text-slate-300/60 dark:text-slate-700/70"
            strokeDasharray="3 3"
          />
          <polyline
            fill="none"
            stroke="currentColor"
            className={strokeColorClass}
            strokeWidth="2"
            points={polylinePoints}
          />
          {hoveredPoint && x !== null && y !== null && (
            <>
              <line
                x1={x}
                y1={4}
                x2={x}
                y2={54}
                stroke="currentColor"
                className="text-slate-400"
                strokeDasharray="2 2"
              />
              <circle
                cx={x}
                cy={y}
                r={2.8}
                fill="currentColor"
                className={
                  chartMode === '1d' && hoveredPoint.timestamp > pageLoadTimestamp
                    ? 'text-emerald-500'
                    : strokeColorClass
                }
              />
            </>
          )}
        </svg>
        {hoveredPoint && x !== null && (
          <div
            className="absolute -top-8 z-10 px-2 py-0.5 rounded text-[11px] bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap pointer-events-none shadow"
            style={{ left: `${Math.max(18, Math.min(82, (x / 300) * 100))}%`, transform: 'translateX(-50%)' }}
          >
            ${formatNumber(hoveredPoint.price)} • {formatTimestamp(hoveredPoint.timestamp)}
          </div>
        )}
      </div>
    </div>
  );
}

export default function TickerSection({
  ticker,
  rank,
  isHeldInPortfolio,
  opportunity,
  legacySignal,
  series,
  marketState,
  sentimentSeries,
  pageLoadTimestamp,
  onOpenThesis,
  onOpenCorporateEvent,
  onQuickPaperBuy,
  hasActivePortfolio,
}: TickerSectionProps) {
  const [selectedHorizon, setSelectedHorizon] = useState<RangeHorizonKey>('w52');
  const [chartMode, setChartMode] = useState<ChartModeKey>('w52');
  const [horizonSeriesMap, setHorizonSeriesMap] = useState<Partial<Record<RangeHorizonKey, PricePoint[]>>>({});
  const [loadingChartHorizon, setLoadingChartHorizon] = useState<RangeHorizonKey | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [sentimentRange, setSentimentRange] = useState<SentimentRange>('days');

  useEffect(() => {
    if (chartMode === '1d') return;
    if (horizonSeriesMap[chartMode]) return;

    let cancelled = false;
    setLoadingChartHorizon(chartMode);
    fetch(`/api/stock/prices?symbols=${encodeURIComponent(ticker)}&mode=historical&horizon=${chartMode}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload?.data?.[ticker]) return;
        const pts: PricePoint[] = payload.data[ticker];
        setHorizonSeriesMap((prev) => ({ ...prev, [chartMode]: pts }));
      })
      .catch(() => {
        // Fallback to intraday series if historical fetch transiently fails
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingChartHorizon((curr) => (curr === chartMode ? null : curr));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [chartMode, ticker, horizonSeriesMap]);

  const activeChartPoints =
    chartMode === '1d' ? series : (horizonSeriesMap[chartMode] ?? series);

  const currentPrice = opportunity?.valuation.currentPrice ?? legacySignal?.latestPrice ?? null;
  const dayChangePct = opportunity?.valuation.dayChangePct ?? null;
  const activeRange = opportunity?.valuation.ranges[selectedHorizon] ?? null;
  const latestSentiment = sentimentSeries[sentimentSeries.length - 1] ?? null;

  const buyRatioPct = opportunity ? Math.round(opportunity.orderFlow.flow5d.buySellRatio * 100) : 50;
  const sellRatioPct = 100 - buyRatioPct;

  return (
    <article
      id={`ticker-card-${ticker}`}
      className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-4 sm:p-5 flex flex-col justify-between shadow-sm scroll-mt-20"
    >
      <div>
        {/* Header */}
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {rank !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    rank <= 6 && !opportunity?.scoring.fallingKnifeFlag
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  #{rank}
                </span>
              )}
              <h2 className="text-lg font-bold tracking-tight">{ticker}</h2>
              <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300">
                {opportunity?.meta.marketState || marketState}
              </span>
              {isHeldInPortfolio && (
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
                  HELD
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-base font-semibold">
                {currentPrice !== null ? `$${formatNumber(currentPrice)}` : 'Loading...'}
              </span>
              {dayChangePct !== null && (
                <span
                  className={`inline-flex items-center text-xs font-semibold ${
                    dayChangePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {dayChangePct >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                  {dayChangePct >= 0 ? '+' : ''}
                  {formatNumber(dayChangePct)}%
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            {opportunity ? (
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${actionPillStyle(opportunity.scoring.actionLabel)}`}
              >
                {opportunity.scoring.actionLabel.replace('_', ' ')}
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] bg-slate-100 dark:bg-slate-700 text-slate-500">
                Scoring...
              </span>
            )}
            <div className="flex items-center gap-1.5 flex-wrap justify-end">
              {hasActivePortfolio && onQuickPaperBuy && (
                <button
                  onClick={() => onQuickPaperBuy(ticker)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                  title="Simulate a $5,000 paper BUY order in the active portfolio"
                >
                  Buy $5k
                </button>
              )}
              <button
                onClick={() => onOpenCorporateEvent(ticker)}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-900/20 text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/40"
                title="Add CEO meeting or earnings call notes"
              >
                <FileText size={11} />
                + CEO
              </button>
              <button
                onClick={() => onOpenThesis(ticker)}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40"
              >
                <Lightbulb size={11} />
                {opportunity?.activeThesis ? 'Thesis' : '+ Thesis'}
              </button>
            </div>
          </div>
        </div>

        {/* Falling-Knife Alert */}
        {opportunity?.scoring.fallingKnifeFlag && (
          <div className="mb-3 p-2.5 rounded-lg bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>
              <strong>Falling-Knife Guardrail Active:</strong> Near 52w low with heavy net outflow and downward 50d trend. Score capped.
            </span>
          </div>
        )}

        {/* Composite Opportunity Score + Always-Visible 5-Pillar Weightage Breakdown */}
        {opportunity && (
          <div className="mb-3">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Opportunity Score
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Data {Math.round(opportunity.scoring.dataCompleteness * 100)}%
                </span>
                <span className="font-bold text-sm">{opportunity.scoring.opportunityScore}/100</span>
              </div>
            </div>
            {/* Stacked Pillar Contribution Bar (sums cleanly to Opportunity Score) */}
            <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden flex mb-2">
              {(
                [
                  ['High/Low', opportunity.scoring.pillars.highLowValue, 'bg-emerald-500'],
                  ['Order Flow', opportunity.scoring.pillars.orderFlow, 'bg-teal-500'],
                  ['CEO/Tech', opportunity.scoring.pillars.corporateEvents, 'bg-sky-500'],
                  ['Thesis', opportunity.scoring.pillars.userThesis, 'bg-amber-500'],
                  ['Reddit 7d', opportunity.scoring.pillars.reddit, 'bg-purple-500'],
                ] as const
              ).map(([label, detail, color]) => {
                if (!detail.available || detail.score === null) return null;
                const contrib = detail.score * detail.effectiveWeight;
                return (
                  <div
                    key={label}
                    className={`${opportunity.scoring.fallingKnifeFlag ? 'bg-red-500' : color} h-full border-r border-slate-900/20 last:border-r-0`}
                    style={{ width: `${Math.max(0, Math.min(100, contrib))}%` }}
                    title={`${label}: ${detail.score}/100 × ${Math.round(detail.effectiveWeight * 100)}% eff wt = +${contrib.toFixed(1)} pts`}
                  />
                );
              })}
            </div>
            {/* Always-Visible 5-Pillar Weightage Strip */}
            <div className="grid grid-cols-5 gap-1 text-center text-[10px]">
              {(
                [
                  ['High/Low', opportunity.scoring.pillars.highLowValue, 'border-t-emerald-500'],
                  ['Flow', opportunity.scoring.pillars.orderFlow, 'border-t-teal-500'],
                  ['CEO/Tech', opportunity.scoring.pillars.corporateEvents, 'border-t-sky-500'],
                  ['Reddit', opportunity.scoring.pillars.reddit, 'border-t-purple-500'],
                  ['Thesis', opportunity.scoring.pillars.userThesis, 'border-t-amber-500'],
                ] as const
              ).map(([label, detail, accent]) => {
                const pts =
                  detail.available && detail.score !== null
                    ? detail.score * detail.effectiveWeight
                    : null;
                return (
                  <div
                    key={label}
                    title={`${label}: score ${detail.score ?? 'n/a'} • base wt ${Math.round(detail.baseWeight * 100)}% → effective wt ${Math.round(detail.effectiveWeight * 100)}%`}
                    className={`rounded border border-t-2 px-1 py-1 ${accent} ${
                      detail.available
                        ? 'bg-slate-50 dark:bg-slate-900/80 border-slate-200 dark:border-slate-700'
                        : 'bg-slate-50/40 dark:bg-slate-900/30 border-dashed border-slate-200 dark:border-slate-700 opacity-60'
                    }`}
                  >
                    <p className="text-[9px] text-slate-500 truncate">{label}</p>
                    <p className="font-bold text-slate-800 dark:text-slate-100 leading-tight">
                      {pts !== null ? `+${pts.toFixed(1)}` : '—'}
                    </p>
                    <p className="text-[9px] text-slate-400 leading-tight">
                      {detail.available
                        ? `${detail.score?.toFixed(0)}·${Math.round(detail.effectiveWeight * 100)}%`
                        : `base ${Math.round(detail.baseWeight * 100)}%`}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 20-Day Multi-Modal Directional Movement Prediction & Bias Breakdown */}
        {opportunity?.scoring.prediction && (
          <div className="mb-3 p-2.5 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-800/70">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  20D Move Forecast
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    opportunity.scoring.prediction.predictedDirection.includes('UP')
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                      : opportunity.scoring.prediction.predictedDirection.includes('DOWN')
                        ? 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                  }`}
                >
                  {opportunity.scoring.prediction.predictedDirection.replace('_', ' ')} (
                  {opportunity.scoring.prediction.expectedMovePct >= 0 ? '+' : ''}
                  {opportunity.scoring.prediction.expectedMovePct.toFixed(1)}%)
                </span>
              </div>
              <span className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                {opportunity.scoring.prediction.confidencePct}% conf
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1 text-center text-[10px]">
              <div className="rounded bg-white/80 dark:bg-slate-900/70 p-1 border border-slate-200 dark:border-slate-700">
                <p className="text-[9px] text-slate-500">Quant</p>
                <p className="font-bold text-slate-800 dark:text-slate-100">
                  {opportunity.scoring.prediction.quantBaseScore}
                </p>
              </div>
              {(
                [
                  ['CEO/Tech', opportunity.scoring.prediction.biasBreakdown.ceoAndTechPts, opportunity.scoring.pillars.corporateEvents.available],
                  ['Thesis', opportunity.scoring.prediction.biasBreakdown.userThesisPts, opportunity.scoring.pillars.userThesis.available],
                  ['Reddit 7d', opportunity.scoring.prediction.biasBreakdown.reddit7dPts, opportunity.scoring.pillars.reddit.available],
                  ['6h Tree', opportunity.scoring.prediction.biasBreakdown.intraday6hPts, Boolean(opportunity.intradayForecast)],
                ] as const
              ).map(([label, pts, active]) => (
                <div
                  key={label}
                  className={`rounded p-1 border ${
                    active
                      ? 'bg-white/80 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700'
                      : 'bg-slate-50/40 dark:bg-slate-900/30 border-dashed border-slate-200 dark:border-slate-700 opacity-60'
                  }`}
                >
                  <p className="text-[9px] text-slate-500">{label}</p>
                  <p
                    className={`font-bold ${
                      !active
                        ? 'text-slate-400'
                        : pts > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : pts < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {active ? `${pts >= 0 ? '+' : ''}${pts.toFixed(1)}` : '—'}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Multi-Horizon High/Low Range Panel */}
        {opportunity && activeRange && (
          <div className="mb-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                High / Low Value Range
              </span>
              <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-600 overflow-hidden">
                {(['d30', 'd90', 'w52', 'y2'] as const).map((key) => (
                  <button
                    key={key}
                    onClick={() => {
                      setSelectedHorizon(key);
                      setChartMode(key);
                    }}
                    className={`px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      selectedHorizon === key
                        ? 'bg-blue-600 text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {key === 'd30' ? '30d' : key === 'd90' ? '90d' : key === 'w52' ? '52w' : '2y'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              <span>Low ${formatNumber(activeRange.low)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {Math.round(activeRange.rangePosition * 100)}% of range
              </span>
              <span>High ${formatNumber(activeRange.high)}</span>
            </div>

            <div className="relative h-2.5 rounded-full bg-gradient-to-r from-emerald-400 via-amber-300 to-red-400 dark:from-emerald-600 dark:via-amber-500 dark:to-red-600 mb-2.5">
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-slate-900 dark:bg-white border-2 border-white dark:border-slate-900 shadow"
                style={{ left: `${Math.max(3, Math.min(97, activeRange.rangePosition * 100))}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
              <div className="rounded bg-white dark:bg-slate-800 p-1.5 border border-slate-200 dark:border-slate-700">
                <p className="text-slate-500 dark:text-slate-400">Upside to High</p>
                <p className="font-bold text-emerald-600 dark:text-emerald-400">
                  +{formatNumber(activeRange.upsideToHighPct, 1)}%
                </p>
              </div>
              <div className="rounded bg-white dark:bg-slate-800 p-1.5 border border-slate-200 dark:border-slate-700">
                <p className="text-slate-500 dark:text-slate-400">To Low</p>
                <p className="font-bold text-red-600 dark:text-red-400">
                  -{formatNumber(activeRange.downsideToLowPct, 1)}%
                </p>
              </div>
              <div className="rounded bg-white dark:bg-slate-800 p-1.5 border border-slate-200 dark:border-slate-700">
                <p className="text-slate-500 dark:text-slate-400">Up/Down Ratio</p>
                <p className="font-bold text-slate-800 dark:text-slate-100">
                  {formatNumber(activeRange.upsideDownsideRatio, 2)}x
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Order Inflow / Outflow Panel */}
        {opportunity && (
          <div className="mb-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                Order Inflow / Outflow
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {opportunity.orderFlow.accumulationDivergence && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 whitespace-nowrap">
                    <Sparkles size={10} />
                    Accumulation
                  </span>
                )}
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${flowBadgeStyle(opportunity.orderFlow.flowLabel)}`}
                >
                  {opportunity.orderFlow.flowLabel.replace('_', ' ')}
                </span>
              </div>
            </div>

            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                5d Inflow {buyRatioPct}%
              </span>
              <span
                className={`font-bold ${
                  opportunity.orderFlow.flow5d.netInflowUsd >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                Net {formatCompactUsd(opportunity.orderFlow.flow5d.netInflowUsd)}
              </span>
              <span className="text-red-600 dark:text-red-400 font-semibold">
                Outflow {sellRatioPct}%
              </span>
            </div>

            <div className="h-2 rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-700 mb-2">
              <div className="bg-emerald-500 h-full" style={{ width: `${buyRatioPct}%` }} />
              <div className="bg-red-500 h-full" style={{ width: `${sellRatioPct}%` }} />
            </div>

            <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
              <div className="rounded bg-white dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
                <p className="text-[10px] text-slate-500">CMF-20</p>
                <p className="font-semibold">{formatNumber(opportunity.orderFlow.cmf20, 3)}</p>
              </div>
              <div className="rounded bg-white dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
                <p className="text-[10px] text-slate-500">MFI-14</p>
                <p className="font-semibold">{formatNumber(opportunity.orderFlow.mfi14, 1)}</p>
              </div>
              <div className="rounded bg-white dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
                <p className="text-[10px] text-slate-500">RVOL</p>
                <p className="font-semibold">{formatNumber(opportunity.orderFlow.rvol20, 2)}x</p>
              </div>
              <div className="rounded bg-white dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
                <p className="text-[10px] text-slate-500">VWAP Gap</p>
                <p className="font-semibold">
                  {opportunity.orderFlow.vwapGapPct !== null
                    ? `${opportunity.orderFlow.vwapGapPct >= 0 ? '+' : ''}${formatNumber(opportunity.orderFlow.vwapGapPct, 1)}%`
                    : '—'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Multi-Horizon 1H / 4H / 6H Intraday Tree Forecast */}
        {opportunity?.intradayForecast && (
          <div className="mb-3 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                Intraday Forecast (1H/4H/6H)
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 font-semibold whitespace-nowrap">
                6H Best • PF {opportunity.intradayForecast.horizons.h6.walkForwardProof.top5ProfitFactor}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
              {(
                [
                  opportunity.intradayForecast.horizons.h1,
                  opportunity.intradayForecast.horizons.h4,
                  opportunity.intradayForecast.horizons.h6,
                ] as const
              ).map((h) => {
                const isUp = h.direction.includes('UP');
                const isDown = h.direction.includes('DOWN');
                const dirColor = isUp
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : isDown
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-500 dark:text-slate-400';
                const label =
                  h.direction === 'HIGH_CONVICTION_UP'
                    ? 'SNIPER UP'
                    : h.direction === 'LEAN_UP'
                      ? 'LEAN UP'
                      : h.direction === 'HIGH_CONVICTION_DOWN'
                        ? 'STRONG DN'
                        : h.direction === 'LEAN_DOWN'
                          ? 'LEAN DN'
                          : 'NEUTRAL';
                return (
                  <div
                    key={h.horizonHours}
                    className={`rounded p-1.5 border ${
                      h.horizonHours === 6
                        ? 'bg-indigo-50/50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <p className="text-[10px] font-bold text-slate-500">
                      {h.horizonHours}H {!h.recommendedForTrading ? '• Noise' : ''}
                    </p>
                    <p className={`text-[11px] font-bold ${dirColor}`}>{label}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {h.expectedMovePct >= 0 ? '+' : ''}
                      {h.expectedMovePct.toFixed(2)}%
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Active User Thesis Strip */}
        {opportunity?.activeThesis && (
          <div className="mb-3 p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs">
            <div className="flex items-center justify-between mb-1">
              <span className="font-semibold text-amber-900 dark:text-amber-200">
                Your Thesis: {opportunity.activeThesis.direction} ({opportunity.activeThesis.conviction}/10)
              </span>
              <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                Growth {opportunity.activeThesis.productGrowthScore >= 0 ? '+' : ''}
                {Math.round(opportunity.activeThesis.productGrowthScore * 100)}%
                {opportunity.activeThesis.targetPrice ? ` • Target $${opportunity.activeThesis.targetPrice}` : ''}
              </span>
            </div>
            <p className="text-[11px] text-slate-700 dark:text-slate-300 line-clamp-2">
              {opportunity.activeThesis.thesisNotes}
            </p>
          </div>
        )}

        {/* Synchronized Horizon / Intraday Sparkline */}
        <SparklineChart
          points={activeChartPoints}
          pageLoadTimestamp={pageLoadTimestamp}
          chartMode={chartMode}
          selectedHorizon={selectedHorizon}
          isLoading={loadingChartHorizon === chartMode}
          onSelectChartMode={(mode) => {
            setChartMode(mode);
            if (mode !== '1d') setSelectedHorizon(mode);
          }}
        />

        {/* Rationale & Risk Flags */}
        {opportunity && (
          <div className="space-y-1.5 mb-3">
            {opportunity.scoring.riskFlags.map((flag) => (
              <p
                key={flag}
                className="text-[11px] text-red-600 dark:text-red-400 flex items-start gap-1.5"
              >
                <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                <span>{flag}</span>
              </p>
            ))}
            <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1 list-disc pl-4">
              {opportunity.scoring.rationale.slice(0, 3).map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Expandable Pillars, Technicals & Legacy Sentiment */}
      <div className="border-t border-slate-200 dark:border-slate-700 pt-2.5">
        <button
          onClick={() => setShowDetails((prev) => !prev)}
          className="w-full flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400"
        >
          <span>5-Pillar Weights, Technicals & Sentiment History</span>
          {showDetails ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>

        {showDetails && opportunity && (
          <div className="mt-3 space-y-3 text-xs">
            {/* 5 Pillars */}
            <div className="grid grid-cols-5 gap-1 text-center">
              {(
                [
                  ['High/Low', opportunity.scoring.pillars.highLowValue],
                  ['Flow', opportunity.scoring.pillars.orderFlow],
                  ['Thesis', opportunity.scoring.pillars.userThesis],
                  ['CEO/News', opportunity.scoring.pillars.corporateEvents],
                  ['Reddit', opportunity.scoring.pillars.reddit],
                ] as const
              ).map(([label, detail]) => (
                <div
                  key={label}
                  className={`p-1.5 rounded border ${
                    detail.available
                      ? 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      : 'bg-slate-50/40 dark:bg-slate-900/30 border-dashed border-slate-200 dark:border-slate-700 opacity-60'
                  }`}
                >
                  <p className="text-[10px] text-slate-500">{label}</p>
                  <p className="font-bold">
                    {detail.available && detail.score !== null ? detail.score : '—'}
                  </p>
                  <p className="text-[9px] text-slate-400">
                    {detail.available ? `${Math.round(detail.effectiveWeight * 100)}% wt` : 'sync'}
                  </p>
                </div>
              ))}
            </div>

            {/* Qualitative Evidence (Reddit & CEO/News/SEC) */}
            {opportunity.qualitative &&
              (opportunity.qualitative.topCorporate.length > 0 ||
                opportunity.qualitative.topReddit.length > 0) && (
                <div className="rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    <span>
                      Qualitative Signals ({opportunity.qualitative.corporateDocCount} CEO/News/SEC •{' '}
                      {opportunity.qualitative.redditDocCount} Reddit)
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {[
                      ...opportunity.qualitative.topCorporate.slice(0, 2),
                      ...opportunity.qualitative.topReddit.slice(0, 1),
                    ].map((doc) => (
                      <div key={doc.id} className="text-[11px] leading-snug">
                        <span className="inline-block px-1.5 py-0.5 mr-1.5 rounded text-[9px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                          {doc.sourceType.replace('_', ' ')}
                        </span>
                        <span className="text-slate-700 dark:text-slate-200">{doc.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* Technicals */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-900">
                <p className="text-[10px] text-slate-500">SMA 50 / 200</p>
                <p className="font-semibold">
                  ${formatNumber(opportunity.valuation.technicals.sma50, 1)} / $
                  {formatNumber(opportunity.valuation.technicals.sma200, 1)}
                </p>
              </div>
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-900">
                <p className="text-[10px] text-slate-500">RSI-14 / ATR%</p>
                <p className="font-semibold">
                  {formatNumber(opportunity.valuation.technicals.rsi14, 1)} /{' '}
                  {formatNumber(opportunity.valuation.technicals.atr14Pct, 1)}%
                </p>
              </div>
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-900">
                <p className="text-[10px] text-slate-500">Rel Str vs SPY</p>
                <p className="font-semibold">
                  {opportunity.valuation.technicals.relativeStrengthVsBenchmark20dPct !== null
                    ? `${opportunity.valuation.technicals.relativeStrengthVsBenchmark20dPct >= 0 ? '+' : ''}${formatNumber(opportunity.valuation.technicals.relativeStrengthVsBenchmark20dPct, 1)}%`
                    : '—'}
                </p>
              </div>
            </div>

            {/* Legacy Sentiment Summary */}
            {latestSentiment && (
              <div className="rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Legacy Momentum Signal ({latestSentiment.reputation})
                  </span>
                  <div className="inline-flex rounded border border-slate-200 dark:border-slate-600 overflow-hidden">
                    {(['days', 'months', 'years'] as const).map((range) => (
                      <button
                        key={range}
                        onClick={() => setSentimentRange(range)}
                        className={`px-1.5 py-0.5 text-[10px] uppercase ${
                          sentimentRange === range ? 'bg-blue-600 text-white' : ''
                        }`}
                      >
                        {range}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {latestSentiment.sentimentText}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
