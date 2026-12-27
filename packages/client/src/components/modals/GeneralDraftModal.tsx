import React, { useEffect, useMemo, useState } from 'react';
import {
  ALL_GENERAL_METAS,
  KINGDOM_NAME_ZH,
  getGeneralMeta,
  type ChooseGeneralRequest,
  type GeneralGroup,
  type GeneralId,
  type Kingdom,
  type RoleId,
} from '@sgs/shared';
import { Check, Crown, Sparkles } from 'lucide-react';
import { sfxSynth } from '../../assets/sfxSynth';
import { GeneralPortrait } from '../common/GeneralPortrait';
import { HpMagatamas } from '../common/HpMagatamas';
import { getKingdomTheme } from '../common/kingdomTheme';

interface GeneralDraftModalProps {
  request: ChooseGeneralRequest;
  selfRole?: RoleId;
  deadlineMs: number | null;
  totalMs: number | null;
  selectedGeneralId: GeneralId | null;
  onSelect: (generalId: GeneralId) => void;
  onConfirm: (generalId: GeneralId) => void;
}

const KINGDOM_FILTERS: Array<{ key: 'all' | Kingdom; label: string }> = [
  { key: 'all', label: '全势力' },
  { key: 'shen', label: '神' },
  { key: 'wei', label: '魏' },
  { key: 'shu', label: '蜀' },
  { key: 'wu', label: '吴' },
  { key: 'qun', label: '群' },
];

const GROUP_FILTERS: Array<{ key: 'all' | GeneralGroup; label: string }> = [
  { key: 'all', label: '全部武将' },
  { key: 'star', label: '高爆明星' },
  { key: 'classic', label: '界 / SP' },
];

export const GeneralDraftModal: React.FC<GeneralDraftModalProps> = ({
  request,
  selfRole,
  deadlineMs,
  totalMs,
  selectedGeneralId,
  onSelect,
  onConfirm,
}) => {
  const [groupFilter, setGroupFilter] = useState<'all' | GeneralGroup>('all');
  const [kingdomFilter, setKingdomFilter] = useState<'all' | Kingdom>('all');
  const [remainingMs, setRemainingMs] = useState(request.timeoutMs);

  useEffect(() => {
    if (!deadlineMs) return;
    const tick = () => setRemainingMs(Math.max(0, deadlineMs - Date.now()));
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [deadlineMs]);

  const pickedSet = useMemo(
    () => new Set(request.alreadyPickedByOthers ?? []),
    [request.alreadyPickedByOthers]
  );

  const candidateMetas = useMemo(() => {
    const ids =
      request.candidateGeneralIds.length > 0
        ? request.candidateGeneralIds
        : ALL_GENERAL_METAS.map((g) => g.id);
    return ids.map((id) => getGeneralMeta(id)).filter(Boolean);
  }, [request.candidateGeneralIds]);

  const filteredMetas = useMemo(() => {
    if (request.draftMode === 'random5') return candidateMetas;
    return candidateMetas.filter((g) => {
      if (groupFilter !== 'all' && g.group !== groupFilter) return false;
      if (kingdomFilter !== 'all' && g.kingdom !== kingdomFilter) return false;
      return true;
    });
  }, [candidateMetas, groupFilter, kingdomFilter, request.draftMode]);

  const activeGeneralId =
    selectedGeneralId ??
    candidateMetas.find((g) => !pickedSet.has(g.id))?.id ??
    candidateMetas[0]?.id ??
    null;

  const activeMeta = activeGeneralId ? getGeneralMeta(activeGeneralId) : null;
  const activePickedByOther = Boolean(activeGeneralId && pickedSet.has(activeGeneralId));
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const ratio =
    totalMs && totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 sm:p-4 backdrop-blur-sm">
      <div className="sgs-panel flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-sgs-gold/30 bg-[#18130e]/95 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <Crown className="h-5 w-5 text-sgs-gold-bright" />
            <div>
              <h2 className="font-serif text-base sm:text-lg font-bold tracking-wider text-sgs-gold-bright">
                {request.draftMode === 'random5' ? '点将台 · 随机五选一' : '点将台 · 自由点将'}
              </h2>
              <p className="text-[11px] text-sgs-parchment/70">{request.promptText}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {request.alreadyPickedByOthers &&
              request.alreadyPickedByOthers.length > 0 && (
                <span
                  title={request.alreadyPickedByOthers
                    .map((gid) => {
                      const m = getGeneralMeta(gid);
                      return `${m.nameZh}：${m.skills.map((s) => `【${s.nameZh}】${s.descriptionZh}`).join(' ')}`;
                    })
                    .join('\n')}
                  className="inline-flex items-center gap-1 rounded-full border border-[#e6c87a]/70 bg-[#261b12]/95 px-2.5 py-1 text-xs font-semibold text-[#ffe599]"
                >
                  对手已选：
                  {request.alreadyPickedByOthers
                    .map((gid) => getGeneralMeta(gid).nameZh)
                    .join('、')}
                </span>
              )}
            {selfRole === 'duelist_a' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#ffe28a] bg-gradient-to-b from-[#a82924] to-[#691412] px-3 py-1 font-serif text-xs font-extrabold text-[#fff2cc] shadow-gold-glow">
                本局先手 · 起手 4 张
              </span>
            )}
            {selfRole === 'duelist_b' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#84e3ad] bg-gradient-to-b from-[#1e6646] to-[#13422c] px-3 py-1 font-serif text-xs font-extrabold text-[#e8fff2] shadow">
                本局后手 · 起手 5 张 (+1 补偿)
              </span>
            )}
            <span
              className={`rounded-md border px-2.5 py-1 font-mono text-sm font-bold ${
                secondsLeft <= 5
                  ? 'border-sgs-crimson bg-sgs-crimson/20 text-[#ff867e]'
                  : 'border-sgs-gold/50 bg-black/40 text-sgs-gold-bright'
              }`}
            >
              {secondsLeft}s
            </span>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="h-1 w-full bg-black/60">
          <div
            style={{ width: `${ratio * 100}%` }}
            className="h-full bg-gradient-to-r from-sgs-gold to-sgs-gold-bright transition-[width] duration-100"
          />
        </div>

        {/* Free-pick Filters */}
        {request.draftMode === 'free_pick' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sgs-gold/20 bg-[#14100c]/85 px-4 py-2">
            <div className="flex items-center gap-1.5">
              {GROUP_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    setGroupFilter(f.key);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    groupFilter === f.key
                      ? 'border-sgs-gold-bright bg-sgs-gold/20 text-sgs-gold-bright'
                      : 'border-sgs-border/50 bg-[#1c1611] text-sgs-parchment/70 hover:border-sgs-gold/50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              {KINGDOM_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    setKingdomFilter(f.key);
                  }}
                  className={`rounded-md border px-2 py-1 text-xs font-serif transition ${
                    kingdomFilter === f.key
                      ? 'border-sgs-gold-bright bg-sgs-gold/25 font-bold text-sgs-gold-bright'
                      : 'border-sgs-border/40 bg-[#1c1611] text-sgs-parchment/70 hover:border-sgs-gold/40'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Main Content: Cards + Right/Bottom Skill Detail */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden">
          {/* General Cards Grid */}
          <div className="sgs-scroll flex-1 overflow-y-auto p-3 sm:p-4">
            <div
              className={
                request.draftMode === 'random5'
                  ? 'grid grid-cols-3 sm:grid-cols-5 gap-2.5 sm:gap-3'
                  : 'grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2.5'
              }
            >
              {filteredMetas.map((meta) => {
                const isSelected = activeGeneralId === meta.id;
                const isTaken = pickedSet.has(meta.id);
                const theme = getKingdomTheme(meta.kingdom);
                const startHp = meta.initialHp ?? meta.maxHp;

                return (
                  <button
                    key={meta.id}
                    type="button"
                    disabled={isTaken}
                    onClick={() => {
                      sfxSynth.play('ui_click');
                      onSelect(meta.id);
                    }}
                    onDoubleClick={() => {
                      if (!isTaken) {
                        sfxSynth.play('skill');
                        onConfirm(meta.id);
                      }
                    }}
                    className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition ${
                      isTaken
                        ? 'cursor-not-allowed border-sgs-border/30 opacity-40 grayscale'
                        : isSelected
                          ? 'scale-[1.02] border-2 border-sgs-gold-bright shadow-gold-strong ring-2 ring-sgs-gold-bright/50'
                          : 'border-sgs-border/70 hover:-translate-y-0.5 hover:border-sgs-gold'
                    } ${theme.isGod && !isTaken ? 'p-[1.5px] shen-border-shimmer' : ''}`}
                  >
                    <div className="flex h-full w-full flex-col overflow-hidden rounded-[10px] bg-[#191410]">
                      <div
                        className={`relative w-full ${
                          request.draftMode === 'random5' ? 'h-36 sm:h-48' : 'h-28 sm:h-32'
                        }`}
                      >
                        <GeneralPortrait
                          generalId={meta.id}
                          kingdom={meta.kingdom}
                          compact={request.draftMode === 'free_pick'}
                          showTitle={request.draftMode === 'random5'}
                          shoushaOverlay
                          className="h-full w-full"
                        />
                        {isTaken && (
                          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 font-serif text-xs font-bold text-sgs-parchment">
                            已被选
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1 border-t border-sgs-gold/25 bg-[#14100c] px-2 py-1.5">
                        <HpMagatamas hp={startHp} maxHp={meta.maxHp} size="sm" />
                        <span className="truncate text-[10px] text-sgs-gold/80">
                          {meta.skills.map((s) => s.nameZh).join('·')}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Skill Preview & Confirm Panel */}
          <div className="flex w-full md:w-[300px] lg:w-[330px] shrink-0 flex-col justify-between border-t md:border-l md:border-t-0 border-sgs-gold/25 bg-[#15110d]/95 p-3.5 sm:p-4">
            {activeMeta ? (
              <div className="sgs-scroll flex-1 space-y-3 overflow-y-auto pr-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-serif text-xs font-bold ${
                          getKingdomTheme(activeMeta.kingdom).badgeBg
                        }`}
                      >
                        {KINGDOM_NAME_ZH[activeMeta.kingdom]}
                      </span>
                      <h3 className="font-serif text-xl font-bold text-sgs-gold-bright">
                        {activeMeta.nameZh}
                      </h3>
                    </div>
                    <p className="mt-0.5 text-xs text-sgs-parchment/65">
                      {activeMeta.titleZh} ·{' '}
                      {activeMeta.group === 'star' ? '高爆明星组' : '核心界/SP组'}
                    </p>
                  </div>
                  <div className="flex flex-col items-end">
                    <HpMagatamas
                      hp={activeMeta.initialHp ?? activeMeta.maxHp}
                      maxHp={activeMeta.maxHp}
                      size="md"
                    />
                    {activeMeta.initialHp && activeMeta.initialHp !== activeMeta.maxHp && (
                      <span className="mt-0.5 text-[10px] text-sgs-gold/75">
                        初始 {activeMeta.initialHp}/{activeMeta.maxHp} 体力
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  {activeMeta.skills.map((skill) => (
                    <div
                      key={skill.id}
                      className="rounded-lg border border-sgs-gold/25 bg-[#1e1712]/90 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1 font-serif text-sm font-bold text-sgs-gold-bright">
                          <Sparkles className="h-3.5 w-3.5 text-sgs-gold" />
                          {skill.nameZh}
                        </span>
                        <span className="rounded bg-black/45 px-1.5 py-0.5 text-[10px] text-sgs-parchment/70">
                          {skill.locked
                            ? '锁定技'
                            : skill.type === 'viewAs'
                              ? '转化技'
                              : skill.type === 'active'
                                ? '主动技'
                                : '触发技'}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-sgs-parchment/85">
                        {skill.descriptionZh}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-sgs-parchment/50">
                点击武将查看技能详情
              </div>
            )}

            <button
              type="button"
              disabled={!activeMeta || activePickedByOther}
              onClick={() => {
                if (activeMeta && !activePickedByOther) {
                  sfxSynth.play('skill');
                  onConfirm(activeMeta.id);
                }
              }}
              className={`mt-3 flex w-full items-center justify-center gap-2 rounded-lg border py-2.5 font-serif text-base font-bold tracking-widest transition ${
                activeMeta && !activePickedByOther
                  ? 'border-sgs-gold-bright bg-gradient-to-b from-[#d8af57] to-[#9b7329] text-[#1a120a] shadow-gold-glow hover:brightness-110 active:scale-[0.99]'
                  : 'cursor-not-allowed border-sgs-border/40 bg-[#231d17] text-sgs-parchment/35'
              }`}
            >
              <Check className="h-4 w-4" />
              <span>
                {activeMeta ? `确认出战 · ${activeMeta.nameZh}` : '请选择武将'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
