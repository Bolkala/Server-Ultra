import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, Settings, User } from 'lucide-react';
import type { AppUser, NavTab } from '../types';
import { UserAvatar } from './UserAvatar';

interface AppHeaderProps {
  currentUser: AppUser;
  onlineCount: number;
  activeTab: NavTab;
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
  onSelectTab,
  onLogout,
}: AppHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-30 border-b border-[#1F2937] bg-[#0B0F19]/95 backdrop-blur-sm">
      {/* Top Header Row */}
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Top Left: User Avatar + Name */}
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar
            name={currentUser.username}
            avatarUrl={currentUser.avatar_url}
            size="md"
          />
          <span className="truncate text-sm font-semibold text-[#F9FAFB] sm:text-base">
            {currentUser.username}
          </span>
        </div>

        {/* Top Right: Live Active Counter Pill + Account Dropdown */}
        <div className="flex shrink-0 items-center gap-3">
          <div
            className="inline-flex items-center gap-2 rounded-full border border-[#1F2937] bg-[#111827] px-3 py-1.5 text-xs font-medium text-[#F9FAFB] tabular-nums"
            aria-live="polite"
            title="Live count of active online members"
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10B981]" />
            </span>
            <span className="whitespace-nowrap">{onlineCount} Online</span>
          </div>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Account menu"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#111827] px-2.5 text-[#F9FAFB] transition-colors duration-150 hover:bg-[#1F2937] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]"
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
              <div
                role="menu"
                className="absolute right-0 mt-2 w-48 overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] py-1.5 shadow-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onSelectTab('setting');
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-[#F9FAFB] transition-colors hover:bg-[#334155]"
                >
                  <Settings className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
                  <span>Settings</span>
                </button>
                <div className="my-1 border-t border-[#334155]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-[#FCA5A5] transition-colors hover:bg-[#450A0A]/70 hover:text-[#EF4444]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Log Out</span>
                </button>
              </div>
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
    </header>
  );
}
