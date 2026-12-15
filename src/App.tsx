import { useAppStore } from '@/store/appStore';
import ErrorBoundary from '@/components/ErrorBoundary';
import BottomNav from '@/components/BottomNav';
import HomeImportPage from '@/pages/HomeImportPage';
import AnalysisPage from '@/pages/AnalysisPage';
import HistoryPage from '@/pages/HistoryPage';
import SettingsPage from '@/pages/SettingsPage';

export default function App() {
  const activeTab = useAppStore((s) => s.activeTab);

  return (
    <div className="mx-auto flex min-h-full max-w-[430px] flex-col bg-surface-950 text-slate-100">
      <main className="flex-1 overflow-y-auto pb-[calc(64px+var(--safe-bottom))]">
        <ErrorBoundary key={activeTab}>
          {activeTab === 'home' && <HomeImportPage />}
          {activeTab === 'analysis' && <AnalysisPage />}
          {activeTab === 'history' && <HistoryPage />}
          {activeTab === 'settings' && <SettingsPage />}
        </ErrorBoundary>
      </main>
      <BottomNav />
    </div>
  );
}
