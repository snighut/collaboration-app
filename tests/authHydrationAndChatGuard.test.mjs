import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const authProviderSource = fs.readFileSync(
  path.resolve(process.cwd(), 'components/AuthProvider.tsx'),
  'utf8',
);

const chatSidebarSource = fs.readFileSync(
  path.resolve(process.cwd(), 'components/ChatSidebar.tsx'),
  'utf8',
);

test('AuthProvider re-syncs on mobile pageshow/visibilitychange without clobbering active session on transient errors', () => {
  assert.match(authProviderSource, /window\.addEventListener\('pageshow',\s*handlePageShow\)/);
  assert.match(authProviderSource, /event\.persisted/);
  assert.match(authProviderSource, /document\.addEventListener\('visibilitychange',\s*handleVisibilityChange\)/);
  assert.match(authProviderSource, /document\.visibilityState === 'visible'/);
  assert.match(authProviderSource, /if \(isInitial\) settle\(null\)/);
  assert.match(authProviderSource, /window\.removeEventListener\('pageshow',\s*handlePageShow\)/);
  assert.match(authProviderSource, /document\.removeEventListener\('visibilitychange',\s*handleVisibilityChange\)/);
});

test('ChatSidebar gates sign-in prompts on !authLoading and routes Sign in via client router.push', () => {
  assert.match(chatSidebarSource, /const \{ session, loading: authLoading \} = useAuth\(\);/);
  assert.match(chatSidebarSource, /\{!authLoading && !session\?\.access_token && \(/);
  assert.match(chatSidebarSource, /router\.push\(`\/login\?redirect=\$\{encodeURIComponent\(currentPath\)\}`\)/);
  assert.match(
    chatSidebarSource,
    /\{authLoading\s*\?\s*''\s*:\s*!isSignedIn\s*\?\s*' \(sign in for Gemini\)'/,
  );
});

test('ChatSidebar collapses Generation constraints by default and guards short-desktop button layout', () => {
  assert.match(chatSidebarSource, /const \[showConstraints, setShowConstraints\] = useState\(false\);/);
  assert.match(chatSidebarSource, /const \[isShortDesktop, setIsShortDesktop\] = useState\(false\);/);
  assert.match(chatSidebarSource, /isShortDesktop/);
});
