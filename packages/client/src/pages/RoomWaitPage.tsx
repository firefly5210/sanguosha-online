import React, { useState } from 'react';
import type { DraftMode, RoomState, TurnOrderMode } from '@sgs/shared';
import {
  Bot,
  Check,
  Copy,
  Crown,
  LogOut,
  Play,
  Settings2,
  Trash2,
  User,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { sfxSynth } from '../assets/sfxSynth';
import { wsClient } from '../net/wsClient';
import { useGameStore } from '../store/useGameStore';

interface RoomWaitPageProps {
  room: RoomState;
}

const TIMEOUT_OPTIONS = [15, 20, 30, 45];
const MULLIGAN_OPTIONS = [0, 1, 2, 3, 4, 5];

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export const RoomWaitPage: React.FC<RoomWaitPageProps> = ({ room }) => {
  const session = useGameStore((s) => s.session);
  const pushToast = useGameStore((s) => s.pushToast);
  const [copied, setCopied] = useState(false);

  const selfPlayerId = session.playerId;
  const isHost = Boolean(selfPlayerId && room.hostPlayerId === selfPlayerId);
  const selfSeat = room.seats.find((s) => s.playerId === selfPlayerId) ?? null;

  const occupiedCount = room.seats.filter((s) => s.status !== 'empty').length;
  const canStart = isHost && occupiedCount >= 2;

  const copyInviteLink = async () => {
    const inviteUrl = `${window.location.origin}/?room=${room.roomId}`;
    const ok = await copyTextToClipboard(inviteUrl);
    if (ok) {
      setCopied(true);
      pushToast(`已复制邀请链接（房间 ${room.roomId}）`, 'success');
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      window.prompt('浏览器限制自动复制，请手动复制邀请链接：', inviteUrl);
      pushToast(`邀请链接：${inviteUrl}`, 'info');
    }
    sfxSynth.play('ui_click');
  };

  const setDraftMode = (draftMode: DraftMode) => {
    if (!isHost) return;
    sfxSynth.play('ui_click');
    wsClient.updateRoomConfig({ draftMode });
  };

  const setMulliganCount = (mulliganCount: number) => {
    if (!isHost) return;
    sfxSynth.play('ui_click');
    wsClient.updateRoomConfig({ mulliganCount });
  };

  const setTurnTimeoutSec = (turnTimeoutSec: number) => {
    if (!isHost) return;
    sfxSynth.play('ui_click');
    wsClient.updateRoomConfig({ turnTimeoutSec });
  };

  const setTurnOrderMode = (turnOrderMode: TurnOrderMode) => {
    if (!isHost) return;
    sfxSynth.play('ui_click');
    wsClient.updateRoomConfig({ turnOrderMode });
  };

  return (
    <div className="sgs-lobby-surface sgs-scroll h-[100dvh] w-[100dvw] overflow-y-auto px-4 py-5 sm:py-8">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {/* Top Bar: Room Code + Invite Link + Leave */}
        <div className="sgs-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <div className="text-[11px] text-sgs-parchment/60">军争 1v1 备战室</div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-sgs-gold">房间号</span>
                <span className="font-mono text-2xl font-extrabold tracking-[0.22em] text-sgs-gold-bright">
                  {room.roomId}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={copyInviteLink}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sgs-gold/65 bg-[#291f15] px-3 py-1.5 text-xs font-semibold text-sgs-gold-bright transition hover:border-sgs-gold-bright hover:bg-[#36291b] active:scale-95"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-sgs-jade" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? '已复制链接' : '复制邀请链接'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              sfxSynth.play('ui_click');
              wsClient.leaveRoom();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sgs-border bg-[#211812] px-3.5 py-1.5 text-xs font-medium text-sgs-parchment/85 transition hover:border-sgs-crimson hover:text-[#ff9c96]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>离开房间</span>
          </button>
        </div>

        {/* Main 2-column grid: Seats Roster + Room Config */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          {/* Seat Roster */}
          <div className="sgs-panel flex flex-col gap-3 rounded-2xl p-4 sm:p-5 md:col-span-3">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-base font-bold tracking-wider text-sgs-gold-bright">
                席位列表 ({occupiedCount}/{room.config.maxPlayers})
              </h2>
              <span className="text-xs text-sgs-parchment/60">
                满 2 人即可开战
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {room.seats.map((seat) => {
                const isSelf = Boolean(selfPlayerId && seat.playerId === selfPlayerId);
                return (
                  <div
                    key={seat.seatIndex}
                    className={`flex flex-col justify-between rounded-xl border p-3.5 transition ${
                      seat.status === 'empty'
                        ? 'border-dashed border-sgs-border/60 bg-[#14100c]/70'
                        : isSelf
                          ? 'border-sgs-gold-bright bg-[#261d14] shadow-gold-glow'
                          : 'border-sgs-gold/40 bg-[#1d1610]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                            seat.status === 'ai'
                              ? 'border-sgs-gold/50 bg-[#2d2115] text-sgs-gold-bright'
                              : seat.status === 'human'
                                ? 'border-sgs-jade/50 bg-[#172b20] text-[#7be0a9]'
                                : 'border-sgs-border/40 bg-[#120e0b] text-sgs-parchment/30'
                          }`}
                        >
                          {seat.status === 'ai' ? (
                            <Bot className="h-5 w-5" />
                          ) : (
                            <User className="h-5 w-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-serif text-sm font-bold text-sgs-parchment">
                              {seat.status === 'empty'
                                ? `空位 ${seat.seatIndex + 1}`
                                : seat.nickname ?? `玩家 ${seat.seatIndex + 1}`}
                            </span>
                            {seat.isHost && (
                              <Crown className="h-3.5 w-3.5 shrink-0 text-sgs-gold-bright" />
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-sgs-parchment/60">
                            <span>
                              {seat.status === 'empty'
                                ? '等待入座'
                                : seat.isAi
                                  ? '规则 AI 陪练'
                                  : isSelf
                                    ? '你自己'
                                    : '联机玩家'}
                            </span>
                            {seat.status === 'human' && !seat.connected && (
                              <span className="inline-flex items-center gap-0.5 text-[#ff867e]">
                                <WifiOff className="h-3 w-3" /> 断线
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {seat.status !== 'empty' && (
                        <div className="flex items-center gap-1">
                          {(room.config.turnOrderMode ?? 'random') === 'host_first' && (
                            <span
                              className={`rounded border px-1.5 py-0.5 font-serif text-[10px] font-bold ${
                                seat.isHost
                                  ? 'border-[#ffe28a]/80 bg-[#8a231e]/85 text-[#fff2cc]'
                                  : 'border-[#72d99a]/60 bg-[#18452c]/80 text-[#c9ffdf]'
                              }`}
                            >
                              {seat.isHost ? '先手' : '后手'}
                            </span>
                          )}
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              seat.isHost || seat.isAi || seat.ready
                                ? 'bg-sgs-jade/25 text-[#85ebb4] border border-sgs-jade/50'
                                : 'bg-white/5 text-sgs-parchment/55 border border-white/10'
                            }`}
                          >
                            {seat.isHost ? '房主' : seat.isAi || seat.ready ? '已就绪' : '未准备'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Host AI Add / Remove Controls */}
                    {isHost && seat.status === 'empty' && (
                      <button
                        type="button"
                        onClick={() => {
                          sfxSynth.play('ui_click');
                          wsClient.addAi(seat.seatIndex);
                        }}
                        className="mt-3 flex items-center justify-center gap-1.5 rounded-lg border border-sgs-gold/50 bg-[#251c13] py-1.5 text-xs font-semibold text-sgs-gold-bright transition hover:border-sgs-gold-bright hover:bg-[#33261a]"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>添加 AI 对手</span>
                      </button>
                    )}

                    {isHost && seat.status === 'ai' && (
                      <button
                        type="button"
                        onClick={() => {
                          sfxSynth.play('ui_click');
                          wsClient.removeAi(seat.seatIndex);
                        }}
                        className="mt-3 flex items-center justify-center gap-1.5 rounded-lg border border-sgs-crimson/50 bg-[#291413] py-1.5 text-xs font-semibold text-[#ff9f99] transition hover:border-sgs-crimson hover:bg-[#3b1918]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>移除 AI</span>
                      </button>
                    )}

                    {isHost &&
                      seat.status === 'human' &&
                      !seat.connected &&
                      !seat.isHost && (
                        <button
                          type="button"
                          onClick={() => {
                            sfxSynth.play('ui_click');
                            wsClient.kickSeat(seat.seatIndex);
                          }}
                          className="mt-3 flex items-center justify-center gap-1.5 rounded-lg border border-sgs-crimson/50 bg-[#291413] py-1.5 text-xs font-semibold text-[#ff9f99] transition hover:border-sgs-crimson hover:bg-[#3b1918]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>移除离线玩家</span>
                        </button>
                      )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Room Settings Panel */}
          <div className="sgs-panel flex flex-col justify-between gap-4 rounded-2xl p-4 sm:p-5 md:col-span-2">
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-sgs-gold-bright" />
                <h2 className="font-serif text-base font-bold tracking-wider text-sgs-gold-bright">
                  对局规则设置
                </h2>
                {!isHost && (
                  <span className="ml-auto text-[10px] text-sgs-parchment/50">
                    仅房主可调整
                  </span>
                )}
              </div>

              {/* Turn Order Mode */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-sgs-parchment/80">
                  <span>先后手分配</span>
                  <span className="text-[11px] text-sgs-gold/85">
                    {(room.config.turnOrderMode ?? 'random') === 'host_first'
                      ? '房主固定先手(4牌)'
                      : '每局随机抽签'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'random', label: '每局随机（推荐）' },
                      { id: 'host_first', label: '房主固定先手' },
                    ] as const
                  ).map((opt) => {
                    const active = (room.config.turnOrderMode ?? 'random') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!isHost}
                        onClick={() => setTurnOrderMode(opt.id)}
                        className={`rounded-lg border py-2 text-xs font-semibold transition ${
                          active
                            ? 'border-sgs-gold-bright bg-sgs-gold/25 text-sgs-gold-bright shadow-gold-glow'
                            : 'border-sgs-border/50 bg-[#17120e] text-sgs-parchment/65 hover:border-sgs-gold/50'
                        } ${!isHost ? 'cursor-default' : 'cursor-pointer active:scale-[0.98]'}`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Draft Mode */}
              <div>
                <div className="mb-1.5 text-xs font-medium text-sgs-parchment/80">
                  选将方式
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'random5', label: '随机 5 选 1' },
                      { id: 'free_pick', label: '自由点将' },
                    ] as const
                  ).map((opt) => {
                    const active = room.config.draftMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!isHost}
                        onClick={() => setDraftMode(opt.id)}
                        className={`rounded-lg border py-2 text-xs font-semibold transition ${
                          active
                            ? 'border-sgs-gold-bright bg-sgs-gold/25 text-sgs-gold-bright'
                            : 'border-sgs-border/50 bg-[#17120e] text-sgs-parchment/65 hover:border-sgs-gold/50'
                        } ${!isHost ? 'cursor-default' : ''}`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Opening Mulligan Count */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-sgs-parchment/80">
                  <span>开局免费手气卡</span>
                  <span className="font-mono text-sgs-gold-bright">
                    {room.config.mulliganCount} 次
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {MULLIGAN_OPTIONS.map((cnt) => {
                    const active = room.config.mulliganCount === cnt;
                    return (
                      <button
                        key={cnt}
                        type="button"
                        disabled={!isHost}
                        onClick={() => setMulliganCount(cnt)}
                        className={`rounded-md border py-1.5 font-mono text-xs font-bold transition ${
                          active
                            ? 'border-sgs-gold-bright bg-sgs-gold/25 text-sgs-gold-bright'
                            : 'border-sgs-border/50 bg-[#17120e] text-sgs-parchment/65 hover:border-sgs-gold/50'
                        } ${!isHost ? 'cursor-default' : ''}`}
                      >
                        {cnt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Turn Timeout */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-sgs-parchment/80">
                  <span>回合操作倒计时</span>
                  <span className="font-mono text-sgs-gold-bright">
                    {room.config.turnTimeoutSec}s
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {TIMEOUT_OPTIONS.map((sec) => {
                    const active = room.config.turnTimeoutSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        disabled={!isHost}
                        onClick={() => setTurnTimeoutSec(sec)}
                        className={`rounded-md border py-1.5 font-mono text-xs font-bold transition ${
                          active
                            ? 'border-sgs-gold-bright bg-sgs-gold/25 text-sgs-gold-bright'
                            : 'border-sgs-border/50 bg-[#17120e] text-sgs-parchment/65 hover:border-sgs-gold/50'
                        } ${!isHost ? 'cursor-default' : ''}`}
                      >
                        {sec}s
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Start / Ready CTA */}
            <div className="pt-2 border-t border-sgs-gold/20">
              {isHost ? (
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={() => {
                    sfxSynth.play('skill');
                    wsClient.startGame();
                  }}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border-2 py-3 font-serif text-base font-extrabold tracking-[0.2em] transition ${
                    canStart
                      ? 'border-sgs-gold-bright bg-gradient-to-b from-[#d8af57] to-[#9b7329] text-[#1a120a] shadow-gold-strong hover:brightness-110 active:scale-[0.98]'
                      : 'cursor-not-allowed border-sgs-border/40 bg-[#221b15] text-sgs-parchment/35'
                  }`}
                >
                  <Play className="h-5 w-5 fill-current" />
                  <span>{canStart ? '开始对局' : '请等待对手或添加 AI'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    wsClient.setReady(!selfSeat?.ready);
                  }}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border-2 py-3 font-serif text-base font-bold tracking-wider transition ${
                    selfSeat?.ready
                      ? 'border-sgs-gold/60 bg-[#261e16] text-sgs-gold-bright'
                      : 'border-sgs-jade bg-gradient-to-b from-[#2f8f5b] to-[#1f623e] text-[#ebfff4] shadow'
                  }`}
                >
                  <Check className="h-5 w-5" />
                  <span>{selfSeat?.ready ? '已就绪 · 等待房主开局' : '点击准备'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
