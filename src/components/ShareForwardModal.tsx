import { useMemo, useState } from 'react';
import { Check, Loader2, Search, Send, Users, X } from 'lucide-react';
import { api } from '../lib/api';
import type {
  AppFolder,
  AppItem,
  AppUser,
  ChatConversation,
  ChatMessage,
} from '../types';
import { UserAvatar } from './UserAvatar';

export type SharePayload =
  | { kind: 'file'; item: AppItem }
  | { kind: 'project'; folder: AppFolder }
  | { kind: 'message'; message: ChatMessage };

interface ShareForwardModalProps {
  payload: SharePayload | null;
  currentUser: AppUser;
  users: AppUser[];
  conversations: ChatConversation[];
  onClose: () => void;
  onSent: (count: number, targetConversationIds: string[]) => void;
  onError: (msg: string) => void;
}

export function ShareForwardModal({
  payload,
  currentUser,
  users,
  conversations,
  onClose,
  onSent,
  onError,
}: ShareForwardModalProps) {
  const [search, setSearch] = useState('');
  const [caption, setCaption] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const otherUsers = useMemo(
    () =>
      users.filter(
        (u) =>
          u.id !== currentUser.id &&
          u.username.toLowerCase().includes(search.trim().toLowerCase())
      ),
    [users, currentUser.id, search]
  );

  const groups = useMemo(
    () =>
      conversations.filter(
        (c) =>
          (c.type === 'private_group' || c.type === 'public_group') &&
          c.name.toLowerCase().includes(search.trim().toLowerCase())
      ),
    [conversations, search]
  );

  if (!payload) return null;

  const toggleUser = (id: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleGroup = (id: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const totalSelected = selectedUserIds.length + selectedGroupIds.length;

  const handleSend = async () => {
    if (totalSelected === 0) return;
    setSending(true);
    try {
      const targetConvIds: string[] = [...selectedGroupIds];
      for (const uid of selectedUserIds) {
        const dmRes = await api.createConversation({
          type: 'dm',
          target_user_id: uid,
        });
        targetConvIds.push(dmRes.conversation.id);
      }

      const uniqueConvIds = [...new Set(targetConvIds)];
      const note = caption.trim();

      for (const convId of uniqueConvIds) {
        if (payload.kind === 'file') {
          const item = payload.item;
          await api.sendMessage({
            conversation_id: convId,
            message_type: 'file',
            content: note || `Shared file: ${item.title}`,
            metadata: {
              file_id: item.id,
              file_url: item.file_url,
              file_name: item.file_name,
              file_title: item.title,
              file_size: item.file_size || 0,
              mime_type: item.mime_type || '',
              caption: note,
            },
          });
        } else if (payload.kind === 'project') {
          const folder = payload.folder;
          await api.sendMessage({
            conversation_id: convId,
            message_type: 'project',
            content: note || `Shared project: ${folder.name}`,
            metadata: {
              project_id: folder.id,
              project_name: folder.name,
              project_description: folder.description || '',
              project_owner_name: folder.owner_name,
              caption: note,
            },
          });
        } else {
          const m = payload.message;
          await api.sendMessage({
            conversation_id: convId,
            message_type: m.message_type === 'permission_request' ? 'text' : m.message_type,
            content: note ? `${note}\n${m.content}` : m.content,
            metadata: m.metadata || {},
          });
        }
      }

      onSent(uniqueConvIds.length, uniqueConvIds);
      setCaption('');
      setSelectedUserIds([]);
      setSelectedGroupIds([]);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to forward item.');
    } finally {
      setSending(false);
    }
  };

  const label =
    payload.kind === 'file'
      ? `Share File: ${payload.item.title}`
      : payload.kind === 'project'
        ? `Share Project: ${payload.folder.name}`
        : 'Forward Message';

  return (
    <div
      className="fixed inset-0 z-[66] flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[#334155] bg-[#111827] px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#F9FAFB]">{label}</h2>
            <p className="text-xs text-[#9CA3AF]">
              Select one or more users or groups to share with.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#9CA3AF] hover:text-[#F9FAFB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#334155] bg-[#0B0F19] px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search members or groups..."
              className="w-full rounded-lg border border-[#374151] bg-[#111827] py-2 pl-9 pr-3 text-sm text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#10B981] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto bg-[#0B0F19] p-4">
          {groups.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium text-[#9CA3AF]">Groups & Public Groups</p>
              <div className="space-y-1">
                {groups.map((g) => {
                  const selected = selectedGroupIds.includes(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => toggleGroup(g.id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                        selected ? 'bg-[#10B981]/15 ring-1 ring-[#10B981]' : 'hover:bg-[#111827]'
                      }`}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1F2937] text-[#10B981]">
                        <Users className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#F9FAFB]">{g.name}</p>
                        <p className="text-xs text-[#9CA3AF]">
                          {g.type === 'public_group' ? 'Public Group' : 'Private Group'} · {g.members.length} members
                        </p>
                      </div>
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[#10B981] bg-[#10B981] text-white'
                            : 'border-[#4B5563]'
                        }`}
                      >
                        {selected && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-medium text-[#9CA3AF]">Members</p>
            {otherUsers.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#9CA3AF]">No matching members.</p>
            ) : (
              <div className="space-y-1">
                {otherUsers.map((u) => {
                  const selected = selectedUserIds.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => toggleUser(u.id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                        selected ? 'bg-[#10B981]/15 ring-1 ring-[#10B981]' : 'hover:bg-[#111827]'
                      }`}
                    >
                      <UserAvatar name={u.username} avatarUrl={u.avatar_url} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#F9FAFB]">{u.username}</p>
                        <p className="text-xs text-[#9CA3AF]">
                          {u.is_online ? 'Online' : 'Offline'}
                        </p>
                      </div>
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[#10B981] bg-[#10B981] text-white'
                            : 'border-[#4B5563]'
                        }`}
                      >
                        {selected && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3 border-t border-[#334155] bg-[#111827] p-4">
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Add a caption, comment, or note (optional)"
            className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#10B981] focus:outline-none"
          />
          <button
            type="button"
            disabled={totalSelected === 0 || sending}
            onClick={handleSend}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#059669] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>
              {totalSelected > 0 ? `Send to ${totalSelected} Selected` : 'Select Recipients'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
