import { Home, ScanSearch, History, Settings } from 'lucide-react';
import { useAppStore, type AppTab } from '@/store/appStore';

interface NavItem {
  tab: AppTab;
  label: string;
  Icon: typeof Home;
}

const NAV_ITEMS: NavItem[] = [
  { tab: 'home', label: 'Beranda', Icon: Home },
  { tab: 'analysis', label: 'Analisis', Icon: ScanSearch },
  { tab: 'history', label: 'Riwayat', Icon: History },
  { tab: 'settings', label: 'Pengaturan', Icon: Settings },
];

export default function BottomNav() {
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-20 border-t border-surface-700/60 bg-surface-900/95 backdrop-blur"
      style={{ paddingBottom: 'var(--safe-bottom)' }}
      aria-label="Navigasi utama"
    >
      <ul className="mx-auto flex max-w-[430px] items-stretch justify-between px-1">
        {NAV_ITEMS.map(({ tab, label, Icon }) => {
          const isActive = tab === activeTab;
          return (
            <li key={tab} className="flex-1">
              <button
                type="button"
                onClick={() => setActiveTab(tab)}
                aria-current={isActive ? 'page' : undefined}
                className={`tap-target flex w-full flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-classification-best' : 'text-slate-400 active:text-slate-200'
                }`}
              >
                <Icon size={22} strokeWidth={isActive ? 2.2 : 1.8} />
                <span>{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
