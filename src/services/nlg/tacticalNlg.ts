import { Chess, type Square } from 'chess.js';
import type {
  PieceColor,
  PieceType,
  TacticalAnalysisContext,
  TacticalNlgResult,
} from '@/types/chess';

const PIECE_NAMES_ID: Record<PieceType, string> = {
  p: 'Pion',
  n: 'Kuda',
  b: 'Gajah',
  r: 'Benteng',
  q: 'Menteri',
  k: 'Raja',
};

const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const CENTRAL_SQUARES = new Set(['d4', 'd5', 'e4', 'e5']);

const FILES = 'abcdefgh';

function getPieceNameId(type: PieceType): string {
  return PIECE_NAMES_ID[type];
}

function parseSquareCoords(sq: string): { file: number; rank: number } {
  return {
    file: FILES.indexOf(sq[0] ?? 'a'),
    rank: Number.parseInt(sq[1] ?? '1', 10) - 1,
  };
}

function coordsToSquare(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  const f = FILES[file];
  if (!f) return null;
  return `${f}${rank + 1}` as Square;
}

function applyUciMove(chess: Chess, uci: string) {
  if (uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length === 5 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined;
  try {
    return chess.move({ from, to, promotion });
  } catch {
    return null;
  }
}

interface HangingDetection {
  square: string;
  pieceType: PieceType;
  isMissedCapture: boolean;
}

/**
 * Mendeteksi buah gratis (hanging piece), baik buah pemain sendiri yang tertangkap
 * maupun buah lawan yang gagal dimakan pada PV1.
 */
function detectHangingPiece(
  fenAfter: string,
  fenBefore: string,
  bestMoveUci: string,
  bestPvUci: string[],
  playerColor: PieceColor,
): HangingDetection | null {
  const oppColor: PieceColor = playerColor === 'w' ? 'b' : 'w';

  // 1. Cek apakah langkah terbaik (yang dilewatkan) memakan buah lawan yang tak terjaga
  if (bestMoveUci.length >= 4) {
    const beforeBoard = new Chess(fenBefore);
    const targetSq = bestMoveUci.slice(2, 4) as Square;
    const targetPiece = beforeBoard.get(targetSq);
    if (targetPiece && targetPiece.color === oppColor && targetPiece.type !== 'p') {
      const defenders = beforeBoard.attackers(targetSq, oppColor);
      if (defenders.length === 0) {
        return {
          square: targetSq,
          pieceType: targetPiece.type,
          isMissedCapture: true,
        };
      }
    }
  }

  // 2. Cek apakah buah pemain sendiri di posisi setelah langkah menjadi tidak terjaga / kalah jumlah penjaga
  const afterBoard = new Chess(fenAfter);
  const allSquares = afterBoard.board();
  let worstHanging: HangingDetection | null = null;
  let worstValue = 0;

  for (const row of allSquares) {
    for (const cell of row) {
      if (!cell || cell.color !== playerColor || cell.type === 'k') continue;
      const sq = cell.square;
      const attackers = afterBoard.attackers(sq, oppColor);
      if (attackers.length === 0) continue;

      const defenders = afterBoard.attackers(sq, playerColor);
      const pieceVal = PIECE_VALUES[cell.type];

      const hasCheaperAttacker = attackers.some((attSq) => {
        const attPiece = afterBoard.get(attSq);
        return attPiece ? PIECE_VALUES[attPiece.type] < pieceVal : false;
      });

      if ((attackers.length > defenders.length || hasCheaperAttacker) && pieceVal > worstValue) {
        worstValue = pieceVal;
        worstHanging = {
          square: sq,
          pieceType: cell.type,
          isMissedCapture: false,
        };
      }
    }
  }

  // 3. Jika PV1 dari posisi sebelum langkah langsung menangkap buah lawan di langkah 1/2
  if (!worstHanging && bestPvUci.length >= 2) {
    const sim = new Chess(fenBefore);
    const m1 = applyUciMove(sim, bestPvUci[0] ?? '');
    if (m1) {
      const m2 = applyUciMove(sim, bestPvUci[1] ?? '');
      if (m2 && m2.captured && m2.captured !== 'p') {
        return {
          square: m2.to,
          pieceType: m2.captured,
          isMissedCapture: true,
        };
      }
    }
  }

  return worstHanging;
}

interface ForkDetection {
  attackerPiece: PieceType;
  targets: Array<{ square: string; pieceType: PieceType }>;
  byOpponent: boolean;
}

/**
 * Mengecek apakah memindahkan sebuah buah ke `destSq` menciptakan garpuan (>= 2 target bernilai/Raja).
 */
function inspectForkAtBoard(
  board: Chess,
  attackerSq: Square,
  attackerColor: PieceColor,
): Array<{ square: string; pieceType: PieceType }> {
  const defenderColor: PieceColor = attackerColor === 'w' ? 'b' : 'w';
  const attackerPiece = board.get(attackerSq);
  if (!attackerPiece || attackerPiece.color !== attackerColor) return [];

  const attackerVal = PIECE_VALUES[attackerPiece.type];
  const targets: Array<{ square: string; pieceType: PieceType }> = [];

  for (const row of board.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== defenderColor) continue;
      const attackersOnTarget = board.attackers(cell.square, attackerColor);
      if (!attackersOnTarget.includes(attackerSq)) continue;

      const targetVal = PIECE_VALUES[cell.type];
      const isUndefended = board.attackers(cell.square, defenderColor).length === 0;
      const isValuableTarget =
        cell.type === 'k' ||
        targetVal > attackerVal ||
        (targetVal >= 3 && isUndefended);

      if (isValuableTarget) {
        targets.push({ square: cell.square, pieceType: cell.type });
      }
    }
  }

  return targets;
}

function detectFork(
  fenBefore: string,
  fenAfter: string,
  bestMoveUci: string,
  playerColor: PieceColor,
): ForkDetection | null {
  // 1. Cek apakah pemain melewatkan garpuan dengan bestMoveUci
  if (bestMoveUci.length >= 4) {
    const simBest = new Chess(fenBefore);
    const mv = applyUciMove(simBest, bestMoveUci);
    if (mv) {
      const targets = inspectForkAtBoard(simBest, mv.to, playerColor);
      if (targets.length >= 2) {
        return {
          attackerPiece: mv.piece,
          targets: targets.slice(0, 2),
          byOpponent: false,
        };
      }
    }
  }

  // 2. Cek apakah lawan memiliki langkah balasan garpuan langsung di fenAfter
  const afterBoard = new Chess(fenAfter);
  const oppColor: PieceColor = playerColor === 'w' ? 'b' : 'w';
  const oppMoves = afterBoard.moves({ verbose: true });

  for (const mv of oppMoves) {
    if (mv.piece === 'k') continue;
    const simReply = new Chess(fenAfter);
    simReply.move(mv);
    const targets = inspectForkAtBoard(simReply, mv.to, oppColor);
    if (targets.length >= 2) {
      return {
        attackerPiece: mv.piece,
        targets: targets.slice(0, 2),
        byOpponent: true,
      };
    }
  }

  return null;
}

interface PinSkewerDetection {
  kind: 'pin' | 'skewer';
  attackerPiece: PieceType;
  frontPiece: PieceType;
  frontSquare: string;
  backPiece: PieceType;
  backSquare: string;
}

const SLIDING_DIRECTIONS: Record<'b' | 'r' | 'q', ReadonlyArray<readonly [number, number]>> = {
  b: [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ],
  r: [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ],
  q: [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ],
};

function detectPinOrSkewerFromSquare(
  board: Chess,
  sliderSq: Square,
  sliderColor: PieceColor,
): PinSkewerDetection | null {
  const slider = board.get(sliderSq);
  if (!slider || slider.color !== sliderColor) return null;
  if (slider.type !== 'b' && slider.type !== 'r' && slider.type !== 'q') return null;

  const origin = parseSquareCoords(sliderSq);
  const dirs = SLIDING_DIRECTIONS[slider.type];

  for (const [df, dr] of dirs) {
    let f = origin.file + df;
    let r = origin.rank + dr;
    let firstOpp: { type: PieceType; square: Square } | null = null;

    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const sq = coordsToSquare(f, r);
      if (!sq) break;
      const occupant = board.get(sq);

      if (occupant) {
        if (occupant.color === sliderColor) {
          break;
        }
        if (!firstOpp) {
          firstOpp = { type: occupant.type, square: sq };
        } else {
          // Buah kedua lawan pada garis lurus yang sama
          const firstVal = PIECE_VALUES[firstOpp.type];
          const secondVal = PIECE_VALUES[occupant.type];

          if (occupant.type === 'k' || occupant.type === 'q') {
            if (firstVal < secondVal) {
              return {
                kind: 'pin',
                attackerPiece: slider.type,
                frontPiece: firstOpp.type,
                frontSquare: firstOpp.square,
                backPiece: occupant.type,
                backSquare: sq,
              };
            }
          }
          if (firstVal > secondVal && firstVal >= 5 && secondVal >= 3) {
            return {
              kind: 'skewer',
              attackerPiece: slider.type,
              frontPiece: firstOpp.type,
              frontSquare: firstOpp.square,
              backPiece: occupant.type,
              backSquare: sq,
            };
          }
          break;
        }
      }

      f += df;
      r += dr;
    }
  }

  return null;
}

function detectPinOrSkewer(
  fenBefore: string,
  bestMoveUci: string,
  playerColor: PieceColor,
): PinSkewerDetection | null {
  if (bestMoveUci.length < 4) return null;
  const sim = new Chess(fenBefore);
  const mv = applyUciMove(sim, bestMoveUci);
  if (!mv) return null;
  return detectPinOrSkewerFromSquare(sim, mv.to, playerColor);
}

function detectBackRankDanger(fenAfter: string, playerColor: PieceColor): boolean {
  const afterBoard = new Chess(fenAfter);
  const oppMoves = afterBoard.moves({ verbose: true });
  const backRankChar = playerColor === 'w' ? '1' : '8';

  for (const mv of oppMoves) {
    if ((mv.piece === 'q' || mv.piece === 'r') && mv.to[1] === backRankChar) {
      const sim = new Chess(fenAfter);
      sim.move(mv);
      if (sim.isCheck()) {
        return true;
      }
    }
  }
  return false;
}

function generatePositiveExplanation(ctx: TacticalAnalysisContext): TacticalNlgResult {
  const { classification, playedSan, openingName, fenBefore, fenAfter, bestMoveUci } = ctx;

  if (classification === 'book') {
    const openingSuffix = openingName ? ` (${openingName})` : '';
    return {
      tacticalTag: 'positional',
      explanationId: `Langkah buku${openingSuffix}. ${playedSan} mengikuti teori pembukaan yang solid.`,
    };
  }

  if (classification === 'brilliant') {
    return {
      tacticalTag: 'positional',
      explanationId: `Brilian! Pengorbanan dengan ${playedSan} membongkar pertahanan lawan dan menciptakan keunggulan taktis yang menentukan.`,
    };
  }

  if (classification === 'great') {
    return {
      tacticalTag: 'positional',
      explanationId: `Langkah hebat! ${playedSan} adalah satu-satunya langkah akurat untuk menjaga keseimbangan atau keunggulan posisi.`,
    };
  }

  const chessBefore = new Chess(fenBefore);
  const chessAfter = new Chess(fenAfter);
  if (chessAfter.isCheckmate()) {
    return {
      tacticalTag: 'mate_threat',
      explanationId: `Skakmat! ${playedSan} mengakhiri pertandingan dengan kemenangan mutlak.`,
    };
  }

  const playerColor = chessBefore.turn();
  const fork = detectFork(fenBefore, fenAfter, bestMoveUci, playerColor);
  if (fork && !fork.byOpponent && fork.targets.length >= 2) {
    const t1 = fork.targets[0];
    const t2 = fork.targets[1];
    if (t1 && t2) {
      return {
        tacticalTag: 'fork',
        explanationId: `Langkah terbaik! ${playedSan} melancarkan garpuan yang menyerang ${getPieceNameId(t1.pieceType)} (${t1.square}) dan ${getPieceNameId(t2.pieceType)} (${t2.square}) sekaligus.`,
      };
    }
  }

  if (classification === 'best') {
    return {
      tacticalTag: 'positional',
      explanationId: `Langkah terbaik! ${playedSan} memaksimalkan aktivitas perwira dan mempertahankan tekanan posisi.`,
    };
  }

  return {
    tacticalTag: 'positional',
    explanationId: `Langkah bagus. ${playedSan} menjaga struktur posisi tetap solid dengan kerugian evaluasi minimal.`,
  };
}

/**
 * Menghasilkan penjelasan taktik deterministik 100% offline dalam Bahasa Indonesia.
 */
export function generateTacticalExplanation(ctx: TacticalAnalysisContext): TacticalNlgResult {
  const {
    classification,
    fenBefore,
    fenAfter,
    playedSan,
    bestMoveSan,
    bestMoveUci,
    bestPvUci,
    mateInAfter,
    bestMateIn,
  } = ctx;

  if (
    classification === 'book' ||
    classification === 'brilliant' ||
    classification === 'great' ||
    classification === 'best' ||
    classification === 'excellent'
  ) {
    return generatePositiveExplanation(ctx);
  }

  const chessBefore = new Chess(fenBefore);
  const playerColor = chessBefore.turn();
  const severityPrefix =
    classification === 'blunder'
      ? 'Blunder!'
      : classification === 'mistake'
        ? 'Kesalahan!'
        : 'Kurang akurat.';

  // 1. Cek pola Mate Threat / Missed Mate
  const oppHasForcedMate =
    mateInAfter !== undefined &&
    ((playerColor === 'w' && mateInAfter < 0) || (playerColor === 'b' && mateInAfter > 0));
  if (oppHasForcedMate && mateInAfter !== undefined) {
    const mateMoves = Math.abs(mateInAfter);
    return {
      tacticalTag: 'mate_threat',
      explanationId: `${severityPrefix} Langkah ${playedSan} membuka ancaman skakmat paksa dalam ${mateMoves} langkah. Seharusnya mainkan ${bestMoveSan || 'langkah bertahan terbaik'} untuk menutup celah pertahanan Raja.`,
    };
  }

  const playerMissedMate =
    bestMateIn !== undefined &&
    ((playerColor === 'w' && bestMateIn > 0) || (playerColor === 'b' && bestMateIn < 0));
  if (playerMissedMate && bestMateIn !== undefined) {
    const mateMoves = Math.abs(bestMateIn);
    return {
      tacticalTag: 'missed_mate',
      explanationId: `${severityPrefix} Kamu melewatkan skakmat paksa dalam ${mateMoves} langkah dengan ${bestMoveSan}. Langkah ${playedSan} memberi waktu lawan untuk bertahan.`,
    };
  }

  // 2. Cek pola Hanging Piece (Buah Gratis)
  const hanging = detectHangingPiece(
    fenAfter,
    fenBefore,
    bestMoveUci,
    bestPvUci,
    playerColor,
  );
  if (hanging) {
    const pieceName = getPieceNameId(hanging.pieceType);
    if (hanging.isMissedCapture) {
      return {
        tacticalTag: 'hanging_piece',
        explanationId: `${severityPrefix} Kamu melewatkan ${pieceName} lawan yang tidak terjaga di petak ${hanging.square}. Seharusnya mainkan ${bestMoveSan} untuk memenangkan materi gratis.`,
      };
    }
    return {
      tacticalTag: 'hanging_piece',
      explanationId: `${severityPrefix} Langkah ${playedSan} membiarkan ${pieceName} di petak ${hanging.square} tanpa penjagaan yang cukup. Seharusnya mainkan ${bestMoveSan} untuk mengamankan posisi.`,
    };
  }

  // 3. Cek pola Fork (Garpuan)
  const fork = detectFork(fenBefore, fenAfter, bestMoveUci, playerColor);
  if (fork && fork.targets.length >= 2) {
    const t1 = fork.targets[0];
    const t2 = fork.targets[1];
    if (t1 && t2) {
      if (fork.byOpponent) {
        return {
          tacticalTag: 'fork',
          explanationId: `${severityPrefix} Langkah ${playedSan} membiarkan lawan melancarkan garpuan dengan ${getPieceNameId(fork.attackerPiece)} terhadap ${getPieceNameId(t1.pieceType)} (${t1.square}) dan ${getPieceNameId(t2.pieceType)} (${t2.square}). Mainkan ${bestMoveSan} sebagai gantinya.`,
        };
      }
      return {
        tacticalTag: 'fork',
        explanationId: `${severityPrefix} Kamu melewatkan taktik garpuan dengan ${bestMoveSan} yang menyerang ${getPieceNameId(t1.pieceType)} (${t1.square}) dan ${getPieceNameId(t2.pieceType)} (${t2.square}) sekaligus.`,
      };
    }
  }

  // 4. Cek pola Pin / Skewer (Paku / Tusukan)
  const pinSkewer = detectPinOrSkewer(fenBefore, bestMoveUci, playerColor);
  if (pinSkewer) {
    const motifLabel = pinSkewer.kind === 'pin' ? 'paku (pin)' : 'tusukan (skewer)';
    return {
      tacticalTag: pinSkewer.kind,
      explanationId: `${severityPrefix} Kamu melewatkan taktik ${motifLabel} lewat ${bestMoveSan} yang mengunci ${getPieceNameId(pinSkewer.frontPiece)} di petak ${pinSkewer.frontSquare} di depan ${getPieceNameId(pinSkewer.backPiece)} (${pinSkewer.backSquare}).`,
    };
  }

  // 5. Cek ancaman Back-Rank / Keamanan Raja
  if (detectBackRankDanger(fenAfter, playerColor)) {
    return {
      tacticalTag: 'back_rank',
      explanationId: `${severityPrefix} Langkah ${playedSan} melemahkan baris belakang dan membuat Raja rentan terhadap serangan skak. Seharusnya mainkan ${bestMoveSan} untuk menjaga keamanan Raja.`,
    };
  }

  // 6. Fallback Posisional Umum
  const bestDest = bestMoveUci.slice(2, 4);
  if (CENTRAL_SQUARES.has(bestDest)) {
    return {
      tacticalTag: 'positional',
      explanationId: `${severityPrefix} Langkah ${playedSan} kehilangan inisiatif di pusat papan. Seharusnya mainkan ${bestMoveSan} untuk menguasai petak strategis ${bestDest} dan menekan lawan.`,
    };
  }

  return {
    tacticalTag: 'positional',
    explanationId: `${severityPrefix} Langkah ${playedSan} menurunkan peluang menang secara signifikan. Seharusnya mainkan ${bestMoveSan || 'langkah terbaik'} untuk mempertahankan koordinasi perwira dan tempo permainan.`,
  };
}
