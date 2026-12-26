'use client'

import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Lightbulb,
} from 'lucide-react';
import { PricePoint } from '@/lib/stockAnalysis';
import {
  ActionLabel,
  OrderFlowLabel,
  TickerOpportunitySnapshot,
} from '@/lib/quantTypes';

type RangeHorizonKey = 'd30' | 'd90' | 'w52' | 'y2';
type ChartModeKey = RangeHorizonKey | '1d';

const CHART_MODES: Array<{ key: ChartModeKey; label: string }> = [
  { key: '1d', label: '1D' },
  { key: 'd30', label: '30D' },
  { key: 'd90', label: '90D' },
  { key: 'w52', label: '52W' },
  { key: 'y2', label: '2Y' },
];

const MODE_LABEL: Record<ChartModeKey, string> = {
  '1d': '1D',
  d30: '30D',
  d90: '90D',
  w52: '52W',
  y2: '2Y',
};

export function humanSignalLabel(action: ActionLabel): string {
  switch (action) {
    case 'STRONG_BUY':
      return 'Top Pick';
    case 'ACCUMULATE':
      return 'Favorable';
    case 'WATCH':
      return 'Neutral';
    case 'OVEREXTENDED':
      return 'Extended';
    case 'AVOID':
    default:
      return 'Weak';
  }
}

export function signalDotClass(action: ActionLabel, fallingKnife: boolean): string {
  if (fallingKnife || action === 'AVOID') return 'bg-rose-500';
  if (action === 'STRONG_BUY' || action === 'ACCUMULATE') return 'bg-emerald-500';
  if (action === 'OVEREXTENDED') return 'bg-amber-500';
  return 'bg-zinc-400 dark:bg-zinc-500';
}

export function humanFlowLabel(flow: OrderFlowLabel): { text: string; tone: 'pos' | 'neg' | 'neutral' } {
  if (flow === 'STRONG_INFLOW') return { text: 'Strong inflow', tone: 'pos' };
  if (flow === 'NET_INFLOW') return { text: 'Inflow', tone: 'pos' };
  if (flow === 'STRONG_OUTFLOW') return { text: 'Heavy outflow', tone: 'neg' };
  if (flow === 'NET_OUTFLOW') return { text: 'Outflow', tone: 'neg' };
  return { text: 'Balanced', tone: 'neutral' };
}

function fmtNum(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return value.toFixed(decimals);
}

function fmtSignedPct(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value >= 0 ? '+' : ''}${value.toFixed(decimals)}%`;
}

function fmtCompactUsd(value: number): string {
  const sign = value >= 0 ? '+' : '-';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

interface StockFocusPanelProps {
  ticker: string;
  rank?: number;
  isHeld: boolean;
  opportunity: TickerOpportunitySnapshot | null;
  intradaySeries: PricePoint[];
  onOpenThesis: (symbol: string) => void;
  onOpenCorporateEvent: (symbol: string) => void;
}

export default function StockFocusPanel({
  ticker,
  rank,
  isHeld,
  opportunity,
  intradaySeries,
  onOpenThesis,
  onOpenCorporateEvent,
}: StockFocusPanelProps) {
  const [chartMode, setChartMode] = useState<ChartModeKey>('w52');
  const [selectedRange, setSelectedRange] = useState<RangeHorizonKey>('w52');
  const [seriesCache, setSeriesCache] = useState<Record<string, PricePoint[]>>({});
  const [loadingChart, setLoadingChart] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const cacheKey = `${ticker}:${chartMode}`;

  useEffect(() => {
    setHoveredIdx(null);
  }, [ticker, chartMode]);

  useEffect(() => {
    if (chartMode === '1d') return;
    if (seriesCache[cacheKey]) return;

    let cancelled = false;
    setLoadingChart(true);
    fetch(`/api/stock/prices?symbols=${encodeURIComponent(ticker)}&mode=historical&horizon=${chartMode}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload?.data?.[ticker]) return;
        setSeriesCache((prev) => ({ ...prev, [cacheKey]: payload.data[ticker] }));
      })
      .catch(() => {
        // Keep fallback silently
      })
      .finally(() => {
        if (!cancelled) setLoadingChart(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ticker, chartMode, cacheKey, seriesCache]);

  const points = chartMode === '1d' ? intradaySeries : (seriesCache[cacheKey] ?? intradaySeries);
  const firstPrice = points.length > 0 ? points[0].price : null;
  const lastPrice = points.length > 0 ? points[points.length - 1].price : null;
  const periodChangePct =
    firstPrice && lastPrice && firstPrice > 0 ? ((lastPrice - firstPrice) / firstPrice) * 100 : null;
  const isPeriodPos = (periodChangePct ?? 0) >= 0;

  const currentPrice = opportunity?.valuation.currentPrice ?? lastPrice;
  const dayChangePct = opportunity?.valuation.dayChangePct ?? null;
  const activeRange = opportunity?.valuation.ranges[selectedRange] ?? null;
  const flowMeta = opportunity ? humanFlowLabel(opportunity.orderFlow.flowLabel) : null;

  // Chart coordinates
  const minPrice = points.length > 0 ? Math.min(...points.map((p) => p.price)) : 0;
  const maxPrice = points.length > 0 ? Math.max(...points.map((p) => p.price)) : 1;
  const priceSpan = Math.max(0.0001, maxPrice - minPrice);
  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;
  const hoverX = hoveredIdx !== null && points.length > 1 ? (hoveredIdx / (points.length - 1)) * 600 : null;
  const hoverY = hoveredPoint ? 156 - ((hoveredPoint.price - minPrice) / priceSpan) * 136 : null;

  const polylinePoints =
    points.length > 1
      ? points
          .map((pt, i) => {
            const x = (i / (points.length - 1)) * 600;
            const y = 156 - ((pt.price - minPrice) / priceSpan) * 136;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  const areaPoints = polylinePoints ? `0,164 ${polylinePoints} 600,164` : '';

  const formatChartDate = (ts: number) =>
    chartMode === '1d'
      ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

  const pillarRows = opportunity
    ? [
        { label: 'Order Flow', detail: opportunity.scoring.pillars.orderFlow },
        { label: 'High / Low & Trend', detail: opportunity.scoring.pillars.highLowValue },
        { label: 'CEO, News & SEC', detail: opportunity.scoring.pillars.corporateEvents },
        { label: 'Your Thesis', detail: opportunity.scoring.pillars.userThesis },
        { label: 'Reddit (7d)', detail: opportunity.scoring.pillars.reddit },
      ]
    : [];

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              {ticker}
            </h2>
            {rank !== undefined && (
              <span className="text-xs font-medium text-zinc-400 dark:text-zinc-500 tabular-nums">
                Rank #{rank}
              </span>
            )}
            {opportunity && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${signalDotClass(
                    opportunity.scoring.actionLabel,
                    opportunity.scoring.fallingKnifeFlag,
                  )}`}
                />
                {humanSignalLabel(opportunity.scoring.actionLabel)}
              </span>
            )}
            {isHeld && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300">
                In Bot Portfolio
              </span>
            )}
          </div>

          <div className="flex items-baseline gap-2.5 mt-1.5 tabular-nums">
            <span className="text-3xl font-semibold text-zinc-900 dark:text-zinc-50">
              {hoveredPoint
                ? `$${fmtNum(hoveredPoint.price)}`
                : currentPrice !== null
                  ? `$${fmtNum(currentPrice)}`
                  : '—'}
            </span>
            {hoveredPoint ? (
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {formatChartDate(hoveredPoint.timestamp)}
              </span>
            ) : dayChangePct !== null ? (
              <span
                className={`text-sm font-medium ${
                  dayChangePct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {fmtSignedPct(dayChangePct)} today
              </span>
            ) : null}
          </div>
        </div>

        {/* Quiet monochrome actions (no hardcoded Buy $5k!) */}
        <div className="flex items-center gap-2 self-start">
          <button
            onClick={() => onOpenThesis(ticker)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition"
          >
            <Lightbulb size={13} className="text-zinc-400" />
            {opportunity?.activeThesis ? 'Edit Thesis' : 'Add Thesis'}
          </button>
          <button
            onClick={() => onOpenCorporateEvent(ticker)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition"
          >
            <FileText size={13} className="text-zinc-400" />
            CEO Note
          </button>
        </div>
      </div>

      {/* Quiet Risk Notice (only when falling-knife guardrail active) */}
      {opportunity?.scoring.fallingKnifeFlag && (
        <div className="border-l-2 border-rose-500 pl-3 py-0.5 text-xs text-zinc-600 dark:text-zinc-300">
          <span className="font-semibold text-rose-600 dark:text-rose-400">Guardrail active:</span>{' '}
          Near 52-week low with net outflow and downward trend — score is capped until selling stabilizes.
        </div>
      )}

      {/* Clean Interactive Price Chart */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="inline-flex items-center gap-1 bg-zinc-100 dark:bg-zinc-800/80 p-0.5 rounded-lg">
            {CHART_MODES.map((m) => (
              <button
                key={m.key}
                onClick={() => {
                  setChartMode(m.key);
                  if (m.key !== '1d') setSelectedRange(m.key);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                  chartMode === m.key
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
            {loadingChart ? (
              <span>Loading…</span>
            ) : periodChangePct !== null ? (
              <span
                className={
                  isPeriodPos
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-rose-600 dark:text-rose-400 font-medium'
                }
              >
                {fmtSignedPct(periodChangePct, 1)} ({MODE_LABEL[chartMode]})
              </span>
            ) : null}
          </div>
        </div>

        <div className="h-44 w-full relative">
          {points.length > 1 ? (
            <svg
              viewBox="0 0 600 168"
              className="w-full h-full overflow-visible"
              preserveAspectRatio="none"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                setHoveredIdx(Math.round(ratio * (points.length - 1)));
              }}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <defs>
                <linearGradient id={`grad-${ticker}`} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={isPeriodPos ? '#10b981' : '#f43f5e'}
                    stopOpacity="0.14"
                  />
                  <stop
                    offset="100%"
                    stopColor={isPeriodPos ? '#10b981' : '#f43f5e'}
                    stopOpacity="0"
                  />
                </linearGradient>
              </defs>
              <polygon points={areaPoints} fill={`url(#grad-${ticker})`} />
              <polyline
                fill="none"
                stroke={isPeriodPos ? '#10b981' : '#f43f5e'}
                strokeWidth="1.75"
                strokeLinejoin="round"
                points={polylinePoints}
              />
              {hoverX !== null && hoverY !== null && (
                <>
                  <line
                    x1={hoverX}
                    y1={8}
                    x2={hoverX}
                    y2={164}
                    stroke="currentColor"
                    className="text-zinc-300 dark:text-zinc-700"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={hoverX}
                    cy={hoverY}
                    r={4}
                    fill={isPeriodPos ? '#10b981' : '#f43f5e'}
                  />
                </>
              )}
            </svg>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-zinc-400">
              {loadingChart ? 'Loading price history…' : 'Price history unavailable'}
            </div>
          )}
        </div>

        {activeRange && (
          <div className="mt-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            <span>Low ${fmtNum(activeRange.low)}</span>
            <span>
              {Math.round(activeRange.rangePosition * 100)}% of {MODE_LABEL[selectedRange]} range
              {' · '}
              {fmtSignedPct(activeRange.upsideToHighPct, 1)} to high
            </span>
            <span>High ${fmtNum(activeRange.high)}</span>
          </div>
        )}
      </div>

      {/* Key Metrics Grid — 4 Quiet Tabular Readouts */}
      {opportunity && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-zinc-100 dark:border-zinc-800">
          <div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Composite Score</p>
            <p className="text-lg font-semibold text-zinc-900 dark:text-zinc-50 tabular-nums mt-0.5">
              {opportunity.scoring.opportunityScore.toFixed(1)}
              <span className="text-xs font-normal text-zinc-400"> / 100</span>
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">5D Order Flow</p>
            <p
              className={`text-sm font-semibold mt-1 ${
                flowMeta?.tone === 'pos'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : flowMeta?.tone === 'neg'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-700 dark:text-zinc-300'
              }`}
            >
              {flowMeta?.text ?? '—'}
            </p>
            <p className="text-[11px] text-zinc-400 tabular-nums">
              {fmtCompactUsd(opportunity.orderFlow.flow5d.netInflowUsd)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">vs. 200D Trend</p>
            <p
              className={`text-sm font-semibold tabular-nums mt-1 ${
                (opportunity.valuation.technicals.priceVsSma200Pct ?? 0) >= 0
                  ? 'text-zinc-900 dark:text-zinc-100'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtSignedPct(opportunity.valuation.technicals.priceVsSma200Pct, 1)}
            </p>
            <p className="text-[11px] text-zinc-400 tabular-nums">
              RSI {fmtNum(opportunity.valuation.technicals.rsi14, 0)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">20D Model Est.</p>
            {opportunity.scoring.prediction ? (
              <>
                <p
                  className={`text-sm font-semibold tabular-nums mt-1 ${
                    opportunity.scoring.prediction.expectedMovePct > 0.3
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : opportunity.scoring.prediction.expectedMovePct < -0.3
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  {fmtSignedPct(opportunity.scoring.prediction.expectedMovePct, 1)}
                </p>
                <p className="text-[11px] text-zinc-400 tabular-nums">
                  {opportunity.scoring.prediction.confidencePct}% confidence
                </p>
              </>
            ) : (
              <p className="text-sm text-zinc-400 mt-1">—</p>
            )}
          </div>
        </div>
      )}

      {/* Calm Monochrome 5-Pillar Weightage Breakdown */}
      {opportunity && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Score Weightage Breakdown
            </h3>
            <span className="text-[11px] text-zinc-400 tabular-nums">
              Effective weight × Pillar score
            </span>
          </div>
          <div className="space-y-2.5">
            {pillarRows.map(({ label, detail }) => {
              const score = detail.available && detail.score !== null ? detail.score : null;
              const pts = score !== null ? score * detail.effectiveWeight : null;
              return (
                <div key={label} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-4 text-zinc-700 dark:text-zinc-300 truncate">
                    {label}
                    <span className="text-zinc-400 dark:text-zinc-500 ml-1.5 tabular-nums">
                      {detail.available
                        ? `${Math.round(detail.effectiveWeight * 100)}%`
                        : 'n/a'}
                    </span>
                  </div>
                  <div className="col-span-5">
                    <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          score === null
                            ? 'bg-transparent'
                            : 'bg-zinc-800 dark:bg-zinc-200'
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, score ?? 0))}%` }}
                      />
                    </div>
                  </div>
                  <div className="col-span-3 text-right tabular-nums">
                    {pts !== null ? (
                      <>
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          +{pts.toFixed(1)}
                        </span>
                        <span className="text-[11px] text-zinc-400 ml-1">
                          ({score!.toFixed(0)})
                        </span>
                      </>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Concise Rationale Bullets */}
      {opportunity && opportunity.scoring.rationale.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Key Drivers
          </h3>
          <ul className="space-y-1 text-xs text-zinc-600 dark:text-zinc-300">
            {opportunity.scoring.rationale.slice(0, 3).map((line, i) => (
              <li key={i} className="leading-relaxed">
                • {line}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Active Thesis Note if present */}
      {opportunity?.activeThesis && (
        <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-800 p-3 text-xs">
          <div className="flex items-center justify-between mb-1">
            <span className="font-medium text-zinc-700 dark:text-zinc-200">
              Your Thesis ({opportunity.activeThesis.direction.toLowerCase()}, conviction{' '}
              {opportunity.activeThesis.conviction}/5)
            </span>
            {opportunity.activeThesis.targetPrice && (
              <span className="text-zinc-500 tabular-nums">
                Target ${fmtNum(opportunity.activeThesis.targetPrice)}
              </span>
            )}
          </div>
          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {opportunity.activeThesis.thesisNotes}
          </p>
        </div>
      )}

      {/* Collapsible Advanced Signals & Raw Evidence (Hidden by Default) */}
      {opportunity && (
        <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <button
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 transition"
          >
            {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            {showAdvanced ? 'Hide technicals & news evidence' : 'Technicals, intraday model & news evidence'}
          </button>

          {showAdvanced && (
            <div className="mt-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                <div>
                  <span className="text-zinc-400 block">CMF (20d)</span>
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    {fmtNum(opportunity.orderFlow.cmf20, 3)}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-400 block">MFI (14d)</span>
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    {fmtNum(opportunity.orderFlow.mfi14, 1)}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-400 block">vs. SMA50</span>
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    {fmtSignedPct(opportunity.valuation.technicals.priceVsSma50Pct, 1)}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-400 block">20D Momentum</span>
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    {fmtSignedPct(opportunity.valuation.technicals.momentum20dPct, 1)}
                  </span>
                </div>
              </div>

              {opportunity.intradayForecast && (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3">
                  <p className="text-[11px] font-medium text-zinc-500 mb-2">
                    Intraday Tree Forecast (1h / 4h / 6h)
                  </p>
                  <div className="grid grid-cols-3 gap-3 tabular-nums">
                    {(
                      [
                        ['1h', opportunity.intradayForecast.horizons.h1],
                        ['4h', opportunity.intradayForecast.horizons.h4],
                        ['6h', opportunity.intradayForecast.horizons.h6],
                      ] as const
                    ).map(([h, item]) => (
                      <div key={h}>
                        <span className="text-zinc-400">{h}: </span>
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">
                          {fmtSignedPct(item.expectedMovePct, 2)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {opportunity.qualitative &&
                (opportunity.qualitative.topCorporate.length > 0 ||
                  opportunity.qualitative.topReddit.length > 0) && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium text-zinc-500">
                      Recent News, SEC &amp; Reddit Evidence
                    </p>
                    <div className="space-y-1.5">
                      {[
                        ...opportunity.qualitative.topCorporate.slice(0, 3),
                        ...opportunity.qualitative.topReddit.slice(0, 2),
                      ].map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-start justify-between gap-2 py-1.5 border-b border-zinc-100 dark:border-zinc-800/80 last:border-b-0"
                        >
                          <div className="min-w-0">
                            <span className="text-[10px] uppercase tracking-wide text-zinc-400 mr-1.5">
                              {doc.sourceType.replace('_', ' ')}
                            </span>
                            <span className="text-zinc-700 dark:text-zinc-300">{doc.title}</span>
                          </div>
                          {doc.url && (
                            <a
                              href={doc.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 shrink-0"
                              aria-label="Open source link"
                            >
                              <ExternalLink size={12} />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
