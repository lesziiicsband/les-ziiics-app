import React from 'react';
import { CalendarDays, FileMusic, ListMusic, UserRound, Wrench } from 'lucide-react';
import type { TabId } from '../types';

interface BottomNavProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
  pendingCount?: number;
}

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'agenda', label: 'Agenda', icon: CalendarDays },
  { id: 'partitions', label: 'Partitions', icon: FileMusic },
  { id: 'setlists', label: 'Setlists', icon: ListMusic },
  { id: 'outils', label: 'Outils', icon: Wrench },
  { id: 'profil', label: 'Profil', icon: UserRound },
];

export const BottomNav: React.FC<BottomNavProps> = ({ activeTab, onSelect, pendingCount = 0 }) => {
  return (
    <>
      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Navigation principale"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0a0a0b]/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors ${
                  isActive
                    ? 'text-[#0a0a0b] dark:text-[#facc15]'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-[3px] rounded-b-full bg-[#eab308] dark:bg-[#facc15]"
                  />
                )}
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.5]' : 'stroke-[1.9]'}`} />
                <span className={`text-[11px] leading-none mt-1.5 whitespace-nowrap ${isActive ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
                {item.id === 'profil' && pendingCount > 0 && (
                  <span className="absolute top-2 right-[16%] font-mono-num text-[9px] font-bold bg-[#facc15] text-[#0a0a0b] min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Desktop Left Navigation Rail */}
      <nav
        aria-label="Navigation principale"
        className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] border-r border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0e0e10] p-4 gap-1.5"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex items-center justify-between w-full min-h-[46px] px-3.5 rounded-xl text-sm transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#facc15] text-[#0a0a0b] font-bold'
                  : 'text-neutral-700 dark:text-neutral-300 font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800/70'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'stroke-[2.5]' : 'stroke-[1.9]'}`} />
                <span>{item.label}</span>
              </span>
              {item.id === 'profil' && pendingCount > 0 && (
                <span
                  className={`font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded-md ${
                    isActive ? 'bg-[#0a0a0b] text-[#facc15]' : 'bg-[#facc15] text-[#0a0a0b]'
                  }`}
                >
                  {pendingCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </>
  );
};
