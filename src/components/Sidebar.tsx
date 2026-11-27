import { BookOpen, CalendarRange, HandCoins, Home, ReceiptText, Settings, X } from 'lucide-react';
import { formatINR } from '../utils/format';

export type AdminSection = 'home' | 'ledger' | 'receipts' | 'programs' | 'loans' | 'settings';

interface SidebarProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  entriesCount: number;
  openProgramsCount: number;
  pendingLoansAmount: number;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  entriesCount,
  openProgramsCount,
  pendingLoansAmount,
}: SidebarProps) {
  const handleSelect = (section: AdminSection) => {
    onSelectSection(section);
    onCloseMobile();
  };

  // Primary side buttons for Finance Admin navigation
  const sideButtons: Array<{
    id: Extract<AdminSection, 'ledger' | 'receipts' | 'programs' | 'loans'>;
    label: string;
    meta: string;
    icon: typeof BookOpen;
  }> = [
    {
      id: 'ledger',
      label: 'Ledger',
      meta: `${entriesCount} ${entriesCount === 1 ? 'entry' : 'entries'}`,
      icon: BookOpen,
    },
    {
      id: 'receipts',
      label: 'Receipts',
      meta: 'Donation receipt',
      icon: ReceiptText,
    },
    {
      id: 'programs',
      label: 'Programmes',
      meta: `${openProgramsCount} open`,
      icon: CalendarRange,
    },
    {
      id: 'loans',
      label: 'Loans',
      meta: pendingLoansAmount > 0 ? `${formatINR(pendingLoansAmount)} due` : 'All clear',
      icon: HandCoins,
    },
  ];

  const renderThreeButtons = () => (
    <nav aria-label="Workspace sections" className="space-y-2">
      {sideButtons.map((btn) => {
        const Icon = btn.icon;
        const isActive = activeSection === btn.id;
        return (
          <button
            key={btn.id}
            type="button"
            onClick={() => handleSelect(btn.id)}
            aria-current={isActive ? 'page' : undefined}
            className={`w-full min-h-[56px] px-3 py-2.5 rounded-full text-left flex items-center gap-3 transition-colors cursor-pointer ${
              isActive
                ? 'bg-[#ff4f00] text-[#ffffff] dark:bg-[#ffc400] dark:text-[#1c1c1c]'
                : 'text-[#1c1c1c] hover:bg-[#ebe7e0] dark:text-[#ffffff] dark:hover:bg-[#262626]'
            }`}
          >
            <span
              className={`w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                isActive
                  ? 'bg-[#ffffff]/20 text-[#ffffff] dark:bg-[#1c1c1c]/15 dark:text-[#1c1c1c]'
                  : 'bg-[#fff3eb] text-[#ff4f00] dark:bg-[#262626] dark:text-[#ffc400]'
              }`}
            >
              <Icon className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1 pr-2">
              <div className="text-sm font-semibold leading-tight whitespace-nowrap truncate">
                {btn.label}
              </div>
              <div
                className={`font-num text-xs mt-0.5 truncate ${
                  isActive
                    ? 'text-[#ffffff]/85 dark:text-[#1c1c1c]/80'
                    : 'text-[#5c5852] dark:text-[#b8b8b8]'
                }`}
              >
                {btn.meta}
              </div>
            </div>
          </button>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Desktop / Tablet Persistent Side Panel */}
      <aside
        aria-label="Side navigation"
        className="hidden md:block w-60 lg:w-64 shrink-0"
      >
        <div className="sticky top-22 pr-4 border-r border-[#e6e2da] dark:border-[#303030] space-y-4">
          {renderThreeButtons()}
        </div>
      </aside>

      {/* Mobile Slide-Over Side Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-[#121212]/75 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full bg-[#ffffff] dark:bg-[#1c1c1c] border-r border-[#e6e2da] dark:border-[#303030] p-4 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-[#e6e2da] dark:border-[#303030]">
                <span className="text-sm font-bold text-[#ff4f00] dark:text-[#ffc400]">
                  Navigation
                </span>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Close navigation menu"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-[#fff3eb] dark:bg-[#262626] text-[#ff4f00] dark:text-[#ffc400] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 3 primary side buttons */}
              {renderThreeButtons()}

              {/* Home & Settings quick links on mobile drawer */}
              <div className="pt-4 border-t border-[#e6e2da] dark:border-[#303030] space-y-1.5">
                <button
                  type="button"
                  onClick={() => handleSelect('home')}
                  className={`w-full min-h-[44px] px-4 rounded-full text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                    activeSection === 'home'
                      ? 'bg-[#fff3eb] text-[#d94300] dark:bg-[#262626] dark:text-[#ffc400]'
                      : 'text-[#5c5852] dark:text-[#b8b8b8] hover:bg-[#f1eee9] dark:hover:bg-[#262626]'
                  }`}
                >
                  <Home className="w-4 h-4 shrink-0" />
                  <span>Home</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelect('settings')}
                  className={`w-full min-h-[44px] px-4 rounded-full text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                    activeSection === 'settings'
                      ? 'bg-[#fff3eb] text-[#d94300] dark:bg-[#262626] dark:text-[#ffc400]'
                      : 'text-[#5c5852] dark:text-[#b8b8b8] hover:bg-[#f1eee9] dark:hover:bg-[#262626]'
                  }`}
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span>Settings</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
