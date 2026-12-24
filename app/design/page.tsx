'use client'

import React, { useEffect, Suspense, useState, useTransition, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { List, Sparkles, Loader2, Pencil } from 'lucide-react';
import CanvasTool from '../../components/CanvasTool';
import ChatSidebar from '../../components/ChatSidebar';
import { useAuth } from '@/components/AuthProvider';
import Auth from '@/components/Auth';
import ProfileSignInMenu from '@/components/ProfileSignInMenu';
import MenuIcon from '../../components/MenuIcon';
import AppMobileMenu from '../../components/AppMobileMenu';
import { toast } from 'sonner';
import { useTheme } from '../../components/ThemeProvider';
import { getDesign, updateDesignTitle } from '../actions/designs';
import { clearDesignCache, getDesignCacheKey } from '../../lib/localCache';
import { Design } from '@/types';
import InlineEditText from '@/components/InlineEditText';
import PDFUploadButton from '@/components/PDFUploadButton';


function DesignPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const designId = searchParams.get('id');
  const { session } = useAuth();
  const [isPending, startTransition] = useTransition();
  const [menuOpen, setMenuOpen] = useState(false);
  const { user } = useAuth();
  const { toggleTheme } = useTheme();
  const [titleState, setTitleState] = useState<{ key: string; name: string } | null>(null);
  const [accessState, setAccessState] = useState<{ key: string; isOwner: boolean; isPublic: boolean } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [refreshCanvas, setRefreshCanvas] = useState(0);

  const localCacheKey = getDesignCacheKey(designId, session?.user.id);
  const title = titleState?.key === localCacheKey ? titleState.name : '';
  const canEditDesign =
    designId === 'new' ||
    Boolean(session?.access_token && (accessState?.key !== localCacheKey || accessState.isOwner));

  const handleTitleChange = useCallback((newTitle: string) => {
    setTitleState({ key: localCacheKey, name: newTitle });
  }, [localCacheKey]);

  const handleAccessChange = useCallback((access: { isOwner: boolean; isPublic: boolean }) => {
    setAccessState({ key: localCacheKey, ...access });
  }, [localCacheKey]);

  return (
    <>
      <div className="fixed inset-0 z-[99] flex flex-col bg-white dark:bg-neutral-900">
        <ChatSidebar sourceDesignId={designId || undefined} sourceDesignName={title || undefined} />
        <header className="h-16 border-b border-gray-200 dark:border-neutral-700 flex items-center justify-between px-4 sm:px-8 bg-white dark:bg-neutral-800 shrink-0">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <button
              onClick={() => router.push('/mydesigns')}
              className="flex items-center gap-2 text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors shrink-0"
              title="Click here to see your creations"
            >
              <List size={22} className="shrink-0" />
              <span className="font-medium hidden xs:inline">My Creations</span>
            </button>
            
            {/* PDF Upload Button */}
            {session?.access_token && (
              <PDFUploadButton userId={user?.id} />
            )}
            
            <div className="flex items-center gap-2 min-w-0 overflow-hidden">
              <Sparkles size={20} className="text-blue-600 dark:text-blue-400 shrink-0" />
              {designId === 'new' ? (
                <span className="text-lg font-bold text-gray-900 dark:text-gray-100">New Creation</span>
              ) : (
                <>
                  <InlineEditText
                    value={title || 'Loading...'}
                    editable={canEditDesign}
                    loading={isSaving}
                    onSave={async (newTitle) => {
                      if (!designId || !session?.access_token) return;
                      setIsSaving(true);
                      if (!newTitle) {
                        toast.error('Title cannot be empty');
                        setIsSaving(false);
                        return;
                      }
                      const result = await updateDesignTitle(designId, { name: newTitle }, session.access_token);
                      setIsSaving(false);
                      if (result.success && result.data) {
                        setTitleState({ key: localCacheKey, name: result.data.name || newTitle });
                        toast.success('Title updated!');
                        // Clear the cache and trigger a refresh in CanvasTool
                        clearDesignCache(localCacheKey);
                        setRefreshCanvas(prev => prev + 1);
                      } else {
                        toast.error(result.error || 'Failed to update title');
                      }
                    }}
                    className="text-gray-900 dark:text-gray-100"
                  />
                </>
              )}
            </div>
          </div>
          {/* Desktop actions */}
          <div className="hidden sm:flex items-center gap-3">
            {designId && designId !== 'new' && !canEditDesign && (
              <span
                data-testid="canvas-readonly-badge"
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/30 bg-teal-50 dark:bg-teal-950/60 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300"
                title="Explore, inspect nodes, and run simulations. Only the owner can save changes."
              >
                Read-only Showcase
              </span>
            )}
            <ProfileSignInMenu />
          </div>
          {/* Mobile actions: only menu button */}
          <div className="flex sm:hidden items-center gap-1">
            <button
              className="ml-1 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors focus:outline-none"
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
            setMenuOpen(false); }}
          onHome={() => { setMenuOpen(false); router.push('/mydesigns'); }}
          onSignOut={async () => {
            setMenuOpen(false);
            if (user) {
              const { supabase } = await import('../../lib/supabaseClient');
              await supabase.auth.signOut();
              router.refresh && router.refresh();
            } else {
              router.push('/login');
            }
          }}
        />
        <div className="flex-1 overflow-hidden">
          <CanvasTool designId={designId} onTitleChange={handleTitleChange} onAccessChange={handleAccessChange} refreshCanvas={refreshCanvas} />
        </div>
      </div>
    </>
  );
}

export default function DesignPage() {
  return (
    <Suspense fallback={
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-white dark:bg-neutral-900">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading design...</p>
        </div>
      </div>
    }>
      <DesignPageContent />
    </Suspense>
  );
}
