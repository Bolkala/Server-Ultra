import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  ArrowLeft,
  Ban,
  Briefcase,
  Check,
  CheckCheck,
  Copy,
  FileText,
  FolderLock,
  Forward,
  Globe,
  Info,
  Loader2,
  Lock,
  LogOut,
  MoreVertical,
  Paperclip,
  Plus,
  Search,
  Send,
  Trash2,
  User,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { displayFileName, formatFileSize, formatTimeShort } from '../lib/format';
import {
  MAX_UPLOAD_BYTES,
  type AppItem,
  type AppUser,
  type ChatConversation,
  type ChatMessage,
  type ToastItem,
} from '../types';
import type { PreviewableFile } from './FilePreviewModal';
import type { SharePayload } from './ShareForwardModal';
import { UserAvatar } from './UserAvatar';

interface ChatPageProps {
  currentUser: AppUser;
  users: AppUser[];
  items: AppItem[];
  conversations: ChatConversation[];
  messages: ChatMessage[];
  initialConversationId?: string | null;
  onClearInitialConversation?: () => void;
  onRefreshAll: () => Promise<void>;
  onPreviewFile: (file: PreviewableFile) => void;
  onOpenProject: (projectId: string) => void;
  onOpenShare: (payload: SharePayload) => void;
  onToast: (toast: Omit<ToastItem, 'id'>) => void;
}

export function ChatPage({
  currentUser,
  users,
  items,
  conversations,
  messages,
  initialConversationId,
  onClearInitialConversation,
  onRefreshAll,
  onPreviewFile,
  onOpenProject,
  onOpenShare,
  onToast,
}: ChatPageProps) {
  const [search, setSearch] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingMessages, setPendingMessages] = useState<ChatMessage[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newKind, setNewKind] = useState<'dm' | 'private_group' | 'public_group'>('dm');
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [requireApproval, setRequireApproval] = useState(false);
  const [pickedMembers, setPickedMembers] = useState<string[]>([]);
  const [creatingChat, setCreatingChat] = useState(false);

  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [contextConv, setContextConv] = useState<ChatConversation | null>(null);
  const [contextMsg, setContextMsg] = useState<ChatMessage | null>(null);
  const [respondingReqId, setRespondingReqId] = useState<string | null>(null);

  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const lastTypingPingRef = useRef<number>(0);
  const typingStopTimerRef = useRef<number | null>(null);
  const lastTypedConvIdRef = useRef<string | null>(null);
  const markedReadIdsRef = useRef<Set<string>>(new Set());

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const getConversationTitle = (conv: ChatConversation) => {
    if (conv.type === 'dm') {
      const otherId = (conv.members || []).find((id) => id !== currentUser.id);
      if (otherId) return userMap.get(otherId)?.username || conv.name;
    }
    return conv.name;
  };

  const getConversationAvatar = (conv: ChatConversation) => {
    if (conv.type === 'dm') {
      const otherId = (conv.members || []).find((id) => id !== currentUser.id);
      if (otherId) return userMap.get(otherId)?.avatar_url || null;
    }
    return conv.avatar_url || null;
  };

  const getOtherDmUser = (conv: ChatConversation) => {
    if (conv.type !== 'dm') return null;
    const otherId = (conv.members || []).find((id) => id !== currentUser.id);
    return otherId ? userMap.get(otherId) || null : null;
  };

  // Auto-open recipient conversation when navigated from Share
  useEffect(() => {
    if (initialConversationId) {
      setSelectedConvId(initialConversationId);
      onClearInitialConversation?.();
    }
  }, [initialConversationId, onClearInitialConversation]);

  // Clear typing indicator when switching chats or unmounting
  useEffect(() => {
    const prevId = lastTypedConvIdRef.current;
    if (prevId && prevId !== selectedConvId) {
      void api.setTyping(prevId, false).catch(() => {});
      lastTypedConvIdRef.current = null;
      lastTypingPingRef.current = 0;
    }
    return () => {
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
    };
  }, [selectedConvId]);

  useEffect(() => {
    return () => {
      if (lastTypedConvIdRef.current) {
        void api.setTyping(lastTypedConvIdRef.current, false).catch(() => {});
      }
    };
  }, []);

  // Faster refresh while inside Chat so typing indicators & blue ticks feel live
  useEffect(() => {
    const id = window.setInterval(() => {
      void onRefreshAll();
    }, 3000);
    return () => window.clearInterval(id);
  }, [onRefreshAll]);

  const getActiveTypers = (conv: ChatConversation): string[] => {
    const raw = conv.typing_users;
    if (!raw || typeof raw !== 'object') return [];
    const now = Date.now();
    const names: string[] = [];
    for (const [uid, val] of Object.entries(raw)) {
      if (uid === currentUser.id) continue;
      const ts = typeof val === 'string' ? val : val && typeof val === 'object' ? val.at : undefined;
      const ms = ts ? new Date(ts).getTime() : NaN;
      if (!Number.isFinite(ms) || now - ms > 8000) continue;
      const fallbackName =
        (val && typeof val === 'object' && val.name) || userMap.get(uid)?.username || 'Someone';
      names.push(fallbackName);
    }
    return names;
  };

  const getLastMessage = (convId: string) => {
    const list = messages.filter(
      (m) => m.conversation_id === convId && !(m.deleted_for || []).includes(currentUser.id)
    );
    return list.length > 0 ? list[list.length - 1] : null;
  };

  // Unified chat list: DMs + Private Groups + ALL Public Groups (joined & discoverable), sorted by most recent activity
  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = conversations.filter((c) => {
      const isMember = (c.members || []).includes(currentUser.id);
      if (c.type !== 'public_group' && !isMember && !currentUser.is_admin) return false;
      if (!q) return true;
      return (
        getConversationTitle(c).toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
      );
    });
    return list.sort((a, b) => {
      const lastA = getLastMessage(a.id)?.created_at || a.updated_at || a.created_at;
      const lastB = getLastMessage(b.id)?.created_at || b.updated_at || b.created_at;
      return new Date(lastB).getTime() - new Date(lastA).getTime();
    });
  }, [conversations, messages, search, currentUser.id, currentUser.is_admin, userMap]);

  const activeConv = selectedConvId
    ? conversations.find((c) => c.id === selectedConvId) || null
    : null;

  const activeMessages = useMemo(() => {
    if (!activeConv) return [];
    const serverMsgs = messages.filter(
      (m) =>
        m.conversation_id === activeConv.id &&
        !(m.deleted_for || []).includes(currentUser.id)
    );
    const localPending = pendingMessages.filter((m) => m.conversation_id === activeConv.id);
    return [...serverMsgs, ...localPending];
  }, [messages, pendingMessages, activeConv, currentUser.id]);

  // Mark incoming unread messages as read when opening / viewing a chat
  useEffect(() => {
    if (!activeConv) return;
    const isMember = (activeConv.members || []).includes(currentUser.id);
    if (!isMember && !currentUser.is_admin) return;
    const unreadIncoming = messages.filter(
      (m) =>
        m.conversation_id === activeConv.id &&
        m.sender_id !== currentUser.id &&
        !(m.read_by || []).includes(currentUser.id) &&
        !markedReadIdsRef.current.has(m.id)
    );
    if (unreadIncoming.length === 0) return;
    for (const m of unreadIncoming) markedReadIdsRef.current.add(m.id);
    void api
      .markConversationRead(activeConv.id)
      .then(() => onRefreshAll())
      .catch(() => {
        for (const m of unreadIncoming) markedReadIdsRef.current.delete(m.id);
      });
  }, [activeConv?.id, messages, currentUser.id, currentUser.is_admin, onRefreshAll]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, selectedConvId]);

  const handleComposerChange = (value: string) => {
    setDraft(value);
    if (!activeConv) return;
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (!value.trim()) {
      if (lastTypedConvIdRef.current === activeConv.id) {
        lastTypedConvIdRef.current = null;
        lastTypingPingRef.current = 0;
        void api.setTyping(activeConv.id, false).catch(() => {});
      }
      return;
    }
    const now = Date.now();
    if (now - lastTypingPingRef.current >= 2500 || lastTypedConvIdRef.current !== activeConv.id) {
      lastTypingPingRef.current = now;
      lastTypedConvIdRef.current = activeConv.id;
      void api.setTyping(activeConv.id, true).catch(() => {});
    }
    const convId = activeConv.id;
    typingStopTimerRef.current = window.setTimeout(() => {
      if (lastTypedConvIdRef.current === convId) {
        lastTypedConvIdRef.current = null;
        lastTypingPingRef.current = 0;
        void api.setTyping(convId, false).catch(() => {});
      }
    }, 3500);
  };

  const handleSendText = async (e: FormEvent) => {
    e.preventDefault();
    const content = draft.trim();
    if (!activeConv || !content) return;
    const convId = activeConv.id;
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const optimisticMsg: ChatMessage = {
      id: tempId,
      conversation_id: convId,
      sender_id: currentUser.id,
      sender_name: currentUser.username,
      sender_avatar: currentUser.avatar_url,
      message_type: 'text',
      content,
      metadata: {},
      deleted_for: [],
      deleted_for_everyone: false,
      read_by: [currentUser.id],
      created_at: new Date().toISOString(),
      client_status: 'sending',
    };
    setDraft('');
    setPendingMessages((prev) => [...prev, optimisticMsg]);
    setSending(true);
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (lastTypedConvIdRef.current === convId) {
      lastTypedConvIdRef.current = null;
      lastTypingPingRef.current = 0;
      void api.setTyping(convId, false).catch(() => {});
    }
    try {
      await api.sendMessage({
        conversation_id: convId,
        message_type: 'text',
        content,
      });
      await onRefreshAll();
      setPendingMessages((prev) => prev.filter((m) => m.id !== tempId));
    } catch (err) {
      setPendingMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft(content);
      onToast({
        tone: 'error',
        title: 'Message failed',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setSending(false);
    }
  };

  const handleAttachFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setAttachMenuOpen(false);
    if (!file || !activeConv) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      onToast({
        tone: 'error',
        title: 'File too large',
        message: `${file.name} exceeds 10 MB.`,
      });
      return;
    }
    setUploadingFile(true);
    try {
      const uploaded = await api.uploadRawFile(file);
      await api.sendMessage({
        conversation_id: activeConv.id,
        message_type: 'file',
        content: uploaded.original_name,
        metadata: {
          file_url: uploaded.file_url,
          file_name: uploaded.file_name,
          file_title: uploaded.original_name,
          file_size: uploaded.file_size,
          mime_type: uploaded.mime_type,
        },
      });
      await onRefreshAll();
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Attachment failed',
        message: err instanceof Error ? err.message : 'Could not send file.',
      });
    } finally {
      setUploadingFile(false);
    }
  };

  const handleShareWorkspaceFile = async (item: AppItem) => {
    if (!activeConv) return;
    setWorkspacePickerOpen(false);
    try {
      await api.sendMessage({
        conversation_id: activeConv.id,
        message_type: 'file',
        content: item.title,
        metadata: {
          file_id: item.id,
          file_url: item.file_url,
          file_name: item.file_name,
          file_title: item.title,
          file_size: item.file_size || 0,
          mime_type: item.mime_type || '',
        },
      });
      await onRefreshAll();
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Share failed',
        message: err instanceof Error ? err.message : 'Could not share file.',
      });
    }
  };

  const handleStartDm = async (targetUser: AppUser) => {
    setCreatingChat(true);
    try {
      const res = await api.createConversation({
        type: 'dm',
        target_user_id: targetUser.id,
      });
      setNewModalOpen(false);
      await onRefreshAll();
      setSelectedConvId(res.conversation.id);
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not open chat',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setCreatingChat(false);
    }
  };

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    setCreatingChat(true);
    try {
      const res = await api.createConversation({
        type: newKind,
        name: groupName.trim(),
        description: groupDesc.trim(),
        require_approval: newKind === 'public_group' && requireApproval,
        members: pickedMembers,
      });
      setGroupName('');
      setGroupDesc('');
      setRequireApproval(false);
      setPickedMembers([]);
      setNewModalOpen(false);
      await onRefreshAll();
      setSelectedConvId(res.conversation.id);
      onToast({ tone: 'success', title: 'Group created', message: res.conversation.name });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not create group',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setCreatingChat(false);
    }
  };

  const handleJoinPublicGroup = async (conv: ChatConversation) => {
    try {
      const res = await api.joinGroup(conv.id);
      await onRefreshAll();
      if (res.status === 'joined') {
        setSelectedConvId(conv.id);
        onToast({ tone: 'success', title: 'Joined group', message: conv.name });
      } else {
        onToast({
          tone: 'info',
          title: 'Join request sent',
          message: `Waiting for a group admin to approve your request for "${conv.name}".`,
        });
      }
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not join group',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const handleExitGroup = async (conv: ChatConversation) => {
    try {
      await api.exitGroup(conv.id);
      setGroupInfoOpen(false);
      setContextConv(null);
      if (selectedConvId === conv.id) setSelectedConvId(null);
      await onRefreshAll();
      onToast({ tone: 'info', title: 'Left group', message: conv.name });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not exit group',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const handleDeleteChat = async (conv: ChatConversation) => {
    try {
      await api.deleteConversation(conv.id);
      setContextConv(null);
      if (selectedConvId === conv.id) setSelectedConvId(null);
      await onRefreshAll();
      onToast({ tone: 'success', title: 'Chat deleted' });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Delete failed',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const handleApprovePendingMember = async (conv: ChatConversation, uid: string, approve: boolean) => {
    const nextPending = (conv.pending_members || []).filter((id) => id !== uid);
    const nextMembers = approve
      ? [...new Set([...(conv.members || []), uid])]
      : conv.members || [];
    try {
      await api.updateConversation(conv.id, {
        pending_members: nextPending,
        members: nextMembers,
      });
      await onRefreshAll();
      onToast({ tone: 'success', title: approve ? 'Member approved' : 'Request declined' });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Update failed',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const handleRespondPermission = async (requestId: string, status: 'approved' | 'declined') => {
    setRespondingReqId(requestId);
    try {
      await api.respondPermissionRequest(requestId, status);
      await onRefreshAll();
      onToast({
        tone: status === 'approved' ? 'success' : 'info',
        title: status === 'approved' ? 'Access Approved' : 'Access Declined',
      });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not respond',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setRespondingReqId(null);
    }
  };

  const handleMessageAction = async (
    msg: ChatMessage,
    action: 'copy' | 'delete_for_me' | 'delete_for_everyone' | 'forward'
  ) => {
    setContextMsg(null);
    if (action === 'copy') {
      await navigator.clipboard.writeText(msg.content || '').catch(() => {});
      onToast({ tone: 'success', title: 'Copied to clipboard' });
      return;
    }
    if (action === 'forward') {
      onOpenShare({ kind: 'message', message: msg });
      return;
    }
    try {
      await api.messageAction(msg.id, action);
      await onRefreshAll();
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Action failed',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const startLongPress = (cb: () => void) => {
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      window.getSelection()?.removeAllRanges();
      cb();
    }, 520);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const isGroupAdmin =
    activeConv &&
    (currentUser.is_admin || (activeConv.admins || []).includes(currentUser.id));

  const workspaceShareableItems = useMemo(
    () =>
      items.filter(
        (i) => i.is_draft !== true && !(i.is_draft === undefined && !i.folder_id && i.owner_id === currentUser.id)
      ),
    [items, currentUser.id]
  );

  const activeTypers = activeConv ? getActiveTypers(activeConv) : [];

  return (
    <div className="overflow-hidden rounded-xl border border-[#1F2937] bg-[#111827]">
      <div className="flex h-[calc(100vh-200px)] min-h-[540px]">
        {/* Left Sidebar */}
        <aside
          className={`flex w-full flex-col border-r border-[#1F2937] bg-[#111827] md:w-80 lg:w-96 ${
            selectedConvId ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Sidebar Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#1F2937] px-4 py-3">
            <h1 className="text-base font-bold text-[#F9FAFB]">Chats</h1>
            <button
              type="button"
              onClick={() => {
                setNewKind('dm');
                setNewModalOpen(true);
              }}
              className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-[#10B981] px-2.5 text-xs font-semibold text-white hover:bg-[#059669]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          {/* Search */}
          <div className="border-b border-[#1F2937] px-3 py-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search chats, groups, or public channels..."
                className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] py-2 pl-9 pr-3 text-xs text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#10B981] focus:outline-none"
              />
            </div>
          </div>

          {/* Encryption Banner */}
          <div className="flex items-center gap-2 border-b border-[#1F2937] bg-[#0B141A]/70 px-3.5 py-2 text-[11px] text-[#8696A0]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
            <span>Messages and shared workspace files are encrypted</span>
          </div>

          {/* Unified Conversation List */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#1F2937]/60">
            {filteredConversations.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-[#9CA3AF]">
                No conversations yet. Click New to start a DM, private group, or public group.
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isMember = (conv.members || []).includes(currentUser.id);
                const isPending = (conv.pending_members || []).includes(currentUser.id);
                const isUnjoinedPublic = conv.type === 'public_group' && !isMember;
                const lastMsg = getLastMessage(conv.id);
                const title = getConversationTitle(conv);
                const avatar = getConversationAvatar(conv);
                const active = conv.id === selectedConvId;
                const typers = getActiveTypers(conv);

                return (
                  <div
                    key={conv.id}
                    onTouchStart={() => startLongPress(() => setContextConv(conv))}
                    onTouchEnd={cancelLongPress}
                    onTouchMove={cancelLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      window.getSelection()?.removeAllRanges();
                      setContextConv(conv);
                    }}
                    className={`long-press-target flex select-none items-center gap-3 px-3.5 py-3 transition-colors ${
                      active ? 'bg-[#1E293B]' : 'hover:bg-[#1E293B]/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isUnjoinedPublic && !currentUser.is_admin) {
                          onToast({
                            tone: 'info',
                            title: 'Join group first',
                            message: `Click "Join" next to "${title}" to view messages.`,
                          });
                          return;
                        }
                        setSelectedConvId(conv.id);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      {conv.type === 'dm' ? (
                        <UserAvatar name={title} avatarUrl={avatar} size="md" />
                      ) : conv.type === 'public_group' ? (
                        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0284C7]/20 text-[#38BDF8]">
                          <Users className="h-5 w-5" />
                          <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#111827] ring-1 ring-[#1F2937]">
                            <Globe className="h-2.5 w-2.5 text-[#38BDF8]" />
                          </span>
                        </span>
                      ) : (
                        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#10B981]/15 text-[#10B981]">
                          <Users className="h-5 w-5" />
                          <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#111827] ring-1 ring-[#1F2937]">
                            <Lock className="h-2.5 w-2.5 text-[#10B981]" />
                          </span>
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-[#F9FAFB]">
                            {title}
                          </span>
                          {lastMsg && (
                            <span className="shrink-0 text-[11px] text-[#8696A0] tabular-nums">
                              {formatTimeShort(lastMsg.created_at)}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span
                            className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              conv.type === 'dm'
                                ? 'bg-[#1F2937] text-[#9CA3AF]'
                                : conv.type === 'public_group'
                                  ? 'bg-[#0284C7]/15 text-[#38BDF8]'
                                  : 'bg-[#10B981]/15 text-[#10B981]'
                            }`}
                          >
                            {conv.type === 'dm' ? (
                              <>
                                <User className="h-2.5 w-2.5" />
                                <span>DM</span>
                              </>
                            ) : conv.type === 'public_group' ? (
                              <>
                                <Globe className="h-2.5 w-2.5" />
                                <span>Public</span>
                              </>
                            ) : (
                              <>
                                <Lock className="h-2.5 w-2.5" />
                                <span>Private</span>
                              </>
                            )}
                          </span>
                          {typers.length > 0 ? (
                            <p className="truncate text-xs font-medium text-[#10B981]">
                              {conv.type === 'dm' ? 'typing...' : `${typers[0]} typing...`}
                            </p>
                          ) : (
                            <p className="truncate text-xs text-[#8696A0]">
                              {isUnjoinedPublic
                                ? conv.description || `${(conv.members || []).length} members`
                                : lastMsg
                                  ? lastMsg.deleted_for_everyone
                                    ? 'Message deleted'
                                    : lastMsg.message_type === 'file'
                                      ? `File: ${lastMsg.metadata?.file_title || lastMsg.content}`
                                      : lastMsg.message_type === 'project'
                                        ? `Project: ${lastMsg.metadata?.project_name || lastMsg.content}`
                                        : lastMsg.content
                                  : 'No messages yet'}
                            </p>
                          )}
                        </div>
                      </div>
                    </button>

                    {isUnjoinedPublic ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => void handleJoinPublicGroup(conv)}
                        className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                          isPending
                            ? 'bg-[#374151] text-[#9CA3AF]'
                            : 'bg-[#10B981] text-white hover:bg-[#059669]'
                        }`}
                      >
                        {isPending ? 'Pending' : 'Join'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setContextConv(conv)}
                        aria-label={`Chat options for ${title}`}
                        className="shrink-0 rounded-lg p-1 text-[#8696A0] hover:bg-[#374151]/50 hover:text-[#F9FAFB]"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Chat Window */}
        <section
          className={`flex min-w-0 flex-1 flex-col bg-[#0B141A] ${
            !selectedConvId ? 'hidden md:flex' : 'flex'
          }`}
        >
          {!activeConv ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-[#1F2937] bg-[#111827] text-[#10B981]">
                <Lock className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-semibold text-[#E9EDEF]">Server Ultra Messenger</h2>
              <p className="mt-1 max-w-sm text-xs text-[#8696A0]">
                Select a conversation on the left or start a new DM, private group, or public group.
              </p>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#1F2937] bg-[#202C33] px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedConvId(null)}
                    aria-label="Back to chats"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-[#E9EDEF] hover:bg-[#374151]/50 md:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  {activeConv.type === 'dm' ? (
                    <UserAvatar
                      name={getConversationTitle(activeConv)}
                      avatarUrl={getConversationAvatar(activeConv)}
                      size="md"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1F2937] text-[#10B981]">
                      <Users className="h-5 w-5" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-[#E9EDEF]">
                      {getConversationTitle(activeConv)}
                    </h2>
                    {activeTypers.length > 0 ? (
                      <p className="truncate text-xs font-medium text-[#10B981]">
                        {activeConv.type === 'dm'
                          ? 'typing...'
                          : `${activeTypers.join(', ')} typing...`}
                      </p>
                    ) : (
                      <p className="truncate text-xs text-[#8696A0]">
                        {activeConv.type === 'dm'
                          ? getOtherDmUser(activeConv)?.is_online
                            ? 'Online'
                            : 'Offline'
                          : `${(activeConv.members || []).length} members · ${
                              activeConv.type === 'public_group' ? 'Public' : 'Private'
                            } group`}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {activeConv.type !== 'dm' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setGroupInfoOpen(true)}
                        title="Group Info"
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[#AEBAC1] hover:bg-[#374151]/60 hover:text-white"
                      >
                        <Info className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExitGroup(activeConv)}
                        title="Exit Group"
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#7F1D1D] bg-[#450A0A]/80 px-2.5 text-xs font-medium text-[#FCA5A5] hover:bg-[#7F1D1D]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Exit</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Message Feed */}
              <div className="flex-1 space-y-2.5 overflow-y-auto bg-[#0B141A] px-4 py-4 sm:px-6">
                <div className="mx-auto mb-3 flex w-fit items-center gap-1.5 rounded-lg bg-[#182229] px-3 py-1.5 text-[11px] text-[#8696A0]">
                  <Lock className="h-3 w-3 text-[#10B981]" />
                  <span>Messages and shared workspace files are encrypted</span>
                </div>

                {activeMessages.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#8696A0]">
                    No messages yet. Say hello below!
                  </p>
                ) : (
                  activeMessages.map((msg) => {
                    const isMine = msg.sender_id === currentUser.id;
                    const bubbleBg = isMine ? 'bg-[#005C4B]' : 'bg-[#1F2C34]';
                    const meta = msg.metadata || {};
                    const isOwnerOfReq = meta.owner_id === currentUser.id || currentUser.is_admin;

                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          onTouchStart={() => startLongPress(() => setContextMsg(msg))}
                          onTouchEnd={cancelLongPress}
                          onTouchMove={cancelLongPress}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            window.getSelection()?.removeAllRanges();
                            setContextMsg(msg);
                          }}
                          className={`long-press-target group relative max-w-[85%] select-none rounded-xl px-3 py-2 text-sm text-[#E9EDEF] shadow-sm sm:max-w-[70%] ${bubbleBg}`}
                        >
                          {!isMine && activeConv.type !== 'dm' && (
                            <p className="mb-0.5 text-[11px] font-semibold text-[#10B981]">
                              {msg.sender_name}
                            </p>
                          )}

                          {msg.deleted_for_everyone ? (
                            <p className="italic text-[#AEBAC1]">This message was deleted</p>
                          ) : msg.message_type === 'file' ? (
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewFile({
                                  title: meta.file_title || msg.content || 'Shared file',
                                  file_url: meta.file_url || '',
                                  file_name: meta.file_name || 'file',
                                  file_size: meta.file_size,
                                  mime_type: meta.mime_type,
                                  created_by: msg.sender_name,
                                  created_at: msg.created_at,
                                })
                              }
                              className="flex w-full items-center gap-3 rounded-lg bg-black/25 p-2.5 text-left hover:bg-black/35"
                            >
                              <FileText className="h-7 w-7 shrink-0 text-[#10B981]" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-white">
                                  {meta.file_title || displayFileName(meta.file_name || 'File')}
                                </p>
                                <p className="text-[11px] text-[#AEBAC1]">
                                  {formatFileSize(meta.file_size)} · Tap to preview
                                </p>
                              </div>
                            </button>
                          ) : msg.message_type === 'project' ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (meta.project_id) onOpenProject(meta.project_id);
                              }}
                              className="flex w-full items-center gap-3 rounded-lg bg-black/25 p-2.5 text-left hover:bg-black/35"
                            >
                              <Briefcase className="h-7 w-7 shrink-0 text-[#38BDF8]" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-white">
                                  {meta.project_name || 'Shared Project'}
                                </p>
                                <p className="text-[11px] text-[#AEBAC1]">
                                  Tap to open & join project
                                </p>
                              </div>
                            </button>
                          ) : msg.message_type === 'permission_request' ? (
                            <div className="space-y-2.5 rounded-lg bg-black/25 p-3">
                              <div className="flex items-start gap-2.5">
                                <FolderLock className="mt-0.5 h-5 w-5 shrink-0 text-[#F59E0B]" />
                                <div>
                                  <p className="text-xs font-semibold text-white">
                                    Edit Access Request
                                  </p>
                                  <p className="mt-0.5 text-xs text-[#E9EDEF]">
                                    {msg.content}
                                  </p>
                                </div>
                              </div>
                              {meta.status === 'pending' && isOwnerOfReq && meta.request_id ? (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={respondingReqId === meta.request_id}
                                    onClick={() =>
                                      void handleRespondPermission(meta.request_id!, 'approved')
                                    }
                                    className="flex-1 rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#059669] disabled:opacity-50"
                                  >
                                    Yes (Approve)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={respondingReqId === meta.request_id}
                                    onClick={() =>
                                      void handleRespondPermission(meta.request_id!, 'declined')
                                    }
                                    className="flex-1 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3 py-1.5 text-xs font-semibold text-[#FCA5A5] hover:bg-[#7F1D1D] disabled:opacity-50"
                                  >
                                    No (Decline)
                                  </button>
                                </div>
                              ) : (
                                <p
                                  className={`text-xs font-semibold ${
                                    meta.status === 'approved'
                                      ? 'text-[#10B981]'
                                      : meta.status === 'declined'
                                        ? 'text-[#EF4444]'
                                        : 'text-[#F59E0B]'
                                  }`}
                                >
                                  Status:{' '}
                                  {meta.status === 'approved'
                                    ? 'Approved'
                                    : meta.status === 'declined'
                                      ? 'Declined'
                                      : 'Awaiting owner approval'}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                          )}

                          {meta.caption && (msg.message_type === 'file' || msg.message_type === 'project') && (
                            <p className="mt-1.5 whitespace-pre-wrap text-xs text-[#E9EDEF]">
                              {meta.caption}
                            </p>
                          )}

                          <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#AEBAC1] tabular-nums">
                            <span>{formatTimeShort(msg.created_at)}</span>
                            {isMine &&
                              (msg.client_status === 'sending' ? (
                                <Check className="h-3.5 w-3.5 text-[#AEBAC1]" aria-label="Sending" />
                              ) : (msg.read_by || []).some((id) => id !== msg.sender_id) ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 text-[#53BDEB]"
                                  aria-label="Seen"
                                />
                              ) : (
                                <CheckCheck
                                  className="h-3.5 w-3.5 text-[#AEBAC1]"
                                  aria-label="Delivered"
                                />
                              ))}
                            {!msg.client_status && (
                              <button
                                type="button"
                                onClick={() => setContextMsg(msg)}
                                aria-label="Message actions"
                                className="ml-1 opacity-0 transition-opacity group-hover:opacity-100"
                              >
                                <MoreVertical className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              {/* Message Composer */}
              <div className="relative shrink-0 border-t border-[#1F2937] bg-[#202C33] px-3 py-2.5">
                {attachMenuOpen && (
                  <div className="absolute bottom-16 left-3 w-56 rounded-xl border border-[#374151] bg-[#1E293B] p-1.5 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => attachInputRef.current?.click()}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#F9FAFB] hover:bg-[#334155]"
                    >
                      <Paperclip className="h-4 w-4 text-[#10B981]" />
                      <span>Upload New File (max 10 MB)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        setWorkspacePickerOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#F9FAFB] hover:bg-[#334155]"
                    >
                      <FileText className="h-4 w-4 text-[#38BDF8]" />
                      <span>Share Workspace File</span>
                    </button>
                  </div>
                )}

                <input
                  ref={attachInputRef}
                  type="file"
                  onChange={handleAttachFile}
                  className="hidden"
                />

                <form onSubmit={handleSendText} className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingFile}
                    onClick={() => setAttachMenuOpen((p) => !p)}
                    aria-label="Attach file"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#AEBAC1] hover:bg-[#374151]/60 hover:text-white disabled:opacity-50"
                  >
                    {uploadingFile ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#10B981]" />
                    ) : (
                      <Paperclip className="h-5 w-5" />
                    )}
                  </button>
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => handleComposerChange(e.target.value)}
                    placeholder="Type a message"
                    className="flex-1 rounded-full border border-[#374151] bg-[#2A3942] px-4 py-2 text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:border-[#10B981] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    aria-label="Send message"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#10B981] text-white transition-colors hover:bg-[#059669] disabled:opacity-40"
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </button>
                </form>
              </div>
            </>
          )}
        </section>
      </div>

      {/* New Chat / Group Modal */}
      {newModalOpen && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4">
          <div className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#334155] bg-[#111827] px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[#F9FAFB]">New Chat / Group</h3>
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="rounded-lg p-1 text-[#9CA3AF] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 border-b border-[#334155] bg-[#111827] p-2">
              {(
                [
                  { id: 'dm', label: 'Direct Chat' },
                  { id: 'private_group', label: 'Private Group' },
                  { id: 'public_group', label: 'Public Group' },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setNewKind(k.id)}
                  className={`rounded-lg py-1.5 text-xs font-medium ${
                    newKind === k.id ? 'bg-[#10B981] text-white' : 'text-[#9CA3AF] hover:bg-[#1F2937]'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>

            {newKind === 'dm' ? (
              <div className="flex-1 space-y-1 overflow-y-auto bg-[#0B0F19] p-4">
                {users
                  .filter((u) => u.id !== currentUser.id)
                  .map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      disabled={creatingChat}
                      onClick={() => void handleStartDm(u)}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[#111827]"
                    >
                      <UserAvatar name={u.username} avatarUrl={u.avatar_url} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#F9FAFB]">{u.username}</p>
                        <p className="text-xs text-[#9CA3AF]">{u.is_online ? 'Online' : 'Offline'}</p>
                      </div>
                    </button>
                  ))}
              </div>
            ) : (
              <form onSubmit={handleCreateGroup} className="flex flex-1 flex-col gap-3 overflow-y-auto bg-[#0B0F19] p-4">
                <input
                  type="text"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Group name"
                  className="w-full rounded-lg border border-[#374151] bg-[#111827] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
                />
                <input
                  type="text"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Description (optional)"
                  className="w-full rounded-lg border border-[#374151] bg-[#111827] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
                />
                {newKind === 'public_group' && (
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-2.5 text-xs text-[#F9FAFB]">
                    <span>Require Admin Approval to Join</span>
                    <input
                      type="checkbox"
                      checked={requireApproval}
                      onChange={(e) => setRequireApproval(e.target.checked)}
                      className="h-4 w-4 accent-[#10B981]"
                    />
                  </label>
                )}
                <div>
                  <p className="mb-1.5 text-xs font-medium text-[#9CA3AF]">Add Members</p>
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {users
                      .filter((u) => u.id !== currentUser.id)
                      .map((u) => {
                        const checked = pickedMembers.includes(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setPickedMembers((prev) =>
                                prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                              )
                            }
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs ${
                              checked ? 'bg-[#10B981]/15 ring-1 ring-[#10B981]' : 'hover:bg-[#111827]'
                            }`}
                          >
                            <UserAvatar name={u.username} avatarUrl={u.avatar_url} size="sm" />
                            <span className="flex-1 truncate text-[#F9FAFB]">{u.username}</span>
                            {checked && <Check className="h-4 w-4 text-[#10B981]" />}
                          </button>
                        );
                      })}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={creatingChat || !groupName.trim()}
                  className="mt-2 rounded-lg bg-[#10B981] py-2.5 text-sm font-semibold text-white hover:bg-[#059669] disabled:opacity-50"
                >
                  {creatingChat ? 'Creating...' : 'Create Group'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Share Existing Workspace File Picker */}
      {workspacePickerOpen && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4">
          <div className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B]">
            <div className="flex items-center justify-between border-b border-[#334155] bg-[#111827] px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[#F9FAFB]">Share Workspace File</h3>
              <button
                type="button"
                onClick={() => setWorkspacePickerOpen(false)}
                className="text-[#9CA3AF] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto bg-[#0B0F19] p-3">
              {workspaceShareableItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#9CA3AF]">No workspace files yet.</p>
              ) : (
                workspaceShareableItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleShareWorkspaceFile(item)}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[#111827]"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-[#10B981]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#F9FAFB]">{item.title}</p>
                      <p className="text-xs text-[#9CA3AF]">{item.created_by}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Group Info Slide-over Drawer */}
      {groupInfoOpen && activeConv && activeConv.type !== 'dm' && (
        <div className="fixed inset-0 z-[65] flex justify-end bg-black/60">
          <div className="flex h-full w-full max-w-sm flex-col border-l border-[#374151] bg-[#111827]">
            <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-[#F9FAFB]">{activeConv.name}</h3>
                <p className="text-xs text-[#9CA3AF]">
                  {activeConv.type === 'public_group' ? 'Public Group' : 'Private Group'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGroupInfoOpen(false)}
                className="rounded-lg p-1 text-[#9CA3AF] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto p-4">
              {isGroupAdmin && (activeConv.pending_members || []).length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold text-[#F59E0B]">Pending Join Requests</p>
                  <div className="space-y-2">
                    {(activeConv.pending_members || []).map((pid) => {
                      const u = userMap.get(pid);
                      return (
                        <div
                          key={pid}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#78350F] bg-[#451A03]/40 p-2.5"
                        >
                          <span className="truncate text-xs font-medium text-[#F9FAFB]">
                            {u?.username || 'User'}
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleApprovePendingMember(activeConv, pid, true)}
                              className="rounded bg-[#10B981] px-2 py-1 text-[11px] font-semibold text-white"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleApprovePendingMember(activeConv, pid, false)}
                              className="rounded bg-[#7F1D1D] px-2 py-1 text-[11px] font-semibold text-white"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <p className="mb-2 text-xs font-semibold text-[#9CA3AF]">
                  Members ({(activeConv.members || []).length})
                </p>
                <div className="space-y-1.5">
                  {(activeConv.members || []).map((mid) => {
                    const u = userMap.get(mid);
                    const isAdmin = (activeConv.admins || []).includes(mid);
                    return (
                      <div
                        key={mid}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#1F2937] bg-[#0B0F19] px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar name={u?.username || 'User'} avatarUrl={u?.avatar_url} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#F9FAFB]">
                              {u?.username || 'Member'}
                            </p>
                            {isAdmin && <p className="text-[10px] text-[#10B981]">Group Admin</p>}
                          </div>
                        </div>
                        {isGroupAdmin && mid !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() =>
                              void api
                                .updateConversation(activeConv.id, {
                                  members: (activeConv.members || []).filter((id) => id !== mid),
                                })
                                .then(() => onRefreshAll())
                            }
                            className="text-[#9CA3AF] hover:text-[#EF4444]"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="border-t border-[#1F2937] p-4">
              <button
                type="button"
                onClick={() => void handleExitGroup(activeConv)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#7F1D1D] bg-[#450A0A] py-2.5 text-xs font-semibold text-[#FCA5A5] hover:bg-[#7F1D1D]"
              >
                <LogOut className="h-4 w-4" />
                <span>Exit Group</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Long-Press Context Menu: Chat Row */}
      {contextConv && (
        <div
          className="fixed inset-0 z-[66] flex items-end justify-center bg-black/70 p-4 sm:items-center"
          onClick={() => setContextConv(null)}
        >
          <div
            className="w-full max-w-xs overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-[#334155] bg-[#111827] px-4 py-3">
              <p className="truncate text-sm font-semibold text-[#F9FAFB]">
                {getConversationTitle(contextConv)}
              </p>
            </div>
            <div className="p-1.5">
              {contextConv.type !== 'dm' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedConvId(contextConv.id);
                      setGroupInfoOpen(true);
                      setContextConv(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#F9FAFB] hover:bg-[#334155]"
                  >
                    <Info className="h-4 w-4 text-[#38BDF8]" />
                    <span>Group Info</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExitGroup(contextConv)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#FCD34D] hover:bg-[#451A03]"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Exit Group</span>
                  </button>
                </>
              )}
              {contextConv.type === 'dm' && currentUser.is_admin && getOtherDmUser(contextConv) && (
                <button
                  type="button"
                  onClick={async () => {
                    const other = getOtherDmUser(contextConv);
                    setContextConv(null);
                    if (!other) return;
                    await api.updateMember(other.id, { is_blocked: !other.is_blocked });
                    await onRefreshAll();
                    onToast({
                      tone: 'info',
                      title: other.is_blocked ? `Unblocked ${other.username}` : `Blocked ${other.username}`,
                    });
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#FCD34D] hover:bg-[#451A03]"
                >
                  {getOtherDmUser(contextConv)?.is_blocked ? (
                    <UserCheck className="h-4 w-4" />
                  ) : (
                    <Ban className="h-4 w-4" />
                  )}
                  <span>
                    {getOtherDmUser(contextConv)?.is_blocked ? 'Unblock User' : 'Block User'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleDeleteChat(contextConv)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#FCA5A5] hover:bg-[#450A0A]"
              >
                <Trash2 className="h-4 w-4 text-[#EF4444]" />
                <span>Delete Chat</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Long-Press Context Menu: Message Bubble */}
      {contextMsg && (
        <div
          className="fixed inset-0 z-[66] flex items-end justify-center bg-black/70 p-4 sm:items-center"
          onClick={() => setContextMsg(null)}
        >
          <div
            className="w-full max-w-xs overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] p-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {!contextMsg.deleted_for_everyone && (
              <>
                <button
                  type="button"
                  onClick={() => void handleMessageAction(contextMsg, 'copy')}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#F9FAFB] hover:bg-[#334155]"
                >
                  <Copy className="h-4 w-4 text-[#9CA3AF]" />
                  <span>Copy Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleMessageAction(contextMsg, 'forward')}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#F9FAFB] hover:bg-[#334155]"
                >
                  <Forward className="h-4 w-4 text-[#10B981]" />
                  <span>Forward / Share</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleMessageAction(contextMsg, 'delete_for_me')}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#FCD34D] hover:bg-[#451A03]"
            >
              <Trash2 className="h-4 w-4" />
              <span>Delete for Me</span>
            </button>
            {(contextMsg.sender_id === currentUser.id || currentUser.is_admin) &&
              !contextMsg.deleted_for_everyone && (
                <button
                  type="button"
                  onClick={() => void handleMessageAction(contextMsg, 'delete_for_everyone')}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#FCA5A5] hover:bg-[#450A0A]"
                >
                  <Trash2 className="h-4 w-4 text-[#EF4444]" />
                  <span>Delete for Everyone</span>
                </button>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
