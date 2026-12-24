'use client'

import { useState, useEffect, useTransition, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getDesigns, deleteDesign, setDesignVisibility } from '../actions/designs';
import { ThemeToggleButton } from '@/components/ThemeToggleButton';
import { useTheme } from '../../components/ThemeProvider';
import MenuIcon from '../../components/MenuIcon';
import AppMobileMenu from '../../components/AppMobileMenu';
import Auth from '@/components/Auth';
import ProfileSignInMenu from '@/components/ProfileSignInMenu';
import ChatSidebar from '@/components/ChatSidebar';
import Footer from '@/components/Footer';
import { toast } from 'sonner';
import { Home, Grid3x3, List, Plus, Loader2, ImageIcon, Edit, Trash2, Calendar, Clock, Eye, Globe, Lock } from 'lucide-react';
import { useAuth } from '../../components/AuthProvider';
import { Design } from '@/types';
import { DesignThumbnail } from '@/components/DesignThumbnail';

const primaryActionClasses = 'inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 font-medium text-white shadow-sm shadow-teal-900/10 transition-colors hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900';

function MyDesigns() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { toggleTheme } = useTheme();
  const router = useRouter();
  const [loadedDesigns, setDesigns] = useState<Design[]>([]);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isFetching, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingVisibilityId, setTogglingVisibilityId] = useState<string | null>(null);
  const { session, loading: authLoading } = useAuth();
  const owner = session?.user.id || 'anonymous';
  const activeOwner = useRef(owner);
  activeOwner.current = owner;
  const requestVersion = useRef(0);
  const [loadedOwner, setLoadedOwner] = useState<string | null>(null);
  const designs = loadedOwner === owner ? loadedDesigns : [];
  const isLoading = authLoading || isFetching || loadedOwner !== owner;

  const loadDesigns = useCallback(async () => {
    if (authLoading) return;
    const version = ++requestVersion.current;
    const isCurrent = () => version === requestVersion.current && activeOwner.current === owner;
    setIsLoading(true);
    setError(null);
    setDesigns([]);
    try {
      const response = await getDesigns(session?.access_token);
      if (!isCurrent()) return;
      if (response.success) {
        setDesigns(response.data);
      } else {
        // If user is not logged in, simply clear the designs and don't show an error
        if (response.error === 'User not authenticated') {
          setDesigns([]);
        } else {
          setError(response.error || 'Failed to load designs');
        }
      }
    } catch (err) {
      if (isCurrent()) setError('An unexpected error occurred');
    } finally {
      if (isCurrent()) {
        setLoadedOwner(owner);
        setIsLoading(false);
      }
    }
  }, [authLoading, owner, session?.access_token]);

  useEffect(() => {
    void loadDesigns();
    return () => { requestVersion.current += 1; };
  }, [loadDesigns]);

  const handleDeleteDesign = async (designId: string) => {
    if (!confirm('Are you sure you want to delete this design?')) return;
    setDeletingId(designId);
    startTransition(async () => {
      const result = await deleteDesign(designId, session?.access_token);
      if (activeOwner.current !== owner) return;
      if (result.success) {
        // Optimistically remove from UI
        setDesigns(prev => prev.filter(p => p.id !== designId));
        toast.success("Design deleted successfully!");
      } else {
        toast.error(result.error || 'Failed to delete design');
      }
      setDeletingId(null);
    });
  };

  const handleToggleVisibility = async (design: Design) => {
    if (!session?.access_token) return;
    const nextVisibility: 'public' | 'private' = design.isPublic ? 'private' : 'public';
    setTogglingVisibilityId(design.id);
    try {
      const result = await setDesignVisibility(design.id, nextVisibility, session.access_token);
      if (activeOwner.current !== owner) return;
      if (result.success) {
        setDesigns((prev) =>
          prev.map((d) => (d.id === design.id ? { ...d, isPublic: result.isPublic } : d)),
        );
        toast.success(
          result.isPublic
            ? 'Published! Visitors can now view this architecture read-only.'
            : 'Set to private. Only you can view this design.',
        );
      } else {
        toast.error(result.error || 'Failed to update visibility');
      }
    } finally {
      if (activeOwner.current === owner) setTogglingVisibilityId(null);
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('en-US', { 
      month: 'short', 
      day: 'numeric', 
      year: 'numeric' 
    }).format(date);
  };

  return (
    <>
      <ChatSidebar />
      <div className="min-h-screen bg-neutral-50 dark:bg-neutral-900">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-sky-200/70 dark:border-teal-900/60 z-50 flex items-center justify-between px-4 sm:px-8 shadow-sm shadow-sky-900/5">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-md text-teal-700 dark:text-teal-300 hover:text-teal-900 dark:hover:text-teal-100 transition-colors min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            title="Click here to load Swapnil's Homepage"
          >
            <Home size={20} aria-hidden="true" />
            <span className="font-medium hidden xs:inline">Home</span>
          </Link>
          <h1 className="text-base sm:text-xl font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-tight truncate">
            AI Architected Solutions
          </h1>
        </div>
        {/* Desktop actions */}
        <div className="hidden sm:flex items-center gap-2">
          <ProfileSignInMenu />
          {/* View Toggle */}
          <div className="flex items-center bg-white/80 dark:bg-slate-900 border border-teal-200 dark:border-teal-900 rounded-lg overflow-hidden">
            <button
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              className={`p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500 ${
                viewMode === 'grid'
                  ? 'bg-teal-100 dark:bg-teal-900/60 text-teal-900 dark:text-teal-100'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-sky-900/30'
              }`}
              title="Grid View"
            >
              <Grid3x3 size={18} aria-hidden="true" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              className={`p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500 ${
                viewMode === 'list'
                  ? 'bg-teal-100 dark:bg-teal-900/60 text-teal-900 dark:text-teal-100'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-sky-900/30'
              }`}
              title="List View"
            >
              <List size={18} aria-hidden="true" />
            </button>
          </div>
          <Link
            href="/design?id=new"
            className={`${primaryActionClasses} hidden md:inline-flex px-4 py-2`}
          >
            <Plus size={18} aria-hidden="true" />
            <span>New Design</span>
          </Link>
        </div>
        {/* Mobile actions: only menu button and new design */}
        <div className="flex sm:hidden items-center gap-1">
          <Link
            href="/design?id=new"
            aria-label="New design"
            className={`${primaryActionClasses} p-2.5`}
            title="New Design"
          >
            <Plus size={20} aria-hidden="true" />
          </Link>
          <button
            className="ml-1 p-2 rounded-lg hover:bg-teal-50 dark:hover:bg-teal-900/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            aria-label="Open menu"
            onClick={() => setMenuOpen(true)}
          >
            <span className="sr-only">Open menu</span>
            <MenuIcon className="w-6 h-6 text-gray-700 dark:text-gray-200" />
          </button>
        </div>
      </header>
      {/* MobileMenu overlay */}
      <AppMobileMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onThemeToggle={() => { 
          toggleTheme(); 
          // setMenuOpen(false); 
        }}
        onHome={() => { setMenuOpen(false); router.push('/'); }}
        onSignOut={async () => {
          setMenuOpen(false);
          const { supabase } = await import('../../lib/supabaseClient');
          await supabase.auth.signOut();
          router.refresh && router.refresh();
        }}
      />

      {/* Main Content */}
      <main className="pt-24 px-4 sm:px-8 pb-16">
        <div className="max-w-7xl mx-auto">
          {/* Stats Bar */}
          <div className="mb-8 flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-4 bg-white/90 dark:bg-slate-900/80 px-6 py-4 rounded-xl border border-teal-200/80 dark:border-teal-900 shadow-sm shadow-teal-900/5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                <Grid3x3 size={22} aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm text-slate-600 dark:text-slate-300">Total Designs</p>
                <p data-testid="total-design-count" className="text-2xl font-bold tabular-nums text-teal-800 dark:text-teal-200">{designs.length}</p>
              </div>
            </div>
            {!authLoading && !session && designs.length > 0 && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-sky-200/80 dark:border-slate-700 bg-white/90 dark:bg-slate-900/80 px-4 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                <Globe size={14} className="text-teal-600 dark:text-teal-400" aria-hidden="true" />
                <span>Public Showcase · Click any architecture to inspect interactively (read-only)</span>
              </div>
            )}
          </div>

          {/* Loading State */}
          {isLoading && (
            <div className="flex items-center justify-center py-20">
              <div className="text-center">
                <Loader2 className="w-12 h-12 text-teal-600 dark:text-teal-400 animate-spin motion-reduce:animate-none mx-auto mb-4" aria-hidden="true" />
                <p data-testid="loading-designs" className="text-gray-600 dark:text-gray-400">Loading designs...</p>
              </div>
            </div>
          )}

          {/* Error State */}
          {error && !isLoading && (
            <div className="text-center py-20">
              <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-8 max-w-md mx-auto">
                <p className="text-red-600 dark:text-red-400 mb-4">{error}</p>
                <button 
                  onClick={loadDesigns}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-medium rounded-lg transition-colors"
                >
                  Try Again
                </button>
              </div>
            </div>
          )}

          {/* Projects Grid View */}
          {!isLoading && !error && viewMode === 'grid' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 md:gap-5">
              {designs.map((design) => {
                const canManage = Boolean(session?.access_token && design.isOwner !== false);
                return (
                <div
                  key={design.id}
                  data-testid={`project-card-${design.id}`}
                  onClick={() => router.push(`/design?id=${design.id}`)}
                  className="cursor-pointer bg-white/95 dark:bg-slate-900/90 rounded-xl border border-sky-200/80 dark:border-slate-700 border-t-2 border-t-teal-400 dark:border-t-teal-500 overflow-hidden hover:border-teal-300 dark:hover:border-teal-600 hover:shadow-lg hover:shadow-teal-900/10 transition-shadow duration-200 group"
                >
                {/* Thumbnail */}
                <div className="aspect-square bg-sky-50 dark:bg-neutral-900 relative overflow-hidden">
                  {design.thumbnail || (design.items && design.items.length > 0) ? (
                    <DesignThumbnail
                      src={design.thumbnail}
                      alt={design.name}
                      accessToken={session?.access_token}
                      items={design.items}
                      connections={design.connections}
                      designGroups={design.designGroups}
                      className="w-full h-full object-cover motion-safe:group-hover:scale-105 motion-safe:transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <ImageIcon size={24} className="text-teal-600 dark:text-teal-400" aria-hidden="true" />
                    </div>
                  )}
                  {/* Hover Overlay */}
                  <div className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 motion-safe:transition-opacity flex items-center justify-center gap-1">
                    {isPending && deletingId === design.id ? (
                      <Loader2 className="w-6 h-6 text-white animate-spin" />
                    ) : (
                      <>
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            router.push(`/design?id=${design.id}`);
                          }}
                          data-testid={`project-view-edit-control-${design.id}`}
                          aria-label={`View ${design.name}`}
                          className="p-1.5 bg-white/95 text-sky-700 rounded-md hover:bg-sky-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                          disabled={isPending}
                        >
                          <Eye size={18} aria-hidden="true" />
                        </button>
                        {canManage && (
                          <>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                router.push(`/design?id=${design.id}`);
                              }}
                              aria-label={`Edit ${design.name}`}
                              className="p-1.5 bg-white/95 text-teal-700 rounded-md hover:bg-teal-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                              disabled={isPending}
                            >
                              <Edit size={18} aria-hidden="true" />
                            </button>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteDesign(design.id);
                              }}
                              data-testid={`project-delete-button-${design.id}`}
                              aria-label={`Delete ${design.name}`}
                              className="p-1.5 bg-white/95 rounded-md hover:bg-red-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                              disabled={isPending}
                            >
                              <Trash2 size={18} className="text-red-600" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Content */}
                <div className="p-2 md:p-3">
                  <div className="flex items-start justify-between gap-1.5 mb-1">
                    <h3 data-testid={`project-title-${design.id}`} className="text-xs md:text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
                      {design.name}
                    </h3>
                    {canManage && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleVisibility(design);
                        }}
                        disabled={togglingVisibilityId === design.id}
                        title={design.isPublic ? 'Public showcase — click to make private' : 'Private — click to publish read-only'}
                        className={`shrink-0 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                          design.isPublic
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                        }`}
                      >
                        {togglingVisibilityId === design.id ? (
                          <Loader2 size={10} className="animate-spin" aria-hidden="true" />
                        ) : design.isPublic ? (
                          <Globe size={10} aria-hidden="true" />
                        ) : (
                          <Lock size={10} aria-hidden="true" />
                        )}
                        <span>{design.isPublic ? 'Public' : 'Private'}</span>
                      </button>
                    )}
                  </div>
                  
                  <div className="space-y-0.5 text-[10px] md:text-xs text-gray-500 dark:text-gray-400">
                    <div className="flex items-center gap-1">
                      <Calendar size={10} className="text-sky-600 dark:text-sky-400" aria-hidden="true" />
                      <span className="truncate">{formatDate(design.createdAt)}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Clock size={10} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <span className="truncate">{formatDate(design.updatedAt)}</span>
                    </div>
                  </div>

                  {/* Tags/Status */}
                  {design.data?.status && (
                    <div className="mt-2">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        design.data.status === 'active' 
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                          : design.data.status === 'in-progress'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
                          : 'bg-gray-100 text-gray-700 dark:bg-gray-900/30 dark:text-gray-400'
                      }`}>
                        {design.data.status}
                      </span>
                    </div>
                  )}
                </div>
              </div>
                );
              })}
            </div>
          )}

          {/* Projects List View */}
          {!isLoading && !error && viewMode === 'list' && (
            <div className="space-y-2">
              {designs.map((design) => {
                const canManage = Boolean(session?.access_token && design.isOwner !== false);
                return (
                <div
                  key={design.id}
                  data-testid={`project-card-${design.id}`}
                  onClick={() => router.push(`/design?id=${design.id}`)}
                  className="cursor-pointer bg-white/95 dark:bg-slate-900/90 rounded-xl border border-sky-200/80 dark:border-slate-700 border-l-4 border-l-teal-400 dark:border-l-teal-500 p-4 hover:shadow-md hover:shadow-teal-900/10 transition-shadow duration-200 group"
                >
                  <div className="flex items-center gap-4">
                    {/* Thumbnail */}
                    <div className="w-20 h-20 rounded-lg bg-sky-50 dark:bg-neutral-900 overflow-hidden shrink-0">
                      {design.thumbnail || (design.items && design.items.length > 0) ? (
                        <DesignThumbnail
                          src={design.thumbnail}
                          alt={design.name}
                          accessToken={session?.access_token}
                          items={design.items}
                          connections={design.connections}
                          designGroups={design.designGroups}
                          className="w-full h-full object-cover motion-safe:group-hover:scale-105 motion-safe:transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ImageIcon size={24} className="text-teal-600 dark:text-teal-400" aria-hidden="true" />
                        </div>
                      )}
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      <h3 data-testid={`project-title-${design.id}`} className="text-base font-semibold text-gray-900 dark:text-gray-100 mb-1 truncate">
                        {design.name}
                      </h3>
                      <div className="flex items-center gap-4 text-xs text-gray-600 dark:text-gray-400">
                        <div className="flex items-center gap-1">
                          <Calendar size={12} className="text-sky-600 dark:text-sky-400" aria-hidden="true" />
                          <span>Created: {formatDate(design.createdAt)}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Clock size={12} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          <span>Updated: {formatDate(design.updatedAt)}</span>
                        </div>
                        {design.data?.status && (
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-medium ${
                            design.data.status === 'active' 
                              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                              : design.data.status === 'in-progress'
                              ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
                              : 'bg-gray-100 text-gray-700 dark:bg-gray-900/30 dark:text-gray-400'
                          }`}>
                            {design.data.status}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1">
                      {isPending && deletingId === design.id ? (
                        <Loader2 className="w-6 h-6 text-gray-400 animate-spin" />
                      ) : (
                        <>
                          {canManage && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleVisibility(design);
                              }}
                              disabled={togglingVisibilityId === design.id}
                              className={`mr-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
                                design.isPublic
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                              }`}
                            >
                              {togglingVisibilityId === design.id ? (
                                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                              ) : design.isPublic ? (
                                <Globe size={12} aria-hidden="true" />
                              ) : (
                                <Lock size={12} aria-hidden="true" />
                              )}
                              <span>{design.isPublic ? 'Public' : 'Private'}</span>
                            </button>
                          )}
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              router.push(`/design?id=${design.id}`);
                            }}
                            data-testid={`project-view-edit-control-${design.id}`}
                            aria-label={`View ${design.name}`}
                            className="p-2 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-900/40 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                            disabled={isPending}
                          >
                            <Eye size={16} aria-hidden="true" />
                          </button>
                          {canManage && (
                            <>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  router.push(`/design?id=${design.id}`);
                                }}
                                aria-label={`Edit ${design.name}`}
                                className="p-2 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-900/40 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                                disabled={isPending}
                              >
                                <Edit size={16} aria-hidden="true" />
                              </button>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteDesign(design.id);
                                }}
                                data-testid={`project-delete-button-${design.id}`}
                                aria-label={`Delete ${design.name}`}
                                className="p-2 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                                disabled={isPending}
                              >
                                <Trash2 size={16} className="text-red-600 dark:text-red-400" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}

          {/* Empty State */}
          {!isLoading && !error && designs.length === 0 && (
            <div className="text-center py-20">
              <div className="w-20 h-20 bg-teal-100 dark:bg-teal-900/50 rounded-full flex items-center justify-center mx-auto mb-6">
                <Plus size={32} className="text-teal-700 dark:text-teal-300" aria-hidden="true" />
              </div>
              <h3 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-2">
                No designs yet
              </h3>
              <p className="text-gray-600 dark:text-gray-400 mb-6">
                Create your first design to get started
              </p>
              <Link
                href="/design?id=new"
                className={`${primaryActionClasses} px-6 py-3`}
              >
                <Plus size={18} aria-hidden="true" />
                Create Project
              </Link>
            </div>
          )}

        </div>
      </main>

      {/* Footer */}
      <Footer showFullSections={true} />
    </div>
    </>
  );
}

export default MyDesigns;
