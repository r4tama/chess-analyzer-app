import { create } from 'zustand';

export type AppTab = 'home' | 'analysis' | 'history' | 'settings';

export type BoardTheme = 'gelap-biru' | 'gelap-hijau';

export const BOARD_THEMES: Record<BoardTheme, { dark: string; light: string }> = {
  'gelap-biru': { dark: '#253046', light: '#3a4660' },
  'gelap-hijau': { dark: '#2a4034', light: '#44604e' },
};

const THEME_KEY = 'caturpulse.boardTheme';

function loadBoardTheme(): BoardTheme {
  try {
    return localStorage.getItem(THEME_KEY) === 'gelap-hijau' ? 'gelap-hijau' : 'gelap-biru';
  } catch {
    return 'gelap-biru';
  }
}

interface AppState {
  activeTab: AppTab;
  selectedGameId: number | null;
  boardTheme: BoardTheme;
  setActiveTab: (tab: AppTab) => void;
  openGameInAnalysis: (gameId: number) => void;
  openFreshAnalysis: () => void;
  setBoardTheme: (theme: BoardTheme) => void;
}

export const useAppStore = create<AppState>((set) => ({
  activeTab: 'home',
  selectedGameId: null,
  boardTheme: loadBoardTheme(),
  setActiveTab: (tab) => set({ activeTab: tab }),
  openGameInAnalysis: (gameId) => set({ selectedGameId: gameId, activeTab: 'analysis' }),
  openFreshAnalysis: () => set({ activeTab: 'analysis' }),
  setBoardTheme: (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Penyimpanan tidak tersedia: tema hanya berlaku untuk sesi ini.
    }
    set({ boardTheme: theme });
  },
}));
