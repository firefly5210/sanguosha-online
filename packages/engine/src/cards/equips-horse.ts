import type { CardInstance, CardName } from '@sgs/shared';

export const PLUS_HORSE_NAMES: readonly CardName[] = [
  'jueying',
  'dilu',
  'zhuahuang_feidian',
  'hualiu',
];

export const MINUS_HORSE_NAMES: readonly CardName[] = [
  'chitu',
  'dawan',
  'zixing',
];

export function isPlusHorse(card: Pick<CardInstance, 'name'>): boolean {
  return PLUS_HORSE_NAMES.includes(card.name);
}

export function isMinusHorse(card: Pick<CardInstance, 'name'>): boolean {
  return MINUS_HORSE_NAMES.includes(card.name);
}

export function isHorseCard(card: Pick<CardInstance, 'name'>): boolean {
  return isPlusHorse(card) || isMinusHorse(card);
}
