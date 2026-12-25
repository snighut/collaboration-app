'use client'

import { useEffect, useState } from 'react';
import { X, Lightbulb, Trash2 } from 'lucide-react';
import { ActiveThesisSignal } from '@/lib/quantTypes';

interface ThesisModalProps {
  symbol: string | null;
  currentPrice?: number | null;
  existingThesis: ActiveThesisSignal | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function ThesisModal({
  symbol,
  currentPrice,
  existingThesis,
  onClose,
  onSaved,
}: ThesisModalProps) {
  const [direction, setDirection] = useState<'BULLISH' | 'NEUTRAL' | 'BEARISH'>('BULLISH');
  const [conviction, setConviction] = useState(7);
  const [productGrowthScore, setProductGrowthScore] = useState(0.5);
  const [targetPrice, setTargetPrice] = useState('');
  const [timeHorizonDays, setTimeHorizonDays] = useState(180);
  const [thesisNotes, setThesisNotes] = useState('');
  const [catalystsInput, setCatalystsInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!symbol) return;
    if (existingThesis) {
      setDirection(existingThesis.direction);
      setConviction(existingThesis.conviction);
      setProductGrowthScore(existingThesis.productGrowthScore);
      setTargetPrice(existingThesis.targetPrice ? String(existingThesis.targetPrice) : '');
      setThesisNotes(existingThesis.thesisNotes);
      setCatalystsInput(existingThesis.keyCatalysts.join(', '));
    } else {
      setDirection('BULLISH');
      setConviction(7);
      setProductGrowthScore(0.5);
      setTargetPrice('');
      setTimeHorizonDays(180);
      setThesisNotes('');
      setCatalystsInput('');
    }
    setError(null);
  }, [symbol, existingThesis]);

  if (!symbol) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!thesisNotes.trim()) {
      setError('Add a short thesis note explaining your growth expectation.');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const keyCatalysts = catalystsInput
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);

      const parsedTarget = targetPrice.trim() ? Number(targetPrice.trim()) : undefined;
      if (parsedTarget !== undefined && (!Number.isFinite(parsedTarget) || parsedTarget <= 0)) {
        setError('Target price must be a positive number.');
        setIsSaving(false);
        return;
      }

      const response = await fetch('/api/stock/theses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          direction,
          conviction,
          productGrowthScore,
          targetPrice: parsedTarget,
          timeHorizonDays,
          thesisNotes: thesisNotes.trim(),
          keyCatalysts,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.error || 'Failed to save thesis');
      }

      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save thesis');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeactivate = async () => {
    if (!existingThesis) return;
    setIsSaving(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/stock/theses?id=${encodeURIComponent(existingThesis.thesisId)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload?.message || payload?.error || 'Failed to deactivate thesis');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to deactivate thesis');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <Lightbulb size={18} className="text-amber-500" />
            <h2 className="text-base font-bold">
              User Thesis & Growth Prediction — {symbol}
            </h2>
            {currentPrice ? (
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                Now ${currentPrice.toFixed(2)}
              </span>
            ) : null}
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-lg text-xs bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Directional Outlook
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['BULLISH', 'NEUTRAL', 'BEARISH'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setDirection(option)}
                  className={`py-2 rounded-lg text-xs font-semibold border transition ${
                    direction === option
                      ? option === 'BULLISH'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : option === 'BEARISH'
                          ? 'bg-red-600 text-white border-red-600'
                          : 'bg-slate-700 text-white border-slate-700'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Conviction</span>
                <span className="font-bold text-blue-600 dark:text-blue-400">{conviction} / 10</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={conviction}
                onChange={(e) => setConviction(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Product Growth</span>
                <span
                  className={`font-bold ${
                    productGrowthScore > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : productGrowthScore < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-500'
                  }`}
                >
                  {productGrowthScore >= 0 ? '+' : ''}
                  {Math.round(productGrowthScore * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={productGrowthScore}
                onChange={(e) => setProductGrowthScore(Number(e.target.value))}
                className="w-full accent-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Target Price (optional)
              </label>
              <input
                type="number"
                step="0.01"
                placeholder="e.g. 540"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Horizon (days)
              </label>
              <select
                value={timeHorizonDays}
                onChange={(e) => setTimeHorizonDays(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg text-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
              >
                <option value={30}>30 days (short swing)</option>
                <option value={90}>90 days (1 quarter)</option>
                <option value={180}>180 days (6 months)</option>
                <option value={365}>365 days (1 year)</option>
                <option value={730}>730 days (2 years)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Thesis & Future Product Notes
            </label>
            <textarea
              rows={3}
              value={thesisNotes}
              onChange={(e) => setThesisNotes(e.target.value)}
              placeholder="Why do you expect the product/business to grow or decline?"
              className="w-full px-3 py-2 rounded-lg text-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Key Catalysts (comma-separated)
            </label>
            <input
              type="text"
              value={catalystsInput}
              onChange={(e) => setCatalystsInput(e.target.value)}
              placeholder="e.g. New product cycle, Earnings beat, Margin expansion"
              className="w-full px-3 py-2 rounded-lg text-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            {existingThesis ? (
              <button
                type="button"
                onClick={handleDeactivate}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
              >
                <Trash2 size={14} />
                Deactivate Thesis
              </button>
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Saved point-in-time for future ML/RL calibration
              </span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
              >
                {isSaving ? 'Saving...' : 'Save Thesis'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
