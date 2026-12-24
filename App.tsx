import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Timeline from './components/Timeline';
import AchievementSection from './components/AchievementSection';
import ChatSidebar from './components/ChatSidebar';
import Footer from './components/Footer';
import { YEARS, INITIAL_ACHIEVEMENTS } from './constants';
import {
  Sparkles,
  Layout,
  Moon,
  Sun,
  Github,
  Linkedin,
  Mail,
  TrendingUp,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

const RECENT_YEAR_CUTOFF = 2024;

const App: React.FC = () => {
  const [activeYear, setActiveYear] = useState<number>(2026);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(true);
  const [showEarlierYears, setShowEarlierYears] = useState<boolean>(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('scroll') === 'creative-hub') {
      setTimeout(() => {
        const element = document.getElementById('creative-hub-trigger');
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 100);
    }
  }, []);

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const visibleYears = showEarlierYears
    ? YEARS
    : YEARS.filter((year) => year >= RECENT_YEAR_CUTOFF);

  const handleYearChange = (year: number) => {
    setActiveYear(year);
    const needsExpand = year < RECENT_YEAR_CUTOFF && !showEarlierYears;
    if (needsExpand) {
      setShowEarlierYears(true);
    }
    setTimeout(
      () => {
        const element = document.getElementById(`year-section-${year}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      },
      needsExpand ? 60 : 0
    );
  };

  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    const handleScroll = () => {
      const scrollPos = window.scrollY + 180;
      for (const year of visibleYears) {
        const element = document.getElementById(`year-section-${year}`);
        if (element) {
          const offsetTop = element.offsetTop;
          const height = element.offsetHeight;
          if (scrollPos >= offsetTop && scrollPos < offsetTop + height) {
            setActiveYear(year);
            break;
          }
        }
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [visibleYears]);

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 transition-colors duration-200">
      {/* Header */}
      <header className="sticky top-0 z-40 h-16 bg-white/80 dark:bg-neutral-950/80 backdrop-blur-md border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div className="max-w-7xl mx-auto h-full px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm sm:text-base font-semibold tracking-tight text-neutral-900 dark:text-neutral-100 truncate">
              Swapnil Nighut
            </span>
            <span className="hidden sm:inline-block text-xs font-mono text-neutral-400 dark:text-neutral-500">
              nighutlabs.dev
            </span>
          </div>

          <nav className="flex items-center gap-1 sm:gap-5 text-sm font-medium text-neutral-600 dark:text-neutral-400">
            <button
              type="button"
              onClick={() => scrollToSection('creative-hub-trigger')}
              className="hidden sm:inline-flex px-2 py-1 rounded-md hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
            >
              Projects
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('achievements')}
              className="hidden sm:inline-flex px-2 py-1 rounded-md hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
            >
              Experience
            </button>
            <Link
              href="/mydesigns"
              className="px-2.5 py-1 rounded-md hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
            >
              My Designs
            </Link>
            <Link
              href="/design?id=new"
              className="hidden md:inline-flex items-center gap-1 rounded-lg bg-neutral-900 dark:bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors"
            >
              Design Canvas
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors"
              aria-label="Toggle color theme"
            >
              {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          {/* Hero */}
          <section className="pt-14 pb-12 sm:pt-20 sm:pb-16 border-b border-neutral-200/80 dark:border-neutral-800/80">
            <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-1 text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-6">
              <img
                src="/microsoft-logo.svg"
                alt="Microsoft"
                width={14}
                height={14}
                className="h-3.5 w-3.5 shrink-0 object-contain"
              />
              <span>Senior Software Engineer at Microsoft</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-neutral-900 dark:text-neutral-50 max-w-3xl leading-[1.12] text-balance">
              Scaling consumer platforms &amp; pragmatic AI systems.
            </h1>

            <p className="mt-5 text-base sm:text-lg leading-relaxed text-neutral-600 dark:text-neutral-400 max-w-3xl">
              9+ years building high-availability systems for millions of users. Currently focused on AI evals, automated testing pipelines with Playwright &amp; MCP, and practical trade-offs between deterministic engineering and SLMs/LLMs.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/design?id=new"
                className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 dark:bg-white px-5 py-2.5 text-sm font-semibold text-white dark:text-neutral-950 hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors shadow-sm"
              >
                <Sparkles size={16} aria-hidden="true" />
                Launch System Design Canvas
              </Link>
              <Link
                href="/mydesigns"
                className="inline-flex items-center gap-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
              >
                <Layout size={16} aria-hidden="true" />
                View My Designs
              </Link>

              <div className="flex items-center gap-1 sm:ml-2">
                <a
                  href="https://github.com/snighut"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="GitHub"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
                >
                  <Github size={18} />
                </a>
                <a
                  href="https://linkedin.com/in/swapnilnighut"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="LinkedIn"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
                >
                  <Linkedin size={18} />
                </a>
                <a
                  href="mailto:sbnighut@gmail.com"
                  aria-label="Email"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
                >
                  <Mail size={18} />
                </a>
              </div>
            </div>
          </section>

          {/* Featured Projects */}
          <section
            id="creative-hub-trigger"
            aria-labelledby="featured-projects-heading"
            className="py-12 sm:py-16 border-b border-neutral-200/80 dark:border-neutral-800/80 scroll-mt-20"
          >
            <div className="flex items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-neutral-400 dark:text-neutral-500 mb-1.5">
                  Personal Engineering Lab
                </p>
                <h2
                  id="featured-projects-heading"
                  className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100"
                >
                  Featured Projects
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Prompt to Visual Design App */}
              <Link
                href="/design?id=new"
                className="group flex flex-col rounded-2xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-6 transition-all duration-200 hover:border-teal-500/50 dark:hover:border-teal-500/40 hover:shadow-lg hover:shadow-teal-950/5 dark:hover:shadow-teal-950/20"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/70 dark:border-teal-800/60 text-teal-700 dark:text-teal-400">
                    <Sparkles size={18} aria-hidden="true" />
                  </div>
                  <ArrowUpRight
                    size={16}
                    className="text-neutral-400 group-hover:text-teal-600 dark:group-hover:text-teal-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform"
                    aria-hidden="true"
                  />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
                  System Design Canvas
                </h3>
                <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400 mb-5">
                  Prompt-to-architecture workbench with RAG-grounded generation, interactive node inspection, ADRs, failure simulation, and Terraform/Kubernetes export.
                </p>
                <div className="mt-auto pt-3 border-t border-neutral-100 dark:border-neutral-800/80 flex flex-wrap gap-1.5">
                  <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                    Next.js · LangChain · Qdrant RAG
                  </span>
                </div>
              </Link>

              {/* My Designs */}
              <Link
                id="my-creations-section"
                href="/mydesigns"
                className="group flex flex-col rounded-2xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-6 transition-all duration-200 hover:border-sky-500/50 dark:hover:border-sky-500/40 hover:shadow-lg hover:shadow-sky-950/5 dark:hover:shadow-sky-950/20 scroll-mt-24"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/70 dark:border-sky-800/60 text-sky-700 dark:text-sky-400">
                    <Layout size={18} aria-hidden="true" />
                  </div>
                  <ArrowUpRight
                    size={16}
                    className="text-neutral-400 group-hover:text-sky-600 dark:group-hover:text-sky-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform"
                    aria-hidden="true"
                  />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
                  Architecture Blueprints
                </h3>
                <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400 mb-5">
                  Persistent library of generated and hand-crafted system designs with live SVG minimaps, private owner drafts, and versioned architecture reviews.
                </p>
                <div className="mt-auto pt-3 border-t border-neutral-100 dark:border-neutral-800/80 flex flex-wrap gap-1.5">
                  <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                    NestJS · PostgreSQL · Cloudflare R2
                  </span>
                </div>
              </Link>

              {/* Stock Analysis */}
              <Link
                href="/stockAnalysis"
                className="group flex flex-col rounded-2xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-6 transition-all duration-200 hover:border-amber-500/50 dark:hover:border-amber-500/40 hover:shadow-lg hover:shadow-amber-950/5 dark:hover:shadow-amber-950/20"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200/70 dark:border-amber-800/60 text-amber-700 dark:text-amber-400">
                    <TrendingUp size={18} aria-hidden="true" />
                  </div>
                  <ArrowUpRight
                    size={16}
                    className="text-neutral-400 group-hover:text-amber-600 dark:group-hover:text-amber-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform"
                    aria-hidden="true"
                  />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
                  Stock Analysis (Quant MVP)
                </h3>
                <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400 mb-5">
                  Real-time ticker price analysis with moving averages, forward sentiment aggregation, and automated valuation signals.
                </p>
                <div className="mt-auto pt-3 border-t border-neutral-100 dark:border-neutral-800/80 flex flex-wrap gap-1.5">
                  <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                    Quant API · Streaming Signals
                  </span>
                </div>
              </Link>
            </div>
          </section>

          {/* Experience & Timeline */}
          <section id="achievements" className="py-12 sm:py-16 scroll-mt-20">
            <div className="mb-10">
              <p className="text-xs font-semibold uppercase tracking-widest text-neutral-400 dark:text-neutral-500 mb-1.5">
                Career History
              </p>
              <h2 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                Experience &amp; Milestones
              </h2>
            </div>

            <div className="flex flex-col md:flex-row gap-10 items-start">
              {/* Slim Sticky Year Rail */}
              <aside className="hidden md:block w-32 shrink-0 sticky top-24">
                <Timeline activeYear={activeYear} onYearChange={handleYearChange} />
              </aside>

              {/* Experience Cards */}
              <div className="flex-1 min-w-0 space-y-10">
                {visibleYears.map((year) => (
                  <AchievementSection
                    key={year}
                    year={year}
                    achievements={INITIAL_ACHIEVEMENTS.filter((a) => a.year === year)}
                  />
                ))}

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowEarlierYears((prev) => !prev)}
                    className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 px-4 py-2.5 text-sm font-medium text-neutral-700 dark:text-neutral-300 hover:border-neutral-300 dark:hover:border-neutral-700 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
                  >
                    {showEarlierYears ? (
                      <>
                        <ChevronUp size={16} aria-hidden="true" />
                        Hide earlier milestones (2014–2023)
                      </>
                    ) : (
                      <>
                        <ChevronDown size={16} aria-hidden="true" />
                        Show earlier milestones (2014–2023)
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Footer */}
      <Footer showFullSections={true} />

      {/* Chat Sidebar */}
      <ChatSidebar />
    </div>
  );
};

export default App;
