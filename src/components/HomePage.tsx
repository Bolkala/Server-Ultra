import { useState } from 'react';
import { AlertCircle, Shield, Terminal, Users } from 'lucide-react';
import { formatDateTime } from '../lib/format';
import type {
  AppFolder,
  AppItem,
  AppUser,
  ChatConversation,
  ChatMessage,
} from '../types';
import { AdminPanelModal } from './AdminPanelModal';
import { DatabaseQueryModal } from './DatabaseQueryModal';
import { UserAvatar } from './UserAvatar';

interface HomePageProps {
  currentUser: AppUser;
  users: AppUser[];
  folders: AppFolder[];
  items: AppItem[];
  conversations: ChatConversation[];
  messages: ChatMessage[];
  loading: boolean;
  error: string | null;
  onRefreshAll: () => Promise<void>;
}

export function HomePage({
  currentUser,
  users,
  folders,
  items,
  conversations,
  messages,
  loading,
  error,
  onRefreshAll,
}: HomePageProps) {
  const [adminOpen, setAdminOpen] = useState(false);
  const [queryOpen, setQueryOpen] = useState(false);

  const activeUsers = users.filter((u) => u.is_online === true);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#F9FAFB] sm:text-2xl">
            Active Workspace Members
          </h1>
          <p className="mt-1 text-sm text-[#9CA3AF] tabular-nums">
            {loading
              ? 'Loading active members...'
              : `${activeUsers.length} ${activeUsers.length === 1 ? 'member' : 'members'} currently active`}
          </p>
        </div>

        {currentUser.is_admin === true && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#10B981] px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#059669] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0F19]"
            >
              <Shield className="h-4 w-4" aria-hidden="true" />
              <span>Admin Panel</span>
            </button>
            <button
              type="button"
              onClick={() => setQueryOpen(true)}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-4 py-2 text-sm font-semibold text-[#F9FAFB] transition-colors duration-150 hover:border-[#38BDF8] hover:bg-[#334155] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0F19]"
            >
              <Terminal className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
              <span>Database Query</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          className="flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-4 py-3 text-sm text-[#FCA5A5]"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && users.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="flex items-center gap-4 rounded-xl border border-[#1F2937] bg-[#111827] p-5"
            >
              <div className="h-12 w-12 shrink-0 animate-pulse rounded-full bg-[#1F2937]" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-32 animate-pulse rounded bg-[#1F2937]" />
                <div className="h-3 w-40 animate-pulse rounded bg-[#1F2937]" />
              </div>
            </div>
          ))}
        </div>
      ) : activeUsers.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#1F2937] bg-[#111827] px-6 py-16 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#1F2937] bg-[#0B0F19] text-[#9CA3AF]">
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold text-[#F9FAFB]">No active members right now</h2>
          <p className="mt-1 max-w-sm text-sm text-[#9CA3AF]">
            Members appear here automatically when they sign in to Project Live Server.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {activeUsers.map((member) => (
            <article
              key={member.id}
              className="flex items-center gap-4 rounded-xl border border-[#1F2937] bg-[#111827] p-5 transition-colors duration-150 hover:border-[#374151]"
            >
              <UserAvatar
                name={member.username}
                avatarUrl={member.avatar_url}
                size="lg"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="truncate text-sm font-semibold text-[#F9FAFB]">
                    {member.username}
                  </h2>
                  <span className="shrink-0 text-xs font-medium text-[#10B981]">
                    Active
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-[#9CA3AF] tabular-nums">
                  Joined {formatDateTime(member.created_at)}
                </p>
              </div>
            </article>
          ))}
        </div>
      )}

      {currentUser.is_admin === true && (
        <>
          <AdminPanelModal
            open={adminOpen}
            onClose={() => setAdminOpen(false)}
            currentUser={currentUser}
            users={users}
            folders={folders}
            items={items}
            conversations={conversations}
            messages={messages}
            onRefreshAll={onRefreshAll}
          />
          <DatabaseQueryModal
            open={queryOpen}
            isAdmin={currentUser.is_admin === true}
            onClose={() => setQueryOpen(false)}
            onRefreshAll={onRefreshAll}
          />
        </>
      )}
    </div>
  );
}
