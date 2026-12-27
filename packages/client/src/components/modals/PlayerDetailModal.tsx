import React, { useEffect } from 'react';
import {
  CARD_DEFS,
  KINGDOM_NAME_ZH,
  SUIT_SYMBOL,
  formatRank,
  getCardDisplayName,
  getGeneralMeta,
  getSuitColor,
  type CardInstance,
  type JudgeCardView,
  type PublicPlayerView,
} from '@sgs/shared';
import { Shield, Sparkles, Swords, X } from 'lucide-react';
import { getKingdomTheme } from '../common/kingdomTheme';
import { SkillMarkBadges } from '../common/SkillMarkBadges';

interface PlayerDetailModalProps {
  player: PublicPlayerView;
  resolvingJudges?: JudgeCardView[];
  isSelf: boolean;
  distanceFromSelf: number | null;
  onClose: () => void;
}

const EQUIP_SLOTS: Array<{
  key: 'weapon' | 'armor' | 'plusHorse' | 'minusHorse';
  label: string;
  tagColor: string;
}> = [
  { key: 'weapon', label: '武器', tagColor: 'text-[#ffd080] border-[#d69a3f]/60 bg-[#3d2911]/90' },
  { key: 'armor', label: '防具', tagColor: 'text-[#a8e2ff] border-[#5ba3c7]/60 bg-[#142d3d]/90' },
  { key: 'plusHorse', label: '+1 防御马', tagColor: 'text-[#a6d8ff] border-[#5b9bd5]/60 bg-[#14273d]/90' },
  { key: 'minusHorse', label: '-1 进攻马', tagColor: 'text-[#ffaca2] border-[#d96b5e]/60 bg-[#3d1b18]/90' },
];

const JUDGE_RULE_ZH: Record<string, string> = {
  lebu_sishu: '判定阶段若结果不为红桃，跳过本回合出牌阶段。',
  bingliang_cunduan: '判定阶段若结果不为梅花，跳过本回合摸牌阶段。',
  shandian: '判定阶段若结果为黑桃 2~9，受到 3 点雷电伤害；否则传给下家。',
};

const SKILL_TYPE_LABEL: Record<string, string> = {
  locked: '锁定技',
  viewAs: '转化技',
  active: '主动技',
  trigger: '触发技',
};

const EquipDetailRow: React.FC<{
  slotLabel: string;
  tagColor: string;
  card: CardInstance;
  slotKey: 'weapon' | 'armor' | 'plusHorse' | 'minusHorse';
}> = ({ slotLabel, tagColor, card, slotKey }) => {
  const def = CARD_DEFS[card.name];
  const color = getSuitColor(card.suit);
  return (
    <div className="rounded-lg border border-[#b89452]/35 bg-[#241b12]/90 px-2.5 py-2">
      <div className="flex items-center gap-1.5">
        <span className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-bold ${tagColor}`}>
          {slotKey === 'weapon' && <Swords className="h-2.5 w-2.5" />}
          {slotKey === 'armor' && <Shield className="h-2.5 w-2.5" />}
          <span>{slotLabel}</span>
        </span>
        <span
          className={`font-mono text-xs font-bold ${
            color === 'red' ? 'text-[#ff6a62]' : 'text-[#e3dac8]'
          }`}
        >
          {SUIT_SYMBOL[card.suit]}
          {formatRank(card.rank)}
        </span>
        <span className="font-serif text-sm font-bold text-[#ffe599]">
          {def.labelZh}
        </span>
        {def.attackRange && (
          <span className="ml-auto rounded bg-black/50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#f3d485]">
            范围 {def.attackRange}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-[#f0e3c8]/90">
        {def.descriptionZh}
      </p>
    </div>
  );
};

/**
 * Unified click-to-inspect detail panel for BOTH self and opponent portraits.
 * Shows full general skills, full equipped weapon/armor/+1/-1 horse descriptions,
 * active delayed tricks (including resolving ones), marks, and live combat stats.
 * Pressing Escape closes ONLY this panel without cancelling active game prompts.
 */
export const PlayerDetailModal: React.FC<PlayerDetailModalProps> = ({
  player,
  resolvingJudges = [],
  isSelf,
  distanceFromSelf,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const meta = player.generalId ? getGeneralMeta(player.generalId) : null;
  const theme = getKingdomTheme(player.kingdom);
  const equips = EQUIP_SLOTS.filter((slot) => Boolean(player.equips[slot.key]));

  const existingJudgeIds = new Set(player.judgeZone.map((j) => j.card.id));
  const allJudges: Array<{ item: JudgeCardView; resolving: boolean }> = [
    ...resolvingJudges
      .filter((r) => !existingJudgeIds.has(r.card.id))
      .map((item) => ({ item, resolving: true })),
    ...player.judgeZone.map((item) => ({ item, resolving: false })),
  ];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-3 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="角色详情"
        onClick={(e) => e.stopPropagation()}
        className="sgs-panel flex max-h-[86dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-sgs-gold/30 bg-[#1a130c]/90 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            {player.kingdom && (
              <span className={`shrink-0 rounded border px-1.5 py-0.5 font-serif text-xs font-bold ${theme.badgeBg}`}>
                {KINGDOM_NAME_ZH[player.kingdom]}
              </span>
            )}
            <span className="truncate font-serif text-lg font-extrabold text-[#ffe599]">
              {meta?.nameZh ?? player.nickname}
            </span>
            <span className="truncate text-xs text-sgs-parchment/65">
              {isSelf ? '自己' : player.nickname}
            </span>
            {(player.role === 'duelist_a' || player.role === 'duelist_b') && (
              <span
                className={`shrink-0 rounded-full border px-1.5 py-0.5 font-serif text-[10px] font-bold ${
                  player.role === 'duelist_a'
                    ? 'border-[#ffe699] bg-[#9b2c22] text-[#fff4d1]'
                    : 'border-[#96f0be] bg-[#21613d] text-[#ecfff4]'
                }`}
              >
                {player.role === 'duelist_a' ? '先手' : '后手'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭角色详情"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-sgs-gold/40 bg-white/5 text-[#f3dfb4] transition hover:border-[#ffe599] hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="sgs-scroll flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {/* Stats Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sgs-gold/25 bg-[#19120c]/85 px-3 py-1.5 text-xs">
            <span className="font-mono font-bold text-[#9ff2ab]">
              体力 {Math.max(0, player.hp)}/{player.maxHp}
            </span>
            <span className="text-sgs-gold/40">·</span>
            <span className="text-[#f5e7ca]">
              手牌 {player.handCount}/{player.handLimit}
            </span>
            <span className="text-sgs-gold/40">·</span>
            <span className="text-[#f5e7ca]">攻击范围 {player.attackRange}</span>
            {distanceFromSelf !== null && (
              <>
                <span className="text-sgs-gold/40">·</span>
                <span className="font-semibold text-[#ffe599]">
                  距离 {distanceFromSelf}
                </span>
              </>
            )}
            {player.chained && (
              <span className="ml-auto rounded bg-[#2e1f45] px-1.5 py-0.5 text-[10px] font-bold text-[#dfbfff]">
                连环
              </span>
            )}
            {player.drunk && (
              <span className="rounded bg-[#7a1b2d] px-1.5 py-0.5 text-[10px] font-bold text-[#ffdbe1]">
                酒
              </span>
            )}
            {player.sealedNonLocked && (
              <span className="rounded bg-[#3d2952] px-1.5 py-0.5 text-[10px] font-bold text-[#ebd6ff]">
                封技
              </span>
            )}
          </div>

          {/* Marks / Exiles if present */}
          {(player.marks.length > 0 || player.exiles.some((e) => e.count > 0)) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-sgs-gold/80">标记：</span>
              <SkillMarkBadges marks={player.marks} exiles={player.exiles} />
            </div>
          )}

          {/* General Skills */}
          <section className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-serif text-xs font-bold tracking-wider text-[#f3d485]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>武将技能</span>
            </div>
            {meta && meta.skills.length > 0 ? (
              <div className="space-y-1.5">
                {meta.skills.map((sk) => {
                  const runtime = player.skills.find((s) => s.skillId === sk.id);
                  const sealed = Boolean(runtime?.sealed);
                  const switchTag =
                    runtime?.switchState === 'yang'
                      ? '阳'
                      : runtime?.switchState === 'yin'
                        ? '阴'
                        : null;
                  return (
                    <div
                      key={sk.id}
                      className="rounded-lg border border-[#b89452]/30 bg-[#221911]/85 px-2.5 py-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-serif text-sm font-bold ${
                            sealed ? 'text-purple-300/60 line-through' : 'text-[#ffe599]'
                          }`}
                        >
                          【{sk.nameZh}
                          {switchTag ? `·${switchTag}` : ''}】
                        </span>
                        <span className="rounded bg-sgs-gold/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f3dfb4]">
                          {SKILL_TYPE_LABEL[sk.type] ?? sk.type}
                        </span>
                        {sealed && (
                          <span className="rounded bg-purple-900/80 px-1.5 py-0.5 text-[10px] font-bold text-purple-200">
                            已失效
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#f5ead4]/90">
                        {sk.descriptionZh}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-sgs-gold/15 bg-black/25 px-3 py-2 text-xs text-sgs-parchment/55">
                暂无技能信息
              </div>
            )}
          </section>

          {/* Equipment */}
          <section className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-serif text-xs font-bold tracking-wider text-[#f3d485]">
              <Swords className="h-3.5 w-3.5" />
              <span>当前装备 ({equips.length}/4)</span>
            </div>
            {equips.length > 0 ? (
              <div className="space-y-1.5">
                {equips.map((slot) => (
                  <EquipDetailRow
                    key={slot.key}
                    slotKey={slot.key}
                    slotLabel={slot.label}
                    tagColor={slot.tagColor}
                    card={player.equips[slot.key]!}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-sgs-gold/15 bg-black/25 px-3 py-2 text-xs text-sgs-parchment/55">
                当前未装备任何武器、防具或坐骑
              </div>
            )}
          </section>

          {/* Judgment Zone */}
          {allJudges.length > 0 && (
            <section className="space-y-1.5">
              <div className="font-serif text-xs font-bold tracking-wider text-[#f3d485]">
                判定区 ({allJudges.length})
              </div>
              <div className="space-y-1.5">
                {allJudges.map(({ item, resolving }, idx) => {
                  const def = CARD_DEFS[item.asName];
                  const label = def?.labelZh ?? item.asName;
                  const cardLabel = getCardDisplayName(item.card.name, item.card.element);
                  const color = getSuitColor(item.card.suit);
                  return (
                    <div
                      key={`${item.card.id}_${idx}`}
                      className="rounded-lg border border-[#c980c2]/45 bg-[#291727]/85 px-2.5 py-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-serif text-sm font-bold text-[#ffd2fa]">
                          【{label}】
                        </span>
                        <span
                          className={`font-mono text-xs font-bold ${
                            color === 'red' ? 'text-[#ff6a62]' : 'text-[#e3dac8]'
                          }`}
                        >
                          {SUIT_SYMBOL[item.card.suit]}
                          {formatRank(item.card.rank)} {cardLabel}
                        </span>
                        {resolving && (
                          <span className="ml-auto rounded bg-[#8a5d11] px-1.5 py-0.5 text-[10px] font-bold text-[#ffe699]">
                            判定中
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#f6e3f5]/90">
                        {JUDGE_RULE_ZH[item.asName] ?? def?.descriptionZh ?? '延时锦囊判定牌'}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
