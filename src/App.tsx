import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { AuthScreen } from './components/AuthScreen';
import { ChatPage } from './components/ChatPage';
import { FilePreviewModal, type PreviewableFile } from './components/FilePreviewModal';
import { FilesPage } from './components/FilesPage';
import { HomePage } from './components/HomePage';
import { ProjectPage } from './components/ProjectPage';
import { SettingsPage } from './components/SettingsPage';
import { ShareForwardModal, type SharePayload } from './components/ShareForwardModal';
import { ToastContainer } from './components/ToastContainer';
import { api, ApiError } from './lib/api';
import {
  clearStoredSession,
  playNotificationChime,
  readNotifPrefs,
  readStoredSession,
  SESSION_MAX_MS,
  writeNotifPrefs,
  writeStoredSession,
} from './lib/format';
import type {
  AppFolder,
  AppItem,
  AppUser,
  ChatConversation,
  ChatMessage,
  NavTab,
  NotificationPrefs,
  PermissionRequest,
  ToastItem,
} from './types';

const SESSION_SYNC_INTERVAL_MS = 6000;

export default function App() {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [loginTimestamp, setLoginTimestamp] = useState<string>('');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [resettingSession, setResettingSession] = useState<boolean>(false);
  const [booting, setBooting] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [users, setUsers] = useState<AppUser[]>([]);
  const [folders, setFolders] = useState<AppFolder[]>([]);
  const [items, setItems] = useState<AppItem[]>([]);
  const [permissionRequests, setPermissionRequests] = useState<PermissionRequest[]>([]);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => readNotifPrefs());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [targetFolderId, setTargetFolderId] = useState<string | null>(null);
  const [targetConversationId, setTargetConversationId] = useState<string | null>(null);

  const currentUserRef = useRef<AppUser | null>(null);
  currentUserRef.current = currentUser;
  const loginTsRef = useRef<string>('');
  loginTsRef.current = loginTimestamp;
  const expiringRef = useRef<boolean>(false);
  const notifPrefsRef = useRef<NotificationPrefs>(notifPrefs);
  notifPrefsRef.current = notifPrefs;
  const knownMsgIdsRef = useRef<Set<string>>(new Set());
  const knownReqIdsRef = useRef<Set<string>>(new Set());
  const initialSyncDoneRef = useRef(false);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const updateNotifPrefs = useCallback((next: NotificationPrefs) => {
    setNotifPrefs(next);
    writeNotifPrefs(next);
  }, []);

  const forceLogout = useCallback((notice?: string) => {
    clearStoredSession();
    setCurrentUser(null);
    setLoginTimestamp('');
    setElapsedSeconds(0);
    setResettingSession(false);
    setUsers([]);
    setFolders([]);
    setItems([]);
    setPermissionRequests([]);
    setConversations([]);
    setMessages([]);
    setPreviewFile(null);
    setSharePayload(null);
    setTargetFolderId(null);
    setTargetConversationId(null);
    setActiveTab('home');
    knownMsgIdsRef.current.clear();
    knownReqIdsRef.current.clear();
    initialSyncDoneRef.current = false;
    expiringRef.current = false;
    if (notice) {
      setSessionNotice(notice);
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    const activeUser = currentUserRef.current;
    if (!activeUser) return;

    const [usersRes, foldersRes, itemsRes, reqsRes, convsRes, msgsRes] =
      await Promise.allSettled([
        api.getUsers(),
        api.getFolders(),
        api.getItems(),
        api.getPermissionRequests(),
        api.getConversations(),
        api.getMessages(),
      ]);

    if (usersRes.status === 'fulfilled') {
      setUsers(usersRes.value.users);
      setUsersError(null);
    } else {
      setUsersError(
        usersRes.reason instanceof Error
          ? usersRes.reason.message
          : 'Unable to refresh workspace members.'
      );
    }

    if (foldersRes.status === 'fulfilled') {
      setFolders(foldersRes.value.folders);
    }
    if (itemsRes.status === 'fulfilled') {
      setItems(itemsRes.value.items);
    }
    if (convsRes.status === 'fulfilled') {
      setConversations(convsRes.value.conversations);
    }

    const prefs = notifPrefsRef.current;
    let chimePlayed = false;
    const maybeChime = () => {
      if (prefs.soundEnabled && !chimePlayed) {
        chimePlayed = true;
        playNotificationChime();
      }
    };

    if (reqsRes.status === 'fulfilled') {
      const nextReqs = reqsRes.value.requests;
      if (initialSyncDoneRef.current) {
        for (const r of nextReqs) {
          if (
            !knownReqIdsRef.current.has(r.id) &&
            r.status === 'pending' &&
            r.owner_id === activeUser.id &&
            prefs.permissionAlerts
          ) {
            pushToast({
              tone: 'warning',
              title: 'Edit Access Request',
              message: `${r.requester_name} requested access to "${r.folder_name}".`,
            });
            maybeChime();
          }
        }
      }
      knownReqIdsRef.current = new Set(nextReqs.map((r) => r.id));
      setPermissionRequests(nextReqs);
    }

    if (msgsRes.status === 'fulfilled') {
      const nextMsgs = msgsRes.value.messages;
      const latestConvs =
        convsRes.status === 'fulfilled' ? convsRes.value.conversations : [];
      const memberConvIds = new Set(
        latestConvs
          .filter((c) => (c.members || []).includes(activeUser.id))
          .map((c) => c.id)
      );

      if (initialSyncDoneRef.current) {
        for (const m of nextMsgs) {
          if (knownMsgIdsRef.current.has(m.id)) continue;
          if (m.sender_id === activeUser.id) continue;
          if (memberConvIds.size > 0 && !memberConvIds.has(m.conversation_id)) continue;

          if (m.message_type === 'project' && prefs.projectAlerts) {
            pushToast({
              tone: 'info',
              title: 'Project Shared',
              message: `${m.sender_name} shared "${m.metadata?.project_name || 'a project'}".`,
            });
            maybeChime();
          } else if (m.message_type !== 'permission_request' && prefs.chatAlerts) {
            pushToast({
              tone: 'info',
              title: m.sender_name,
              message:
                m.message_type === 'file'
                  ? `Sent a file: ${m.metadata?.file_title || m.content}`
                  : m.content || 'New message',
            });
            maybeChime();
          }
        }
      }
      knownMsgIdsRef.current = new Set(nextMsgs.map((m) => m.id));
      setMessages(nextMsgs);
    }

    initialSyncDoneRef.current = true;
    setWorkspaceLoading(false);
  }, [pushToast]);

  // Restore persisted session on app boot (never auto-logout on transient network errors)
  useEffect(() => {
    let active = true;

    const restore = async () => {
      const saved = readStoredSession();
      if (!saved) {
        if (active) setBooting(false);
        return;
      }

      const savedTs = saved.last_login_at || new Date().toISOString();
      const savedMs = new Date(savedTs).getTime();
      if (Number.isFinite(savedMs) && Date.now() - savedMs >= SESSION_MAX_MS) {
        await api.logout(saved.id).catch(() => {});
        if (active) {
          forceLogout('Your 10-minute session expired. Please sign in again.');
          setBooting(false);
        }
        return;
      }

      const fallbackUser: AppUser = {
        id: saved.id,
        username: saved.username,
        avatar_url: 'color:#10B981',
        theme_preference: 'dark',
        is_online: true,
        is_admin: false,
        is_blocked: false,
        last_login_at: savedTs,
        created_at: new Date().toISOString(),
      };

      try {
        const res = await api.syncSession(saved.id);
        if (!active) return;
        if (res.blocked || res.user.is_blocked === true) {
          forceLogout('Your account has been blocked by the Admin.');
          return;
        }
        const authoritativeTs = saved.last_login_at || res.user.last_login_at || savedTs;
        const authMs = new Date(authoritativeTs).getTime();
        if (Number.isFinite(authMs) && Date.now() - authMs >= SESSION_MAX_MS) {
          await api.logout(res.user.id).catch(() => {});
          forceLogout('Your 10-minute session expired. Please sign in again.');
          return;
        }
        setCurrentUser(res.user);
        setLoginTimestamp(authoritativeTs);
        setElapsedSeconds(Math.max(0, Math.floor((Date.now() - authMs) / 1000)));
        writeStoredSession({
          id: res.user.id,
          username: res.user.username,
          last_login_at: authoritativeTs,
        });
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 404 || err.payload.deleted === true)) {
          forceLogout('Your account has been removed by the Admin.');
          return;
        }
        // Keep user signed in across temporary network/server errors
        setCurrentUser(fallbackUser);
        setLoginTimestamp(savedTs);
        setElapsedSeconds(Math.max(0, Math.floor((Date.now() - savedMs) / 1000)));
      } finally {
        if (active) setBooting(false);
      }
    };

    void restore();
    return () => {
      active = false;
    };
  }, [forceLogout]);

  // Strict refresh-safe 10-minute auto-logout (interval + exact timeout + visibilitychange/focus)
  useEffect(() => {
    if (!currentUser?.id || !loginTimestamp) return;

    let expiryTimeoutId: number | null = null;

    const triggerExpiryLogout = (userId: string) => {
      if (expiringRef.current) return;
      expiringRef.current = true;
      setElapsedSeconds(Math.floor(SESSION_MAX_MS / 1000));
      clearStoredSession();
      void api
        .logout(userId)
        .catch(() => {})
        .finally(() => {
          forceLogout('Your 10-minute session expired. Please sign in again.');
        });
    };

    const tick = () => {
      const activeUser = currentUserRef.current;
      const ts = loginTsRef.current;
      if (!activeUser || !ts || expiringRef.current) return;
      const startMs = new Date(ts).getTime();
      if (!Number.isFinite(startMs)) return;

      const elapsedMs = Date.now() - startMs;
      if (elapsedMs >= SESSION_MAX_MS) {
        triggerExpiryLogout(activeUser.id);
        return;
      }
      setElapsedSeconds(Math.max(0, Math.floor(elapsedMs / 1000)));
    };

    const startMs = new Date(loginTimestamp).getTime();
    if (Number.isFinite(startMs)) {
      const remainingMs = Math.max(0, SESSION_MAX_MS - (Date.now() - startMs));
      expiryTimeoutId = window.setTimeout(() => {
        const activeUser = currentUserRef.current;
        if (activeUser && !expiringRef.current) {
          triggerExpiryLogout(activeUser.id);
        }
      }, remainingMs);
    }

    const handleVisibilityOrFocus = () => {
      tick();
    };

    tick();
    const timerId = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(timerId);
      if (expiryTimeoutId !== null) window.clearTimeout(expiryTimeoutId);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
    };
  }, [currentUser?.id, loginTimestamp, forceLogout]);

  // Load workspace immediately upon sign-in, and sync session + data every 6 seconds
  useEffect(() => {
    if (!currentUser?.id) return;

    setWorkspaceLoading(true);
    void refreshWorkspace();

    const intervalId = window.setInterval(async () => {
      const activeId = currentUserRef.current?.id;
      if (!activeId) return;

      try {
        const res = await api.syncSession(activeId);
        if (res.blocked || res.user.is_blocked === true) {
          forceLogout('Your account has been blocked by the Admin.');
          return;
        }
        setCurrentUser(res.user);
        const keepTs = loginTsRef.current || res.user.last_login_at || new Date().toISOString();
        writeStoredSession({
          id: res.user.id,
          username: res.user.username,
          last_login_at: keepTs,
        });
      } catch (err) {
        // ONLY force-logout when the user's row is deleted
        if (err instanceof ApiError && (err.status === 404 || err.payload.deleted === true)) {
          forceLogout('Your account has been removed by the Admin.');
          return;
        }
      }

      void refreshWorkspace();
    }, SESSION_SYNC_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [currentUser?.id, forceLogout, refreshWorkspace]);

  const handleAuthenticated = (user: AppUser) => {
    setSessionNotice(null);
    knownMsgIdsRef.current.clear();
    knownReqIdsRef.current.clear();
    initialSyncDoneRef.current = false;
    expiringRef.current = false;
    const ts = user.last_login_at || new Date().toISOString();
    setLoginTimestamp(ts);
    setElapsedSeconds(0);
    writeStoredSession({
      id: user.id,
      username: user.username,
      last_login_at: ts,
    });
    setCurrentUser({ ...user, last_login_at: ts });
    setActiveTab('home');
  };

  const handleResetSessionTimer = useCallback(async () => {
    const active = currentUserRef.current;
    if (!active) return;
    setResettingSession(true);
    const localNow = new Date().toISOString();
    try {
      const res = await api.resetSessionTimer(localNow);
      const syncedTs = res.last_login_at || localNow;
      setLoginTimestamp(syncedTs);
      setElapsedSeconds(0);
      writeStoredSession({
        id: active.id,
        username: active.username,
        last_login_at: syncedTs,
      });
      setCurrentUser((prev) => (prev ? { ...prev, last_login_at: syncedTs } : prev));
      pushToast({
        tone: 'success',
        title: 'Session timer reset',
        message: 'Your 10-minute session window has started over.',
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Reset failed',
        message: err instanceof Error ? err.message : 'Could not reset session timer.',
      });
    } finally {
      setResettingSession(false);
    }
  }, [pushToast]);

  const handleLogout = async () => {
    const id = currentUser?.id;
    forceLogout();
    if (id) {
      await api.logout(id).catch(() => {});
    }
  };

  const handleOpenProject = useCallback((projectId: string) => {
    setTargetFolderId(projectId);
    setActiveTab('files');
  }, []);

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
        loginTimestamp={loginTimestamp || currentUser.last_login_at || new Date().toISOString()}
        elapsedSeconds={elapsedSeconds}
        resettingSession={resettingSession}
        onResetSession={handleResetSessionTimer}
        onSelectTab={setActiveTab}
        onLogout={() => void handleLogout()}
      />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {activeTab === 'home' && (
          <HomePage
            currentUser={currentUser}
            users={users}
            folders={folders}
            items={items}
            conversations={conversations}
            messages={messages}
            loading={workspaceLoading}
            error={usersError}
            onRefreshAll={refreshWorkspace}
          />
        )}

        {activeTab === 'files' && (
          <FilesPage
            currentUser={currentUser}
            users={users}
            folders={folders}
            items={items}
            permissionRequests={permissionRequests}
            initialFolderId={targetFolderId}
            onClearInitialFolder={() => setTargetFolderId(null)}
            onRefreshData={refreshWorkspace}
            onPreviewFile={setPreviewFile}
            onOpenShare={setSharePayload}
            onToast={pushToast}
          />
        )}

        {activeTab === 'chat' && (
          <ChatPage
            currentUser={currentUser}
            users={users}
            items={items}
            conversations={conversations}
            messages={messages}
            initialConversationId={targetConversationId}
            onClearInitialConversation={() => setTargetConversationId(null)}
            onRefreshAll={refreshWorkspace}
            onPreviewFile={setPreviewFile}
            onOpenProject={handleOpenProject}
            onOpenShare={setSharePayload}
            onToast={pushToast}
          />
        )}

        {activeTab === 'project' && (
          <ProjectPage
            currentUser={currentUser}
            folders={folders}
            onOpenProject={handleOpenProject}
            onOpenShare={setSharePayload}
            onRefreshData={refreshWorkspace}
            onToast={pushToast}
          />
        )}

        {activeTab === 'setting' && (
          <SettingsPage
            currentUser={currentUser}
            notifPrefs={notifPrefs}
            onUpdateNotifPrefs={updateNotifPrefs}
            onRefreshWorkspace={refreshWorkspace}
            onToast={pushToast}
          />
        )}
      </main>

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />

      <ShareForwardModal
        payload={sharePayload}
        currentUser={currentUser}
        users={users}
        conversations={conversations}
        onClose={() => setSharePayload(null)}
        onSent={(count, targetConvIds) => {
          pushToast({
            tone: 'success',
            title: 'Shared successfully',
            message: `Sent to ${count} ${count === 1 ? 'chat' : 'chats'}.`,
          });
          void refreshWorkspace();
          if (targetConvIds.length > 0) {
            setTargetConversationId(targetConvIds[0]);
            setActiveTab('chat');
          }
        }}
        onError={(message) =>
          pushToast({
            tone: 'error',
            title: 'Share failed',
            message,
          })
        }
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
