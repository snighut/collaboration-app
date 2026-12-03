import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Timeline from './components/Timeline';
import AchievementSection from './components/AchievementSection';
import ChatSidebar from './components/ChatSidebar';
import Auth from './components/Auth';
import Footer from './components/Footer';
import { YEARS, INITIAL_ACHIEVEMENTS } from './constants';
import { Sparkles, Layout, Moon, Sun, Github, Linkedin, Mail, TrendingUp } from 'lucide-react';

const App: React.FC = () => {
  // Initialize with 2026 as the top-most year
  const [activeYear, setActiveYear] = useState<number>(2026);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(true);

  // Check URL params on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    
    // Auto-scroll to Creative Hub section if parameter is present
    if (params.get('scroll') === 'creative-hub') {
      // Wait for content to load before scrolling
      setTimeout(() => {
        const element = document.getElementById('creative-hub-trigger');
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

  const handleYearChange = (year: number) => {
    setActiveYear(year);
    const element = document.getElementById(`year-section-${year}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const scrollToCreativeHub = () => {
    const element = document.getElementById('my-creations-section');
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  useEffect(() => {
    const handleScroll = () => {
      const scrollPos = window.scrollY + 200;
      for (const year of YEARS) {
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

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 dark:bg-neutral-900 transition-colors duration-300">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 h-24 md:h-16 bg-white/80 dark:bg-neutral-800/80 backdrop-blur-md border-b border-gray-200 dark:border-neutral-700 z-50 flex items-center px-8 shadow-sm">
        <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-tight">
          Swapnil Nighut • Full-Stack Journey: Systems, AI & Analytics
        </h1>
        <nav className="ml-auto hidden md:flex space-x-6 text-sm font-medium text-gray-600 dark:text-gray-300 items-center">
          {/* Dark Mode Toggle */}
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-gray-600 dark:text-gray-300">Dark Mode</span>
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="relative w-14 h-8 rounded-full bg-gray-300 dark:bg-blue-600 transition-colors duration-300 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 dark:focus:ring-offset-neutral-800"
              aria-label="Toggle dark mode"
            >
              <span
                className={`absolute top-1 left-1 w-6 h-6 rounded-full bg-white shadow-md transform transition-transform duration-300 flex items-center justify-center ${
                  isDarkMode ? 'translate-x-6' : 'translate-x-0'
                }`}
              >
                {isDarkMode ? (
                  <Moon size={14} className="text-blue-600" />
                ) : (
                  <Sun size={14} className="text-yellow-500" />
                )}
              </span>
            </button>
          </div>
          
          
          <button 
            onClick={scrollToCreativeHub}
            className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-semibold transition-colors flex items-center gap-1"
          >
            <Layout size={16} /> Sample Creations
          </button>
        </nav>
      </header>

      {/* Main Content Area */}
      <main className="flex flex-1 pt-24 md:pt-16">
        {/* Left Side: Timeline (25%) */}
        <aside className="w-1/4 fixed h-[calc(100vh-64px)] overflow-y-auto border-r border-gray-200 dark:border-neutral-700 bg-white/50 dark:bg-neutral-800/50 backdrop-blur-sm hidden md:block">
          <Timeline activeYear={activeYear} onYearChange={handleYearChange} />
        </aside>

        {/* Middle Section: Achievements (65%) */}
        <div className="md:ml-[25%] md:w-[65%] w-full p-6 space-y-12 mb-16" id="achievements">
          {YEARS.map((year) => (
            <AchievementSection 
              key={year} 
              year={year} 
              achievements={INITIAL_ACHIEVEMENTS.filter(a => a.year === year)} 
            />
          ))}
          
          {/* Projects Section */}
          <section id="creative-hub-trigger" aria-labelledby="featured-projects-heading" className="rounded-3xl border border-violet-200 bg-gradient-to-br from-indigo-50 via-fuchsia-50 to-sky-50 p-6 dark:border-violet-800/70 dark:from-indigo-950/60 dark:via-fuchsia-950/40 dark:to-sky-950/50 md:p-8 scroll-mt-24">
            {/* Section Header */}
            <div className="text-center mb-8">
              <h2 id="featured-projects-heading" className="text-3xl sm:text-4xl font-black text-violet-900 dark:text-violet-100 mb-2 text-balance">Featured Projects</h2>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              {/* Creative Prompt to Design App */}
              <div className="flex flex-col bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-800 p-6 rounded-3xl shadow-xl shadow-violet-900/20 border border-violet-400/30 w-full">
              <div className="w-12 h-12 bg-white/10 ring-1 ring-white/25 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <Sparkles className="text-white" size={28} aria-hidden="true" />
              </div>
              <h3 className="text-xl font-bold text-white mb-3 text-center">Creative Prompt to Visual Design App</h3>
              <p className="text-white mb-6 leading-relaxed text-center">
                An experimental prompt-to-diagram orchestration engine. This project demonstrates how AI can synthesize natural language into structured visual relationships and auto-generate optimized layouts. Developed as a technical deep-dive into LLM-driven UI design and distributed homelab architecture
              </p>
              <div className="flex justify-center mt-auto">
                <Link
                  href="/design?id=new"
                  className="inline-flex w-full justify-center items-center gap-2 px-4 py-3 bg-white hover:bg-violet-50 text-violet-900 text-center text-sm font-bold rounded-2xl shadow-lg transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-violet-700"
                >
                  Start Creating
                </Link>
              </div>
            </div>

            {/* My Designs */}
            <div id="my-creations-section" className="flex flex-col bg-gradient-to-br from-sky-700 via-blue-700 to-indigo-800 p-6 rounded-3xl shadow-xl shadow-blue-900/20 border border-sky-400/30 w-full scroll-mt-24">
              <div className="w-12 h-12 bg-white/10 ring-1 ring-white/25 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <Layout className="text-white" size={28} aria-hidden="true" />
              </div>
              <h3 className="text-2xl font-bold text-white mb-4 text-center">View My System Designs</h3>
              <p className="text-white mb-8 leading-relaxed text-center">
                Full CRUD Control for System Design Blueprints. Manage the entire lifecycle of your architecture diagrams. Use AI to iterate on designs or take the wheel with manual orchestration to refine the details. Every change is tracked and stored, giving a persistent workspace for professional-grade system design.
              </p>
              <div className="flex justify-center mt-auto">
                <Link
                  href="/mydesigns"
                  className="inline-flex w-full justify-center items-center gap-2 px-4 py-3 bg-white hover:bg-sky-50 text-blue-900 text-center text-sm font-bold rounded-2xl shadow-lg transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-blue-700"
                >
                  Go To My Designs
                </Link>
              </div>
            </div>

            {/* Stock Analysis */}
            <div className="flex flex-col bg-gradient-to-br from-emerald-700 via-teal-700 to-cyan-800 p-6 rounded-3xl shadow-xl shadow-teal-900/20 border border-emerald-400/30 w-full scroll-mt-24">
              <div className="w-12 h-12 bg-white/10 ring-1 ring-white/25 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <TrendingUp className="text-white" size={28} aria-hidden="true" />
              </div>
              <h3 className="text-xl font-bold text-white mb-3 text-center">Stock Analysis (Quant MVP)</h3>
              <p className="text-white mb-6 leading-relaxed text-center">
                Analyze a live stream of stock prices for your selected tickers with moving averages and valuation signals such as Undervalued or Overvalued.
              </p>
              <div className="flex justify-center mt-auto">
                <Link
                  href="/stockAnalysis"
                  className="inline-flex w-full justify-center items-center gap-2 px-4 py-3 bg-white hover:bg-emerald-50 text-teal-900 text-center text-sm font-bold rounded-2xl shadow-lg transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-teal-700"
                >
                  Open Stock Analysis
                </Link>
              </div>
            </div>
            </div>
          </section>
        </div>
      </main>

      {/* Footer */}
      <Footer className="md:ml-[25%] w-full md:w-[75%]" showFullSections={true} />

      {/* Floating Entry Button */}
      <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-40 md:hidden lg:block mb-24">
         <button 
           onClick={scrollToCreativeHub}
           className="px-6 py-3 bg-gray-900/90 backdrop-blur-md text-white rounded-full shadow-2xl border-2 border-blue-500/50 hover:border-blue-400 flex items-center gap-2 hover:bg-black transition-all transform hover:-translate-y-1 hover:shadow-blue-500/50"
         >
           <Layout size={18} className="text-blue-400" />
           Explore Personal Projects
         </button>
      </div>

      {/* Chat Sidebar */}
      <ChatSidebar />
    </div>
  );
};

export default App;
