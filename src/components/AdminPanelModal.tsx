import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Loader2,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { AVATAR_PRESETS, type AppUser, type SystemSettings } from '../types';
import { UserAvatar } from './UserAvatar';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  users: AppUser[];
  currentUser: AppUser;
  onUsersChanged: () => Promise<void>;
}

export function AdminPanelModal({
  open,
  onClose,
  users,
  currentUser,
  onUsersChanged,
}: AdminPanelModalProps) {
  const [settings, setSettings] = useState<SystemSettings>({
    id: 1,
    allow_login: true,
    allow_register: true,
  });
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [savingSwitch, setSavingSwitch] = useState<'allow_login' | 'allow_register' | null>(null);

  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [addingMember, setAddingMember] = useState(false);

  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    setConfirmRemoveId(null);

    const load = async () => {
      setSettingsLoading(true);
      try {
        const data = await api.getSettings();
        setSettings(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load global access settings.');
      } finally {
        setSettingsLoading(false);
      }
    };
    void load();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleToggleSetting = async (field: 'allow_login' | 'allow_register') => {
    setError(null);
    setNotice(null);
    setSavingSwitch(field);
    const nextValue = !settings[field];
    try {
      const updated = await api.updateSettings({ [field]: nextValue });
      setSettings(updated);
      setNotice(
        field === 'allow_login'
          ? `Member login is now ${updated.allow_login ? 'enabled' : 'paused'}.`
          : `New account registration is now ${updated.allow_register ? 'open' : 'closed'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update setting.');
    } finally {
      setSavingSwitch(null);
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const username = newName.trim();
    if (!username || !newPassword) {
      setError('Please provide both Name and Password to add a member.');
      return;
    }

    setAddingMember(true);
    try {
      const randomPreset =
        AVATAR_PRESETS[users.length % AVATAR_PRESETS.length]?.hex || '#10B981';
      await api.addMember({
        username,
        password: newPassword,
        avatar_url: `color:${randomPreset}`,
      });
      setNewName('');
      setNewPassword('');
      setNotice(`Added "${username}" to the workspace directory.`);
      await onUsersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add member.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleToggleBlock = async (member: AppUser) => {
    setError(null);
    setNotice(null);
    setBusyUserId(member.id);
    const nextBlocked = !member.is_blocked;
    try {
      await api.updateMember(member.id, { is_blocked: nextBlocked });
      setNotice(
        nextBlocked
          ? `Blocked "${member.username}". Their session will end within 6 seconds.`
          : `Unblocked "${member.username}". They may sign in again.`
      );
      await onUsersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update member status.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRemoveMember = async (member: AppUser) => {
    setError(null);
    setNotice(null);
    setBusyUserId(member.id);
    try {
      await api.removeMember(member.id);
      setConfirmRemoveId(null);
      setNotice(`Removed "${member.username}" from the workspace.`);
      await onUsersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/75 p-4 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-panel-title"
    >
      <div className="my-auto flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] shadow-2xl">
        {/* Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#334155] bg-[#111827] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#10B981]/15 text-[#10B981]">
              <Shield className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="admin-panel-title" className="text-base font-semibold text-[#F9FAFB] sm:text-lg">
                Admin Panel
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Manage workspace access, add members, and moderate accounts.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Admin Panel"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#9CA3AF] transition-colors hover:bg-[#374151] hover:text-[#F9FAFB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto bg-[#0B0F19] p-5 sm:p-6">
          {error && (
            <div
              className="flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-4 py-3 text-sm text-[#FCA5A5]"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              className="flex items-start gap-2.5 rounded-lg border border-[#065F46] bg-[#064E3B]/40 px-4 py-3 text-sm text-[#6EE7B7]"
              role="status"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {/* Global Access Switches */}
          <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5">
            <h3 className="text-sm font-semibold text-[#F9FAFB]">Global Access Switches</h3>
            <p className="mt-1 text-xs text-[#9CA3AF]">
              Control whether members can sign in or create new accounts.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-4 border-t border-[#1F2937] pt-4 sm:border-t-0 sm:pt-0">
                <div>
                  <p className="text-sm font-medium text-[#F9FAFB]">Allow Login</p>
                  <p className="text-xs text-[#9CA3AF]">
                    {settings.allow_login
                      ? 'All unblocked members can sign in'
                      : 'Only Admin accounts can sign in'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.allow_login}
                  aria-label="Allow Login"
                  disabled={settingsLoading || savingSwitch === 'allow_login'}
                  onClick={() => handleToggleSetting('allow_login')}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] focus-visible:ring-offset-2 focus-visible:ring-offset-[#111827] disabled:cursor-not-allowed disabled:opacity-50 ${
                    settings.allow_login ? 'bg-[#10B981]' : 'bg-[#374151]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform duration-150 ${
                      settings.allow_login ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-[#1F2937] pt-4 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                <div>
                  <p className="text-sm font-medium text-[#F9FAFB]">Allow Register</p>
                  <p className="text-xs text-[#9CA3AF]">
                    {settings.allow_register
                      ? 'New members can create accounts'
                      : 'Public registration is closed'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.allow_register}
                  aria-label="Allow Register"
                  disabled={settingsLoading || savingSwitch === 'allow_register'}
                  onClick={() => handleToggleSetting('allow_register')}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] focus-visible:ring-offset-2 focus-visible:ring-offset-[#111827] disabled:cursor-not-allowed disabled:opacity-50 ${
                    settings.allow_register ? 'bg-[#10B981]' : 'bg-[#374151]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform duration-150 ${
                      settings.allow_register ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>

          {/* Add Member Form */}
          <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5">
            <h3 className="text-sm font-semibold text-[#F9FAFB]">Add Member</h3>
            <p className="mt-1 text-xs text-[#9CA3AF]">
              Create a new member account directly in the directory.
            </p>
            <form
              onSubmit={handleAddMember}
              className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <label
                  htmlFor="admin-add-name"
                  className="mb-1 block text-xs font-medium text-[#9CA3AF]"
                >
                  Name
                </label>
                <input
                  id="admin-add-name"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Member name"
                  className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#10B981] focus:outline-none focus:ring-1 focus:ring-[#10B981]"
                />
              </div>
              <div className="flex-1">
                <label
                  htmlFor="admin-add-password"
                  className="mb-1 block text-xs font-medium text-[#9CA3AF]"
                >
                  Password
                </label>
                <input
                  id="admin-add-password"
                  type="text"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#10B981] focus:outline-none focus:ring-1 focus:ring-[#10B981]"
                />
              </div>
              <button
                type="submit"
                disabled={addingMember}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#10B981] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#059669] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {addingMember ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Add Member</span>
              </button>
            </form>
          </section>

          {/* Complete User Directory */}
          <section className="overflow-hidden rounded-xl border border-[#1F2937] bg-[#111827]">
            <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-[#F9FAFB]">Complete User Directory</h3>
                <p className="mt-0.5 text-xs text-[#9CA3AF] tabular-nums">
                  {users.length} total registered {users.length === 1 ? 'member' : 'members'}
                </p>
              </div>
            </div>

            {users.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-[#9CA3AF]">
                No registered members found yet.
              </div>
            ) : (
              <div className="divide-y divide-[#1F2937]">
                {users.map((member) => {
                  const isBusy = busyUserId === member.id;
                  const isSelf = member.id === currentUser.id;
                  const isConfirming = confirmRemoveId === member.id;

                  return (
                    <div
                      key={member.id}
                      className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[#1E293B]/35 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <UserAvatar
                          name={member.username}
                          avatarUrl={member.avatar_url}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="truncate text-sm font-semibold text-[#F9FAFB]">
                              {member.username}
                            </span>
                            {isSelf && (
                              <span className="text-xs text-[#9CA3AF]">(You)</span>
                            )}
                            <span
                              className={`text-xs font-medium ${
                                member.is_online ? 'text-[#10B981]' : 'text-[#9CA3AF]'
                              }`}
                            >
                              {member.is_online ? 'Active' : 'Inactive'}
                            </span>
                            {member.is_blocked && (
                              <>
                                <span className="text-xs text-[#4B5563]" aria-hidden="true">·</span>
                                <span className="text-xs font-medium text-[#EF4444]">Blocked</span>
                              </>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#9CA3AF] tabular-nums">
                            Joined {formatDateTime(member.created_at)}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleBlock(member)}
                          className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                            member.is_blocked
                              ? 'border-[#065F46] bg-[#064E3B]/40 text-[#6EE7B7] hover:bg-[#064E3B]/70'
                              : 'border-[#374151] bg-[#1F2937] text-[#F9FAFB] hover:bg-[#374151]'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{member.is_blocked ? 'Unblock' : 'Block'}</span>
                        </button>

                        {isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRemoveMember(member)}
                              className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-lg bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#DC2626] disabled:opacity-50"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmRemoveId(null)}
                              className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-2.5 py-1.5 text-xs font-medium text-[#9CA3AF] hover:text-[#F9FAFB]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmRemoveId(member.id)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3 py-1.5 text-xs font-medium text-[#FCA5A5] transition-colors hover:bg-[#7F1D1D]/70 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
