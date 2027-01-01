import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Ban,
  Briefcase,
  CheckCircle2,
  Folder,
  FolderPlus,
  Loader2,
  MessageSquare,
  Plus,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatFileSize } from '../lib/format';
import {
  AVATAR_PRESETS,
  type AppFolder,
  type AppItem,
  type AppUser,
  type ChatConversation,
  type ChatMessage,
  type SystemSettings,
} from '../types';
import { UserAvatar } from './UserAvatar';

type AdminTab = 'members' | 'access' | 'files' | 'chats' | 'projects';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  currentUser: AppUser;
  users: AppUser[];
  folders: AppFolder[];
  items: AppItem[];
  conversations: ChatConversation[];
  messages: ChatMessage[];
  onRefreshAll: () => Promise<void>;
}

export function AdminPanelModal({
  open,
  onClose,
  currentUser,
  users,
  folders,
  items,
  conversations,
  messages,
  onRefreshAll,
}: AdminPanelModalProps) {
  const [tab, setTab] = useState<AdminTab>('members');
  const [settings, setSettings] = useState<SystemSettings>({
    id: 1,
    allow_login: true,
    allow_register: true,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Members form
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newIsAdmin, setNewIsAdmin] = useState(false);

  // Folders form
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderParent, setNewFolderParent] = useState('');
  const [movingItemId, setMovingItemId] = useState<string | null>(null);
  const [moveTargetId, setMoveTargetId] = useState('');

  // Public group form
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupApproval, setNewGroupApproval] = useState(false);

  // Project form
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDesc, setNewProjectDesc] = useState('');

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    api
      .getSettings()
      .then((data) => setSettings(data))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load settings.'));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const userMap = new Map(users.map((u) => [u.id, u]));
  const projectFolders = folders.filter((f) => f.folder_type === 'project');

  const flash = (msg: string) => {
    setError(null);
    setNotice(msg);
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newPassword) return;
    setBusy('add-member');
    try {
      const hex = AVATAR_PRESETS[users.length % AVATAR_PRESETS.length].hex;
      await api.addMember({
        username: newName.trim(),
        password: newPassword,
        avatar_url: `color:${hex}`,
        is_admin: newIsAdmin,
      });
      setNewName('');
      setNewPassword('');
      setNewIsAdmin(false);
      await onRefreshAll();
      flash('Member created along with their personal root folder.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add member.');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleSetting = async (field: 'allow_login' | 'allow_register') => {
    setBusy(field);
    try {
      const updated = await api.updateSettings({ [field]: !settings[field] });
      setSettings(updated);
      flash(
        field === 'allow_login'
          ? `Member login is now ${updated.allow_login ? 'enabled' : 'paused'}.`
          : `Registration is now ${updated.allow_register ? 'open' : 'closed'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update access toggle.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setBusy('add-folder');
    try {
      await api.createFolder({
        name: newFolderName.trim(),
        parent_id: newFolderParent || null,
        folder_type: newFolderParent ? 'subfolder' : 'user_root',
      });
      setNewFolderName('');
      setNewFolderParent('');
      await onRefreshAll();
      flash('Folder created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create folder.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreatePublicGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setBusy('add-group');
    try {
      await api.createConversation({
        type: 'public_group',
        name: newGroupName.trim(),
        description: newGroupDesc.trim(),
        require_approval: newGroupApproval,
      });
      setNewGroupName('');
      setNewGroupDesc('');
      setNewGroupApproval(false);
      await onRefreshAll();
      flash('Public group created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create public group.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    setBusy('add-project');
    try {
      await api.createFolder({
        name: newProjectName.trim(),
        description: newProjectDesc.trim(),
        folder_type: 'project',
      });
      setNewProjectName('');
      setNewProjectDesc('');
      await onRefreshAll();
      flash('Project created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex h-screen w-screen flex-col overflow-hidden bg-[#0B0F19]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="super-admin-title"
    >
      {/* Full-Screen Header */}
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[#1F2937] bg-[#111827] px-4 py-3.5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#10B981]/15 text-[#10B981]">
            <Shield className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 id="super-admin-title" className="truncate text-base font-bold text-[#F9FAFB] sm:text-lg">
              Super Admin Panel
            </h2>
            <p className="truncate text-xs text-[#9CA3AF]">
              Full-screen control over members, global access, folders, files, chats, and projects.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Admin Panel"
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-[#374151] bg-[#1F2937] px-3.5 text-xs font-medium text-[#F9FAFB] transition-colors hover:bg-[#374151]"
        >
          <X className="h-4 w-4" />
          <span className="hidden sm:inline">Close</span>
        </button>
      </header>

      {/* Section Tabs */}
      <div className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-[#1F2937] bg-[#0B0F19] px-4 py-2 sm:px-8">
        {(
          [
            { id: 'members', label: 'Members', icon: Users },
            { id: 'access', label: 'Global Access', icon: ShieldCheck },
            { id: 'files', label: 'Folders & Files', icon: Folder },
            { id: 'chats', label: 'Chats & Groups', icon: MessageSquare },
            { id: 'projects', label: 'Projects', icon: Briefcase },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                setTab(t.id);
              }}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'bg-[#10B981] text-white'
                  : 'text-[#9CA3AF] hover:bg-[#1F2937] hover:text-[#F9FAFB]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Full-Screen Scrollable Body */}
      <div className="flex-1 overflow-y-auto bg-[#0B0F19]">
        <div className="mx-auto w-full max-w-7xl space-y-8 px-4 py-6 sm:px-8 sm:py-8">
          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-4 py-3 text-sm text-[#FCA5A5]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#065F46] bg-[#064E3B]/40 px-4 py-3 text-sm text-[#6EE7B7]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
              <span>{notice}</span>
            </div>
          )}

          {/* TAB 1: MEMBERS */}
          {tab === 'members' && (
            <div className="space-y-5">
              <form
                onSubmit={handleAddMember}
                className="rounded-xl border border-[#1F2937] bg-[#111827] p-5"
              >
                <h3 className="text-sm font-semibold text-[#F9FAFB]">Add Member</h3>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto_auto] md:items-end">
                  <input
                    type="text"
                    placeholder="Name"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="Password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
                  />
                  <label className="flex items-center gap-2 rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-xs text-[#F9FAFB]">
                    <input
                      type="checkbox"
                      checked={newIsAdmin}
                      onChange={(e) => setNewIsAdmin(e.target.checked)}
                      className="h-4 w-4 accent-[#10B981]"
                    />
                    <span>Admin</span>
                  </label>
                  <button
                    type="submit"
                    disabled={busy === 'add-member'}
                    className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#10B981] px-4 text-xs font-semibold text-white hover:bg-[#059669]"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>Add Member</span>
                  </button>
                </div>
              </form>

              <div className="overflow-hidden rounded-xl border border-[#1F2937] bg-[#111827]">
                <div className="border-b border-[#1F2937] px-5 py-3 text-sm font-semibold text-[#F9FAFB]">
                  Directory ({users.length})
                </div>
                <div className="divide-y divide-[#1F2937]">
                  {users.map((u) => (
                    <div
                      key={u.id}
                      className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <UserAvatar name={u.username} avatarUrl={u.avatar_url} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 text-sm">
                            <span className="truncate font-semibold text-[#F9FAFB]">{u.username}</span>
                            {u.id === currentUser.id && <span className="text-xs text-[#9CA3AF]">(You)</span>}
                            <span className={u.is_online ? 'text-xs font-medium text-[#10B981]' : 'text-xs text-[#9CA3AF]'}>
                              {u.is_online ? 'Active' : 'Inactive'}
                            </span>
                            {u.is_admin && <span className="text-xs font-medium text-[#38BDF8]">· Admin</span>}
                            {u.is_blocked && <span className="text-xs font-medium text-[#EF4444]">· Blocked</span>}
                          </div>
                          <p className="text-xs text-[#9CA3AF] tabular-nums">
                            Joined {formatDateTime(u.created_at)}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.updateMember(u.id, { is_admin: !u.is_admin });
                            await onRefreshAll();
                            flash(`Updated admin role for ${u.username}.`);
                          }}
                          className="rounded-lg border border-[#374151] bg-[#1F2937] px-2.5 py-1.5 text-xs font-medium text-[#F9FAFB] hover:bg-[#374151]"
                        >
                          {u.is_admin ? 'Revoke Admin' : 'Make Admin'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.updateMember(u.id, { is_blocked: !u.is_blocked });
                            await onRefreshAll();
                            flash(u.is_blocked ? `Unblocked ${u.username}.` : `Blocked ${u.username}.`);
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                            u.is_blocked
                              ? 'border-[#065F46] bg-[#064E3B]/40 text-[#6EE7B7]'
                              : 'border-[#374151] bg-[#1F2937] text-[#F9FAFB]'
                          }`}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>{u.is_blocked ? 'Unblock' : 'Block'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.removeMember(u.id);
                            await onRefreshAll();
                            flash(`Removed ${u.username}.`);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-2.5 py-1.5 text-xs font-medium text-[#FCA5A5] hover:bg-[#7F1D1D]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: GLOBAL ACCESS */}
          {tab === 'access' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-[#1F2937] bg-[#111827] p-5">
                <div>
                  <h3 className="text-sm font-semibold text-[#F9FAFB]">Allow Login</h3>
                  <p className="mt-1 text-xs text-[#9CA3AF]">
                    {settings.allow_login ? 'All unblocked members may sign in.' : 'Paused — Admins only.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.allow_login}
                  disabled={busy === 'allow_login'}
                  onClick={() => void handleToggleSetting('allow_login')}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    settings.allow_login ? 'bg-[#10B981]' : 'bg-[#374151]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                      settings.allow_login ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-[#1F2937] bg-[#111827] p-5">
                <div>
                  <h3 className="text-sm font-semibold text-[#F9FAFB]">Allow Register</h3>
                  <p className="mt-1 text-xs text-[#9CA3AF]">
                    {settings.allow_register ? 'New accounts can register openly.' : 'Public registration is closed.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.allow_register}
                  disabled={busy === 'allow_register'}
                  onClick={() => void handleToggleSetting('allow_register')}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    settings.allow_register ? 'bg-[#10B981]' : 'bg-[#374151]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                      settings.allow_register ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: FOLDERS & FILES */}
          {tab === 'files' && (
            <div className="space-y-5">
              <form
                onSubmit={handleCreateFolder}
                className="flex flex-col gap-3 rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:flex-row sm:items-end"
              >
                <div className="flex-1">
                  <label className="mb-1 block text-xs text-[#9CA3AF]">New Folder Name</label>
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Folder name"
                    className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB]"
                  />
                </div>
                <div className="flex-1">
                  <label className="mb-1 block text-xs text-[#9CA3AF]">Parent Folder (optional)</label>
                  <select
                    value={newFolderParent}
                    onChange={(e) => setNewFolderParent(e.target.value)}
                    className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB]"
                  >
                    <option value="">Top-level Root</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.folder_type})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#10B981] px-4 text-xs font-semibold text-white hover:bg-[#059669]"
                >
                  <FolderPlus className="h-4 w-4" />
                  <span>Create</span>
                </button>
              </form>

              <div className="overflow-hidden rounded-xl border border-[#1F2937] bg-[#111827]">
                <div className="border-b border-[#1F2937] px-5 py-3 text-sm font-semibold text-[#F9FAFB]">
                  All Folders ({folders.length})
                </div>
                <div className="max-h-60 divide-y divide-[#1F2937] overflow-y-auto">
                  {folders.map((f) => (
                    <div key={f.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#F9FAFB]">{f.name}</p>
                        <p className="text-[#9CA3AF]">
                          {f.folder_type} · Owner: {f.owner_name}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteFolder(f.id);
                          await onRefreshAll();
                          flash(`Deleted folder "${f.name}".`);
                        }}
                        className="rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-2.5 py-1.5 text-[#FCA5A5] hover:bg-[#7F1D1D]"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#1F2937] bg-[#111827]">
                <div className="border-b border-[#1F2937] px-5 py-3 text-sm font-semibold text-[#F9FAFB]">
                  All Files ({items.length})
                </div>
                <div className="max-h-72 divide-y divide-[#1F2937] overflow-y-auto">
                  {items.map((item) => (
                    <div key={item.id} className="flex flex-col gap-2 px-5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#F9FAFB]">{item.title}</p>
                        <p className="text-[#9CA3AF] tabular-nums">
                          {item.created_by} · {formatFileSize(item.file_size)} · {formatDateTime(item.created_at)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {movingItemId === item.id ? (
                          <>
                            <select
                              value={moveTargetId}
                              onChange={(e) => setMoveTargetId(e.target.value)}
                              className="rounded border border-[#374151] bg-[#0B0F19] px-2 py-1 text-xs text-[#F9FAFB]"
                            >
                              <option value="">No folder</option>
                              {folders.map((f) => (
                                <option key={f.id} value={f.id}>{f.name}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.updateItem(item.id, { folder_id: moveTargetId || null });
                                setMovingItemId(null);
                                await onRefreshAll();
                                flash(`Moved "${item.title}".`);
                              }}
                              className="rounded bg-[#10B981] px-2 py-1 font-semibold text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setMovingItemId(null)}
                              className="text-[#9CA3AF]"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setMovingItemId(item.id);
                              setMoveTargetId(item.folder_id || '');
                            }}
                            className="rounded-lg border border-[#374151] bg-[#1F2937] px-2.5 py-1.5 text-[#F9FAFB]"
                          >
                            Move
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteItem(item.id);
                            await onRefreshAll();
                            flash(`Deleted "${item.title}".`);
                          }}
                          className="rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-2.5 py-1.5 text-[#FCA5A5] hover:bg-[#7F1D1D]"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: CHATS & GROUPS */}
          {tab === 'chats' && (
            <div className="space-y-5">
              <form
                onSubmit={handleCreatePublicGroup}
                className="flex flex-col gap-3 rounded-xl border border-[#1F2937] bg-[#111827] p-5 md:flex-row md:items-end"
              >
                <input
                  type="text"
                  placeholder="New public group name"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  className="flex-1 rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB]"
                />
                <input
                  type="text"
                  placeholder="Description"
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  className="flex-1 rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB]"
                />
                <label className="flex items-center gap-2 text-xs text-[#F9FAFB]">
                  <input
                    type="checkbox"
                    checked={newGroupApproval}
                    onChange={(e) => setNewGroupApproval(e.target.checked)}
                    className="h-4 w-4 accent-[#10B981]"
                  />
                  <span>Require Approval</span>
                </label>
                <button
                  type="submit"
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#10B981] px-4 text-xs font-semibold text-white hover:bg-[#059669]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create Public Group</span>
                </button>
              </form>

              <div className="overflow-hidden rounded-xl border border-[#1F2937] bg-[#111827]">
                <div className="border-b border-[#1F2937] px-5 py-3 text-sm font-semibold text-[#F9FAFB]">
                  All Conversations ({conversations.length})
                </div>
                <div className="max-h-72 divide-y divide-[#1F2937] overflow-y-auto">
                  {conversations.map((c) => (
                    <div key={c.id} className="space-y-2 px-5 py-3 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#F9FAFB]">{c.name}</p>
                          <p className="text-[#9CA3AF]">
                            {c.type} · {(c.members || []).length} members
                            {(c.pending_members || []).length > 0 && ` · ${c.pending_members.length} pending`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteConversation(c.id);
                            await onRefreshAll();
                            flash(`Deleted conversation "${c.name}".`);
                          }}
                          className="rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-2.5 py-1.5 text-[#FCA5A5]"
                        >
                          Delete
                        </button>
                      </div>
                      {(c.pending_members || []).map((pid) => (
                        <div key={pid} className="flex items-center justify-between rounded bg-[#451A03]/40 px-3 py-1.5">
                          <span>Pending: {userMap.get(pid)?.username || pid}</span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await api.updateConversation(c.id, {
                                  pending_members: c.pending_members.filter((x) => x !== pid),
                                  members: [...new Set([...c.members, pid])],
                                });
                                await onRefreshAll();
                                flash('Join request approved.');
                              }}
                              className="rounded bg-[#10B981] px-2 py-0.5 font-semibold text-white"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.updateConversation(c.id, {
                                  pending_members: c.pending_members.filter((x) => x !== pid),
                                });
                                await onRefreshAll();
                                flash('Join request rejected.');
                              }}
                              className="rounded bg-[#7F1D1D] px-2 py-0.5 font-semibold text-white"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#1F2937] bg-[#111827]">
                <div className="border-b border-[#1F2937] px-5 py-3 text-sm font-semibold text-[#F9FAFB]">
                  Recent Messages ({messages.length})
                </div>
                <div className="max-h-60 divide-y divide-[#1F2937] overflow-y-auto">
                  {messages.slice(-50).reverse().map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#F9FAFB]">
                          {m.sender_name} · <span className="font-normal text-[#9CA3AF]">{m.message_type}</span>
                        </p>
                        <p className="truncate text-[#9CA3AF]">{m.content || '(empty)'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteMessage(m.id);
                          await onRefreshAll();
                          flash('Message deleted.');
                        }}
                        className="rounded border border-[#7F1D1D] bg-[#450A0A] px-2 py-1 text-[#FCA5A5]"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: PROJECTS */}
          {tab === 'projects' && (
            <div className="space-y-5">
              <form
                onSubmit={handleCreateProject}
                className="flex flex-col gap-3 rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:flex-row sm:items-end"
              >
                <input
                  type="text"
                  placeholder="Project name"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  className="flex-1 rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB]"
                />
                <input
                  type="text"
                  placeholder="Description"
                  value={newProjectDesc}
                  onChange={(e) => setNewProjectDesc(e.target.value)}
                  className="flex-1 rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB]"
                />
                <button
                  type="submit"
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#10B981] px-4 text-xs font-semibold text-white hover:bg-[#059669]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create Project</span>
                </button>
              </form>

              <div className="space-y-3">
                {projectFolders.map((p) => (
                  <div key={p.id} className="rounded-xl border border-[#1F2937] bg-[#111827] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-[#F9FAFB]">{p.name}</p>
                        <p className="text-xs text-[#9CA3AF]">
                          Owner: {p.owner_name} · {(p.members || []).length} members
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteFolder(p.id);
                          await onRefreshAll();
                          flash(`Deleted project "${p.name}".`);
                        }}
                        className="rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3 py-1.5 text-xs text-[#FCA5A5]"
                      >
                        Delete Project
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(p.members || []).map((mid) => (
                        <span
                          key={mid}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#374151] bg-[#0B0F19] px-2.5 py-1 text-xs text-[#F9FAFB]"
                        >
                          {userMap.get(mid)?.username || mid}
                          {mid !== p.owner_id && (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.removeProjectMember(p.id, mid);
                                await onRefreshAll();
                                flash('Member removed from project.');
                              }}
                              className="text-[#9CA3AF] hover:text-[#EF4444]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
                {projectFolders.length === 0 && (
                  <p className="py-10 text-center text-sm text-[#9CA3AF]">No projects created yet.</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {busy && (
        <div className="flex shrink-0 items-center gap-2 border-t border-[#1F2937] bg-[#111827] px-4 py-2.5 text-xs text-[#9CA3AF] sm:px-8">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#10B981]" />
          <span>Saving changes...</span>
        </div>
      )}
    </div>
  );
}
