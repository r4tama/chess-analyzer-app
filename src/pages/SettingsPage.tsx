import { useEffect, useState } from 'react';
import { Cpu, Gauge, Palette, RotateCcw } from 'lucide-react';
import { getEngineSettings, updateEngineSettings, getDefaultEngineSettings } from '@/db/database';
import { detectEngineCapabilities } from '@/services/engine/engineManager';
import { SINGLE_THREAD_MAX_DEPTH } from '@/services/analysis/runGameAnalysis';
import { useAppStore } from '@/store/appStore';
import type { UserEngineSettings } from '@/types/chess';

export default function SettingsPage() {
  const [settings, setSettings] = useState<UserEngineSettings | null>(null);
  const boardTheme = useAppStore((s) => s.boardTheme);
  const setBoardTheme = useAppStore((s) => s.setBoardTheme);

  useEffect(() => {
    void getEngineSettings().then(setSettings);
  }, []);

  const caps = detectEngineCapabilities(settings?.threads);

  async function handleDepthChange(depth: number) {
    const next = await updateEngineSettings({ depth });
    setSettings(next);
  }

  async function handleThreadsChange(threads: number) {
    const next = await updateEngineSettings({ threads });
    setSettings(next);
  }

  async function handleReset() {
    const defaults = getDefaultEngineSettings();
    const next = await updateEngineSettings({ depth: defaults.depth, threads: defaults.threads });
    setSettings(next);
  }

  if (!settings) {
    return <div className="px-3 pt-6 text-center text-sm text-slate-400">Memuat pengaturan...</div>;
  }

  return (
    <div className="flex flex-col gap-4 px-3 pt-3 pb-4">
      <h1 className="text-base font-bold text-slate-100">Pengaturan</h1>

      <section className="rounded-lg border border-surface-700/60 bg-surface-900/60 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-200">
          <Gauge size={16} /> Kedalaman Analisis
        </div>
        <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
          <span>Cepat (10)</span>
          <span className="text-sm font-bold text-classification-best">{settings.depth}</span>
          <span>Dalam (22)</span>
        </div>
        <input
          type="range"
          min={10}
          max={22}
          step={1}
          value={settings.depth}
          onChange={(e) => void handleDepthChange(Number(e.target.value))}
          className="tap-target w-full accent-classification-best"
        />
        <p className="mt-1.5 text-xs text-slate-500">
          Kedalaman lebih tinggi meningkatkan akurasi analisis namun memakan waktu lebih lama per langkah.
        </p>
        {caps.variant === 'single-thread' && settings.depth > SINGLE_THREAD_MAX_DEPTH && (
          <p className="mt-1.5 text-xs text-classification-mistake">
            Perangkat ini berjalan 1 thread, jadi kedalaman yang dipakai maksimal {SINGLE_THREAD_MAX_DEPTH}.
          </p>
        )}
      </section>

      <section className="rounded-lg border border-surface-700/60 bg-surface-900/60 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-200">
          <Cpu size={16} /> Threads CPU
        </div>
        <div className="mb-2 flex gap-2">
          {Array.from({ length: caps.maxThreads }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => void handleThreadsChange(n)}
              disabled={!caps.supportsSharedArrayBuffer && n > 1}
              className={`tap-target flex-1 rounded-lg border text-sm font-semibold transition-colors disabled:opacity-30 ${
                settings.threads === n
                  ? 'border-classification-best bg-classification-best text-surface-950'
                  : 'border-surface-700 bg-surface-900 text-slate-300'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        <p
          className={`rounded-md px-2 py-1.5 text-xs font-medium ${
            caps.variant === 'multi-thread'
              ? 'bg-classification-best/10 text-classification-best'
              : 'bg-classification-mistake/10 text-classification-mistake'
          }`}
        >
          {caps.modeLabelId}
          {caps.variant === 'single-thread' &&
            ' — SharedArrayBuffer tidak tersedia pada perangkat ini, mesin berjalan di mode kompatibilitas 1 thread.'}
        </p>
      </section>

      <section className="rounded-lg border border-surface-700/60 bg-surface-900/60 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-200">
          <Palette size={16} /> Tema Papan
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setBoardTheme('gelap-biru')}
            className={`tap-target flex-1 rounded-lg border text-sm font-medium ${
              boardTheme === 'gelap-biru' ? 'border-classification-best text-classification-best' : 'border-surface-700 text-slate-300'
            }`}
          >
            Biru Gelap
          </button>
          <button
            type="button"
            onClick={() => setBoardTheme('gelap-hijau')}
            className={`tap-target flex-1 rounded-lg border text-sm font-medium ${
              boardTheme === 'gelap-hijau' ? 'border-classification-best text-classification-best' : 'border-surface-700 text-slate-300'
            }`}
          >
            Hijau Gelap
          </button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">Tema berlaku untuk papan di Analisis.</p>
      </section>

      <button
        type="button"
        onClick={handleReset}
        className="tap-target flex items-center justify-center gap-1.5 rounded-lg border border-surface-700 bg-surface-900 text-sm font-medium text-slate-300"
      >
        <RotateCcw size={15} /> Kembalikan ke Default
      </button>
    </div>
  );
}
