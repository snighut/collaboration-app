import React from 'react';
import { Server } from 'lucide-react';
import { Achievement } from '../types';

interface AchievementSectionProps {
  year: number;
  achievements: Achievement[];
}

const AchievementSection: React.FC<AchievementSectionProps> = ({ year, achievements }) => {
  return (
    <section id={`year-section-${year}`} className="scroll-mt-24">
      <div className="flex items-center gap-4 mb-4">
        <h3 className="font-mono text-sm font-semibold tracking-wider text-neutral-500 dark:text-neutral-400 select-none">
          {year}
        </h3>
        <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
      </div>

      <div className="space-y-4">
        {achievements.length > 0 ? (
          achievements.map((achievement) => (
            <article
              key={achievement.id}
              className="rounded-2xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-6 transition-colors duration-200 hover:border-neutral-300 dark:hover:border-neutral-700"
            >
              <div className="flex items-start gap-4">
                <div className="mt-0.5 flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-700/80 bg-neutral-50 dark:bg-neutral-800/90 p-1.5">
                  {achievement.logoUrl ? (
                    <img
                      src={achievement.logoUrl}
                      alt={achievement.organization ? `${achievement.organization} logo` : 'Organization logo'}
                      className="h-full w-full rounded-lg object-contain"
                    />
                  ) : (
                    <Server size={22} className="text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h4 className="text-lg font-semibold tracking-tight text-neutral-900 dark:text-neutral-100 leading-snug">
                      {achievement.title}
                    </h4>
                  </div>

                  {(achievement.organization || achievement.role) && (
                    <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
                      {[achievement.organization, achievement.role].filter(Boolean).join(' · ')}
                    </p>
                  )}

                  <p className="mt-3 text-[15px] leading-7 font-normal text-neutral-600 dark:text-neutral-300">
                    {achievement.description}
                  </p>

                  {achievement.highlights && achievement.highlights.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {achievement.highlights.map((item) => (
                        <span
                          key={item}
                          className="rounded-md border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/60 px-2.5 py-0.5 text-xs font-medium text-neutral-600 dark:text-neutral-400"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))
        ) : (
          <div className="text-neutral-400 dark:text-neutral-500 italic py-4 text-sm">
            No records for this period.
          </div>
        )}
      </div>
    </section>
  );
};

export default AchievementSection;
