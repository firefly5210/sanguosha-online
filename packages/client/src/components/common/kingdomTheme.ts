import type { Kingdom } from '@sgs/shared';

export interface KingdomTheme {
  labelZh: string;
  accentHex: string;
  badgeBg: string;
  borderClass: string;
  gradientBg: string;
  textClass: string;
  isGod?: boolean;
}

export const KINGDOM_THEMES: Record<Kingdom, KingdomTheme> = {
  wei: {
    labelZh: '魏',
    accentHex: '#3b6db3',
    badgeBg: 'bg-[#2b528c] text-[#eaf2ff] border-[#6b9ce6]/60',
    borderClass: 'border-[#3b6db3]/70',
    gradientBg:
      'radial-gradient(circle at 50% 25%, rgba(59, 109, 179, 0.42), rgba(20, 26, 38, 0.94) 72%)',
    textClass: 'text-[#89b4f5]',
  },
  shu: {
    labelZh: '蜀',
    accentHex: '#c64132',
    badgeBg: 'bg-[#9b2f24] text-[#fff0ec] border-[#ee7d6d]/60',
    borderClass: 'border-[#c64132]/70',
    gradientBg:
      'radial-gradient(circle at 50% 25%, rgba(198, 65, 50, 0.42), rgba(38, 17, 15, 0.94) 72%)',
    textClass: 'text-[#f18f82]',
  },
  wu: {
    labelZh: '吴',
    accentHex: '#2f8f5b',
    badgeBg: 'bg-[#216943] text-[#ebfff4] border-[#68cb95]/60',
    borderClass: 'border-[#2f8f5b]/70',
    gradientBg:
      'radial-gradient(circle at 50% 25%, rgba(47, 143, 91, 0.42), rgba(14, 33, 24, 0.94) 72%)',
    textClass: 'text-[#73d4a0]',
  },
  qun: {
    labelZh: '群',
    accentHex: '#8d7a47',
    badgeBg: 'bg-[#695a33] text-[#fdf6e2] border-[#c8b274]/60',
    borderClass: 'border-[#8d7a47]/70',
    gradientBg:
      'radial-gradient(circle at 50% 25%, rgba(141, 122, 71, 0.42), rgba(30, 26, 18, 0.94) 72%)',
    textClass: 'text-[#d8c48d]',
  },
  shen: {
    labelZh: '神',
    accentHex: '#9b5de5',
    badgeBg: 'bg-gradient-to-br from-[#7b3ec9] to-[#c8a253] text-[#fff8e6] border-[#e6c87a]/80',
    borderClass: 'border-[#c8a253]',
    gradientBg:
      'radial-gradient(circle at 50% 22%, rgba(155, 93, 229, 0.45), rgba(200, 162, 83, 0.16) 44%, rgba(22, 15, 31, 0.96) 78%)',
    textClass: 'text-[#e6c87a]',
    isGod: true,
  },
};

export function getKingdomTheme(kingdom: Kingdom | null | undefined): KingdomTheme {
  if (!kingdom) return KINGDOM_THEMES.qun;
  return KINGDOM_THEMES[kingdom] ?? KINGDOM_THEMES.qun;
}
