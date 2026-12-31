import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { AuthScreen } from './components/AuthScreen';
import { FilesPage } from './components/FilesPage';
import { HomePage } from './components/HomePage';
import { PlaceholderPage } from './components/PlaceholderPage';
import { SettingsPage } from './components/SettingsPage';
import { api, ApiError } from './lib/api';
import {
  clearStoredSession,
  readStoredSession,
  writeStoredSession,
} from './lib/format';
import type { AppUser, NavTab } from './types';

const SESSION_SYNC_INTERVAL_MS = 6000;

export default function App() {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [users, setUsers] = useState<AppUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  const currentUserIdRef = useRef<string | null>(null);
  currentUserIdRef.current = currentUser?.id ?? null;

  const forceLogout = useCallback((notice?: string) => {
    clearStoredSession();
    setCurrentUser(null);
    setUsers([]);
    setActiveTab('home');
    if (notice) {
      setSessionNotice(notice);
    }
  }, []);

  const refreshUsers = useCallback(async () => {
    try {
      const res = await api.getUsers();
      setUsers(res.users);
      setUsersError(null);
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : 'Unable to refresh workspace members.');
    } finally {
      setUsersLoading(false);
    }
  }, []);

  // Restore persisted session on app boot (never auto-logout on transient network errors)
  useEffect(() => {
    let active = true;

    const restore = async () => {
      const saved = readStoredSession();
      if (!saved) {
        if (active) setBooting(false);
        return;
      }

      // Immediately restore optimistic shell from stored id/username so users stay signed in across refreshes
      const fallbackUser: AppUser = {
        id: saved.id,
        username: saved.username,
        avatar_url: 'color:#10B981',
        theme_preference: 'dark',
        is_online: true,
        is_admin: false,
        is_blocked: false,
        created_at: new Date().toISOString(),
      };

      try {
        const res = await api.syncSession(saved.id);
        if (!active) return;
        if (res.blocked) {
          forceLogout('Your account has been blocked by the Admin.');
          return;
        }
        setCurrentUser(res.user);
        writeStoredSession({ id: res.user.id, username: res.user.username });
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 404 || err.payload.deleted === true)) {
          forceLogout('Your account has been removed by the Admin.');
          return;
        }
        // Keep the user signed in on temporary network/server errors
        setCurrentUser(fallbackUser);
      } finally {
        if (active) setBooting(false);
      }
    };

    void restore();
    return () => {
      active = false;
    };
  }, [forceLogout]);

  // Load users immediately upon sign-in, and sync both session + users every 6 seconds
  useEffect(() => {
    if (!currentUser?.id) return;

    setUsersLoading(true);
    void refreshUsers();

    const intervalId = window.setInterval(async () => {
      const activeId = currentUserIdRef.current;
      if (!activeId) return;

      try {
        const res = await api.syncSession(activeId);
        if (res.blocked || res.user.is_blocked === true) {
          forceLogout('Your account has been blocked by the Admin.');
          return;
        }
        setCurrentUser(res.user);
        writeStoredSession({ id: res.user.id, username: res.user.username });
      } catch (err) {
        // ONLY force-logout when the row was deleted (404 / deleted flag)
        if (err instanceof ApiError && (err.status === 404 || err.payload.deleted === true)) {
          forceLogout('Your account has been removed by the Admin.');
          return;
        }
        // Ignore transient network blips and timeouts
      }

      void refreshUsers();
    }, SESSION_SYNC_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [currentUser?.id, forceLogout, refreshUsers]);

  const handleAuthenticated = (user: AppUser) => {
    setSessionNotice(null);
    writeStoredSession({ id: user.id, username: user.username });
    setCurrentUser(user);
    setActiveTab('home');
  };

  const handleLogout = async () => {
    const id = currentUser?.id;
    clearStoredSession();
    setCurrentUser(null);
    setUsers([]);
    setActiveTab('home');
    if (id) {
      await api.logout(id).catch(() => {});
    }
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0F19] text-[#9CA3AF]">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-[#10B981]" aria-hidden="true" />
          <span>Loading workspace...</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        sessionNotice={sessionNotice}
        onDismissNotice={() => setSessionNotice(null)}
      />
    );
  }

  const onlineCount = users.filter((u) => u.is_online === true).length;

  return (
    <div className="min-h-screen bg-[#0B0F19] text-[#F9FAFB]">
      <AppHeader
        currentUser={currentUser}
        onlineCount={onlineCount}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLogout={() => void handleLogout()}
      />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {activeTab === 'home' && (
          <HomePage
            currentUser={currentUser}
            users={users}
            loading={usersLoading}
            error={usersError}
            onRefreshUsers={refreshUsers}
          />
        )}
        {activeTab === 'files' && <FilesPage />}
        {activeTab === 'chat' && <PlaceholderPage kind="chat" />}
        {activeTab === 'project' && <PlaceholderPage kind="project" />}
        {activeTab === 'setting' && <SettingsPage />}
      </main>
    </div>
  );
}
