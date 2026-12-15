import { GraduationCap } from 'lucide-react';
import type { MoveClassification } from '@/types/chess';
import { CLASSIFICATION_METADATA } from '@/services/analysis/moveClassifier';

interface CoachCardProps {
  san?: string;
  classification?: MoveClassification;
  explanation?: string;
}

export default function CoachCard({ san, classification, explanation }: CoachCardProps) {
  const meta = classification ? CLASSIFICATION_METADATA[classification] : undefined;

  return (
    <div className="rounded-lg border border-surface-700/60 bg-surface-900/60 p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
        <GraduationCap size={14} />
        <span>Penjelasan Pelatih</span>
      </div>
      {!san || !explanation ? (
        <p className="text-sm text-slate-500">
          Pilih sebuah langkah pada daftar untuk melihat penjelasan taktik.
        </p>
      ) : (
        <div>
          <div className="mb-1 flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-slate-100">{san}</span>
            {meta && (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-bold text-surface-950"
                style={{ backgroundColor: meta.colorHex }}
              >
                {meta.symbol} {meta.labelId}
              </span>
            )}
          </div>
          <p className="text-sm leading-relaxed text-slate-300">{explanation}</p>
        </div>
      )}
    </div>
  );
}
