/** One hand-drawn flat icon per card, on a 48x48 grid. */
import type { ReactNode } from 'react';
import type { CardId } from '../engine';

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 4.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const pawn = (x: number, y: number, k = 1) => (
  <path transform={`translate(${x} ${y}) scale(${k})`} d="M0-12a5.5 5.5 0 0 1 3.4 9.8L6-1v3H3.6L6 10h3v5H-9v-5h3l2.4-8H-6v-3l2.6-1.200A5.500 5.500 0 0 1 0-12z" />
);

const ICONS: Record<CardId, ReactNode> = {
  shield: <path d="M24 4 41 10v13c0 11-7 17-17 21C14 40 7 34 7 23V10zm0 7v26c6-3 11-7 11-14v-8z" fillRule="evenodd" />,
  sidestep: (
    <>
      <rect x="5" y="26" width="16" height="16" rx="2" />
      <path d="M13 20c0-8 8-12 21-10" {...line} />
      <path d="m30 3 9 8-10 6" {...line} />
    </>
  ),
  freeze: (
    <path
      {...line}
      d="M24 5v38M7.500 14.500l33 19M40.500 14.500l-33 19M18 7l6 6 6-6M18 41l6-6 6 6M7 23l8-2-2-8M41 25l-8 2 2 8M13 35l2-8-8-2M35 13l-2 8 8 2"
      strokeWidth={3.5}
    />
  ),
  shove: (
    <>
      <path d="M5 10h8v28H5z" />
      <path d="m18 15 9 9-9 9M30 15l9 9-9 9" {...line} strokeWidth={5.5} />
    </>
  ),
  banana: (
    <path d="M21 4h6v9c4 6 5 13 3 19 5 0 10 3 14 9-7 2-13 1-17-3l-3 7c-3-2-5-4-6-8-4 4-9 5-14 4 4-6 9-9 15-9-2-7-1-13 2-19zm3 17c-1 4-1 8 0 11 1-3 1-7 0-11z" fillRule="evenodd" />
  ),
  tripwire: (
    <>
      <path d="M6 8h7v34H6zM35 8h7v34h-7z" />
      <path d="m13 26 6-7 5 12 5-12 6 7" {...line} strokeWidth={3.5} />
    </>
  ),
  teleport: (
    <>
      <ellipse cx="24" cy="39" rx="16" ry="5" {...line} strokeWidth={3.5} />
      {pawn(24, 20)}
      <path d="M8 8v12M40 8v12M8 27v3M40 27v3" {...line} strokeWidth={3.5} />
    </>
  ),
  doublemove: <path d="M6 10 22 24 6 38zM25 10l16 14-16 14z" />,
  landmine: (
    <>
      <path d="M10 36a14 14 0 0 1 28 0zM6 38h36v5H6z" />
      <path d="M24 17V6M12 21l-6-8M36 21l6-8" {...line} />
    </>
  ),
  swap: <path d="M8 18c4-10 22-13 30-3m2-9v11H29M40 30c-4 10-22 13-30 3m-2 9V31h11" {...line} />,
  barricade: (
    <>
      <path d="M4 13h40v15H4zm8 0-6 15h8l6-15zm16 0-6 15h8l6-15z" fillRule="evenodd" />
      <path d="M11 28v14M37 28v14" {...line} />
    </>
  ),
  horse: (
    <path d="M13 43h25v-6c0-18-6-29-19-30l-1-4-6 8-8 14 3 6 7-1 7-5c1 5-8 8-8 18zM18 14a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5z" fillRule="evenodd" />
  ),
  stampede: (
    <>
      {pawn(34, 25)}
      {pawn(18, 27, 0.75)}
      <path d="M3 17h8M2 26h5M3 35h4" {...line} strokeWidth={3.5} />
    </>
  ),
  boobytrap: (
    <>
      <circle cx="21" cy="29" r="15" />
      <path d="m28 15 6-6 6 6-6 6z" />
      <path d="M37 11c0-6 4-8 8-5" {...line} strokeWidth={3.5} />
    </>
  ),
  meteor: (
    <>
      <circle cx="31" cy="31" r="13" />
      <path d="M5 5l15 15M17 3l10 10M3 17l10 10" {...line} />
    </>
  ),
  revive: (
    <>
      {pawn(14, 27)}
      <path d="M34 42V10M25 19l9-10 9 10" {...line} strokeWidth={5.5} />
    </>
  ),
  mindcontrol: (
    <>
      <path d="M4 8h40v6H4z" />
      <path d="M11 14v16M37 14v16M24 14v5" {...line} strokeWidth={2.5} />
      {pawn(24, 31)}
      <circle cx="11" cy="32" r="3.500" />
      <circle cx="37" cy="32" r="3.500" />
    </>
  ),
  promotion: (
    <>
      <path d="m24 2 4 9 10 1-7.500 6.500L33 28l-9-5-9 5 2.500-9.500L10 12l10-1z" />
      <path d="M12 37l12-6 12 6M12 45l12-6 12 6" {...line} />
    </>
  ),
};

export function CardIcon({ card, size = 48 }: { card: CardId; size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} fill="currentColor" aria-hidden="true">
      {ICONS[card]}
    </svg>
  );
}

export const Logo = ({ size = 32 }: { size?: number }) => (
  <img src={`${import.meta.env.BASE_URL}logo.svg`} width={size} height={size} alt="" />
);
