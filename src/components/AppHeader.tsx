import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Clock, LogOut, RotateCcw, Settings, User } from 'lucide-react';
import { formatRemainingMMSS, SESSION_MAX_SECONDS } from '../lib/format';
import type { AppUser, NavTab } from '../types';
import { SessionDetailsModal } from './SessionDetailsModal';
import { UserAvatar } from './UserAvatar';

interface AppHeaderProps {
  currentUser: AppUser;
  onlineCount: number;
  activeTab: NavTab;
  loginTimestamp: string;
  elapsedSeconds: number;
  resettingSession: boolean;
  onResetSession: () => Promise<void>;
  onSelectTab: (tab: NavTab) => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'files', label: 'Files' },
  { id: 'chat', label: 'Chat' },
  { id: 'project', label: 'Project' },
  { id: 'setting', label: 'Setting' },
];

export function AppHeader({
  currentUser,
  onlineCount,
  activeTab,
  loginTimestamp,
  elapsedSeconds,
  resettingSession,
  onResetSession,
  onSelectTab,
  onLogout,
}: AppHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const handledPointerRef = useRef(false);

  useEffect(() => {
    if (!menuOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const selectSettings = () => {
    setMenuOpen(false);
    onSelectTab('setting');
  };

  const selectLogout = () => {
    setMenuOpen(false);
    onLogout();
  };

  const clampedElapsed = Math.max(0, Math.min(SESSION_MAX_SECONDS, elapsedSeconds));
  const remainingSeconds = Math.max(0, SESSION_MAX_SECONDS - clampedElapsed);
  const timerTone =
    remainingSeconds <= 30
      ? 'border-[#7F1D1D] bg-[#450A0A]/80 text-[#FCA5A5]'
      : remainingSeconds <= 120
        ? 'border-[#78350F] bg-[#451A03]/70 text-[#FCD34D]'
        : 'border-[#1F2937] bg-[#111827] text-[#10B981]';

  return (
    <header className="sticky top-0 z-40 border-b border-[#1F2937] bg-[#0B0F19]">
      {/* Top Header Row */}
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        {/* Top Left: User Avatar + Name + Compact Countdown Timer Pill */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <UserAvatar
            name={currentUser.username}
            avatarUrl={currentUser.avatar_url}
            size="md"
          />
          <span className="max-w-[90px] truncate text-sm font-semibold text-[#F9FAFB] sm:max-w-[180px] sm:text-base">
            {currentUser.username}
          </span>

          {/* Compact Countdown Pill with inline Reset */}
          <div
            className={`inline-flex shrink-0 items-center rounded-full border text-xs font-semibold tabular-nums transition-colors ${timerTone}`}
          >
            <button
              type="button"
              onClick={() => setSessionModalOpen(true)}
              title="View session details"
              aria-label={`Session time remaining ${formatRemainingMMSS(clampedElapsed)}. Click for details.`}
              className="inline-flex items-center gap-1 rounded-l-full px-2.5 py-1.5 font-mono transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] sm:gap-1.5"
            >
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{formatRemainingMMSS(clampedElapsed)}</span>
            </button>
            <button
              type="button"
              disabled={resettingSession}
              onClick={(e) => {
                e.stopPropagation();
                void onResetSession();
              }}
              title="Reset 10-minute session timer"
              aria-label="Reset session timer"
              className="inline-flex items-center justify-center rounded-r-full border-l border-current/20 px-2 py-1.5 text-[#F9FAFB] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]"
            >
              <RotateCcw
                className={`h-3.5 w-3.5 ${resettingSession ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Top Right: Live Active Counter Pill + Account Dropdown */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div
            className="inline-flex items-center gap-1.5 rounded-full border border-[#1F2937] bg-[#111827] px-2.5 py-1.5 text-xs font-medium text-[#F9FAFB] tabular-nums sm:gap-2 sm:px-3"
            aria-live="polite"
            title="Live count of active online members"
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10B981]" />
            </span>
            <span className="whitespace-nowrap">
              {onlineCount} <span className="hidden sm:inline">Online</span>
            </span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Account menu"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#374151] bg-[#111827] px-2.5 text-[#F9FAFB] transition-colors duration-150 hover:bg-[#1F2937] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]"
            >
              <User className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#9CA3AF] transition-transform duration-150 ${
                  menuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-[70]"
                  aria-hidden="true"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setMenuOpen(false);
                  }}
                />
                <div
                  role="menu"
                  onMouseDown={(e) => e.stopPropagation()}
                  className="absolute right-0 top-full z-[90] mt-2 w-56 space-y-1.5 overflow-hidden rounded-xl border border-[#4B5563] bg-[#111827] p-2 shadow-2xl shadow-black/90 ring-1 ring-white/10"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handledPointerRef.current = true;
                      selectSettings();
                    }}
                    onClick={() => {
                      if (handledPointerRef.current) {
                        handledPointerRef.current = false;
                        return;
                      }
                      selectSettings();
                    }}
                    className="flex min-h-[42px] w-full cursor-pointer items-center gap-3 rounded-lg border border-[#374151] bg-[#1F2937] px-3.5 py-2.5 text-left text-sm font-medium text-[#F9FAFB] transition-colors hover:border-[#10B981] hover:bg-[#374151] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]"
                  >
                    <Settings className="h-4 w-4 shrink-0 text-[#10B981]" aria-hidden="true" />
                    <span>Settings</span>
                  </button>
                  <div className="my-1 border-t border-[#374151]" />
                  <button
                    type="button"
                    role="menuitem"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handledPointerRef.current = true;
                      selectLogout();
                    }}
                    onClick={() => {
                      if (handledPointerRef.current) {
                        handledPointerRef.current = false;
                        return;
                      }
                      selectLogout();
                    }}
                    className="flex min-h-[42px] w-full cursor-pointer items-center gap-3 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3.5 py-2.5 text-left text-sm font-medium text-[#FCA5A5] transition-colors hover:bg-[#7F1D1D] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EF4444]"
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Log Out</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Horizontal Scrollable Navigation Bar */}
      <nav
        aria-label="Primary workspace navigation"
        className="border-t border-[#1F2937]/80 bg-[#0B0F19]"
      >
        <div className="no-scrollbar mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto whitespace-nowrap px-4 sm:px-6">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative shrink-0 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#10B981] ${
                  isActive
                    ? 'border-[#10B981] text-[#F9FAFB]'
                    : 'border-transparent text-[#9CA3AF] hover:text-[#F9FAFB]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      <SessionDetailsModal
        open={sessionModalOpen}
        loginTimestamp={loginTimestamp}
        elapsedSeconds={clampedElapsed}
        resetting={resettingSession}
        onClose={() => setSessionModalOpen(false)}
        onResetSession={onResetSession}
        onLogout={onLogout}
      />
    </header>
  );
}
