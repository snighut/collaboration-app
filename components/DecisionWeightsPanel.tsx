'use client'

import { useState } from 'react';
import { ChevronDown, ChevronUp, Layers, Scale, Sparkles } from 'lucide-react';
import { TickerOpportunitySnapshot } from '@/lib/quantTypes';

interface DecisionWeightsPanelProps {
  opportunities: TickerOpportunitySnapshot[];
  heldSymbols: Set<string>;
  activePortfolioName?: string | null;
  activePolicyId?: string | null;
  onJumpToTicker: (symbol: string) => void;
  onOpenThesis: (symbol: string) => void;
}

const PILLAR_META = [
  {
    key: 'highLowValue' as const,
    label: 'High / Low Value',
    short: 'High/Low',
    barClass: 'bg-emerald-500',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    key: 'orderFlow' as const,
    label: 'Order Inflow / Outflow',
    short: 'Order Flow',
    barClass: 'bg-teal-500',
    dotClass: 'bg-teal-500',
    textClass: 'text-teal-600 dark:text-teal-400',
  },
  {
    key: 'corporateEvents' as const,
    label: 'CEO / VP & Tech',
    short: 'CEO/Tech',
    barClass: 'bg-sky-500',
    dotClass: 'bg-sky-500',
    textClass: 'text-sky-600 dark:text-sky-400',
  },
  {
    key: 'userThesis' as const,
    label: 'Your Thesis',
    short: 'Thesis',
    barClass: 'bg-amber-500',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-600 dark:text-amber-400',
  },
  {
    key: 'reddit' as const,
    label: 'Reddit 7d',
    short: 'Reddit 7d',
    barClass: 'bg-purple-500',
    dotClass: 'bg-purple-500',
    textClass: 'text-purple-600 dark:text-purple-400',
  },
] as const;

export default function DecisionWeightsPanel({
  opportunities,
  heldSymbols,
  activePortfolioName,
  activePolicyId,
  onJumpToTicker,
  onOpenThesis,
}: DecisionWeightsPanelProps) {
  const [expanded, setExpanded] = useState(true);

  if (opportunities.length === 0) return null;

  const sample = opportunities[0];
  const policyVersion = sample.policyVersion || 'baseline-v1';
  const baseWeights = {
    highLowValue: sample.scoring.pillars.highLowValue.baseWeight,
    orderFlow: sample.scoring.pillars.orderFlow.baseWeight,
    corporateEvents: sample.scoring.pillars.corporateEvents.baseWeight,
    userThesis: sample.scoring.pillars.userThesis.baseWeight,
    reddit: sample.scoring.pillars.reddit.baseWeight,
  };
  const totalBase =
    Object.values(baseWeights).reduce((sum, w) => sum + w, 0) || 1;

  return (
    <section className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-4 sm:p-5 shadow-sm">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Scale size={18} className="text-indigo-500" />
              Decision Weightage &amp; Buy-Ranking Matrix
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
              Policy: {policyVersion}
            </span>
            {activePortfolioName && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                Active Bot: {activePortfolioName}
                {activePolicyId === 'leader-pullback-top6-20d-spy200'
                  ? ' (12m Leader + 30d Dip + SPY200)'
                  : activePolicyId === 'rotation-top6-20d-spy200'
                    ? ' (Top-6 + SPY200)'
                    : ''}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Exact base weights, live renormalized effective weights (when a pillar has no data yet), and weighted point contributions summing to each ticker&apos;s buy score.
          </p>
        </div>

        <button
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 self-start lg:self-auto"
        >
          <Layers size={13} />
          {expanded ? 'Hide Matrix' : 'Show Full Matrix'}
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {/* Global Base Weight Allocation Bar */}
      <div className="mt-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] mb-2">
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            Canonical 5-Pillar Base Weights (100% total) + Modifiers
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Thesis scales <strong>0.6x–1.5x</strong> by conviction • 6h Tree adds <strong>±4 pts</strong> • Top-6 cutoff triggers rotation buy
          </span>
        </div>

        <div className="h-3 rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-700 mb-2">
          {PILLAR_META.map((meta) => {
            const pct = (baseWeights[meta.key] / totalBase) * 100;
            return (
              <div
                key={meta.key}
                className={`${meta.barClass} h-full`}
                style={{ width: `${pct}%` }}
                title={`${meta.label}: ${Math.round(pct)}% base weight`}
              />
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
          {PILLAR_META.map((meta) => {
            const pct = Math.round((baseWeights[meta.key] / totalBase) * 100);
            return (
              <span key={meta.key} className="inline-flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-sm ${meta.dotClass}`} />
                <span className="font-medium text-slate-700 dark:text-slate-200">{meta.label}:</span>
                <strong className={meta.textClass}>{pct}%</strong>
              </span>
            );
          })}
          <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
            <Sparkles size={11} className="text-indigo-400" />
            Missing pillars auto-renormalize across active signals (zero penalty).
          </span>
        </div>
      </div>

      {/* Ranked Side-by-Side Weightage Table */}
      {expanded && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-900 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <th className="py-2 px-2.5">Rank</th>
                <th className="py-2 px-2.5">Ticker</th>
                <th className="py-2 px-2.5 text-right">Final Score</th>
                <th className="py-2 px-2.5">20D Forecast</th>
                <th className="py-2 px-2.5 text-right text-emerald-600 dark:text-emerald-400">High/Low</th>
                <th className="py-2 px-2.5 text-right text-teal-600 dark:text-teal-400">Order Flow</th>
                <th className="py-2 px-2.5 text-right text-sky-600 dark:text-sky-400">CEO / Tech</th>
                <th className="py-2 px-2.5 text-right text-purple-600 dark:text-purple-400">Reddit 7d</th>
                <th className="py-2 px-2.5 text-right text-amber-600 dark:text-amber-400">Your Thesis</th>
                <th className="py-2 px-2.5 text-right">6h Tilt</th>
                <th className="py-2 px-2.5 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/70">
              {opportunities.map((opp, idx) => {
                const rank = idx + 1;
                const isTop6 = rank <= 6 && !opp.scoring.fallingKnifeFlag;
                const isHeld = heldSymbols.has(opp.symbol);
                const p = opp.scoring.pillars;
                const pred = opp.scoring.prediction;
                const tilt = pred?.biasBreakdown.intraday6hPts ?? 0;

                const renderCell = (detail: typeof p.highLowValue) => {
                  if (!detail.available || detail.score === null) {
                    return <span className="text-slate-400">—</span>;
                  }
                  const pts = detail.score * detail.effectiveWeight;
                  return (
                    <div className="leading-tight">
                      <div className="font-bold text-slate-800 dark:text-slate-100">
                        +{pts.toFixed(1)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {detail.score.toFixed(0)} × {Math.round(detail.effectiveWeight * 100)}%
                      </div>
                    </div>
                  );
                };

                return (
                  <tr
                    key={opp.symbol}
                    onClick={() => onJumpToTicker(opp.symbol)}
                    className={`cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-700/40 ${
                      isTop6 ? 'bg-emerald-50/30 dark:bg-emerald-950/15' : ''
                    }`}
                  >
                    <td className="py-2 px-2.5 font-bold whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center w-6 h-5 rounded text-[11px] ${
                          isTop6
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        #{rank}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-900 dark:text-white">{opp.symbol}</span>
                        <span className="text-[11px] text-slate-500">
                          ${opp.valuation.currentPrice.toFixed(2)}
                        </span>
                        {isHeld && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
                            HELD
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        {opp.scoring.opportunityScore.toFixed(1)}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {' '}
                        ({Math.round(opp.scoring.dataCompleteness * 100)}%)
                      </span>
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      {pred ? (
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            pred.predictedDirection.includes('UP')
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : pred.predictedDirection.includes('DOWN')
                                ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                                : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {pred.predictedDirection.replace('_', ' ')} ({pred.expectedMovePct >= 0 ? '+' : ''}
                          {pred.expectedMovePct.toFixed(1)}%)
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">{renderCell(p.highLowValue)}</td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">{renderCell(p.orderFlow)}</td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">{renderCell(p.corporateEvents)}</td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">{renderCell(p.reddit)}</td>
                    <td
                      className="py-2 px-2.5 text-right whitespace-nowrap"
                      onClick={(e) => {
                        if (!p.userThesis.available) {
                          e.stopPropagation();
                          onOpenThesis(opp.symbol);
                        }
                      }}
                    >
                      {p.userThesis.available ? (
                        renderCell(p.userThesis)
                      ) : (
                        <button
                          type="button"
                          className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                        >
                          + Add
                        </button>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap font-semibold">
                      <span
                        className={
                          tilt > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : tilt < 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-400'
                        }
                      >
                        {tilt >= 0 ? '+' : ''}
                        {tilt.toFixed(1)}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isTop6
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                            : opp.scoring.actionLabel === 'ACCUMULATE'
                              ? 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300'
                              : opp.scoring.actionLabel === 'WATCH'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                                : 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                        }`}
                      >
                        {isTop6 ? 'TOP-6 BUY' : opp.scoring.actionLabel.replace('_', ' ')}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
