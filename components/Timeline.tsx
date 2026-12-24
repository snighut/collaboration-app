import React from 'react';
import { YEARS } from '../constants';

interface TimelineProps {
  activeYear: number;
  onYearChange: (year: number) => void;
}

const Timeline: React.FC<TimelineProps> = ({ activeYear, onYearChange }) => {
  return (
    <nav aria-label="Career timeline years" className="relative">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-neutral-400 dark:text-neutral-500 mb-4">
        Timeline
      </p>
      <div className="relative pl-4">
        <div
          className="absolute left-[5px] top-2 bottom-2 w-px bg-neutral-200 dark:bg-neutral-800"
          aria-hidden="true"
        />
        <div className="space-y-1">
          {YEARS.map((year) => {
            const isActive = activeYear === year;
            return (
              <button
                key={year}
                type="button"
                onClick={() => onYearChange(year)}
                className={`group relative flex w-full items-center py-1.5 pl-3 pr-2 text-left rounded-md transition-colors ${
                  isActive
                    ? 'text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800/80'
                    : 'text-neutral-500 dark:text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-300'
                }`}
              >
                <span
                  className={`absolute -left-[15px] h-2.5 w-2.5 rounded-full border-2 transition-colors ${
                    isActive
                      ? 'border-blue-600 dark:border-blue-400 bg-blue-600 dark:bg-blue-400'
                      : 'border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 group-hover:border-neutral-400 dark:group-hover:border-neutral-500'
                  }`}
                  aria-hidden="true"
                />
                <span className={`font-mono text-xs ${isActive ? 'font-semibold' : 'font-medium'}`}>
                  {year}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};

export default Timeline;
