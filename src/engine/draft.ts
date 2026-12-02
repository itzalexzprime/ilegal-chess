import { CARDS, CARD_IDS, type Rarity } from './cards';
import type { CardId } from './types';

export const RARITY_WEIGHT: Record<Rarity, number> = { common: 60, rare: 30, legendary: 10 };

/** Three different cards. `random` returns numbers in [0, 1) so callers control the source. */
export function rollOffer(random: () => number): CardId[] {
  const offer: CardId[] = [];
  while (offer.length < 3) {
    const roll = random() * 100;
    const rarity: Rarity = roll < RARITY_WEIGHT.common ? 'common' : roll < 100 - RARITY_WEIGHT.legendary ? 'rare' : 'legendary';
    const pool = CARD_IDS.filter((id) => CARDS[id].rarity === rarity && !offer.includes(id));
    if (pool.length > 0) offer.push(pool[Math.floor(random() * pool.length)]);
  }
  return offer;
}
