import React, { useEffect, useState } from 'react';
import { ALL_GENERAL_METAS, KINGDOM_NAME_ZH } from '@sgs/shared';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  DoorOpen,
  FolderOpen,
  PlusCircle,
  Sparkles,
  Swords,
  User,
} from 'lucide-react';
import { sfxSynth } from '../assets/sfxSynth';
import { GeneralPortrait } from '../components/common/GeneralPortrait';
import { getKingdomTheme } from '../components/common/kingdomTheme';
import { wsClient } from '../net/wsClient';
import { useGameStore } from '../store/useGameStore';

export const HomePage: React.FC = () => {
  const session = useGameStore((s) => s.session);
  const inviteRoomCode = useGameStore((s) => s.inviteRoomCode);
  const clearInviteRoomCode = useGameStore((s) => s.clearInviteRoomCode);
  const connectionStatus = useGameStore((s) => s.connectionStatus);

  const [nickname, setNickname] = useState(session.nickname);
  const [roomCode, setRoomCode] = useState(inviteRoomCode ?? '');
  const [rosterOpen, setRosterOpen] = useState(false);
  const [rosterTab, setRosterTab] = useState<'star' | 'classic'>('star');

  useEffect(() => {
    if (inviteRoomCode) {
      setRoomCode(inviteRoomCode);
    }
  }, [inviteRoomCode]);

  const isConnected = connectionStatus === 'connected';
  const starGenerals = ALL_GENERAL_METAS.filter((g) => g.group === 'star');
  const classicGenerals = ALL_GENERAL_METAS.filter((g) => g.group === 'classic');
  const shownGenerals = rosterTab === 'star' ? starGenerals : classicGenerals;

  const handleSoloAi = () => {
    sfxSynth.play('skill');
    wsClient.createRoom(nickname, true);
  };

  const handleCreateRoom = () => {
    sfxSynth.play('ui_click');
    wsClient.createRoom(nickname, false);
  };

  const handleJoinRoom = (e?: React.FormEvent) => {
    e?.preventDefault();
    sfxSynth.play('ui_click');
    clearInviteRoomCode();
    wsClient.joinRoom(roomCode, nickname);
  };

  return (
    <div className="sgs-lobby-surface sgs-scroll h-[100dvh] w-[100dvw] overflow-y-auto px-4 py-6 sm:py-10">
      <div className="mx-auto flex w-full max-w-4xl flex-col items-center">
        {/* Atmospheric Shousha Bronze-Gold Title Emblem */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-xl border-2 border-[#f3d485] bg-gradient-to-b from-[#99211d] via-[#6e1613] to-[#3b0c0b] font-serif text-4xl font-black text-[#ffe699] shadow-[0_0_24px_rgba(243,212,133,0.4)]">
            殺
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-extrabold tracking-[0.22em] text-[#ffe599] drop-shadow-[0_3px_14px_rgba(0,0,0,0.9)]">
            在线联机三国杀
          </h1>
          <p className="mt-2 flex flex-wrap items-center justify-center gap-2 rounded-full border border-[#c8a253]/45 bg-[#1b140d]/78 px-4 py-1 text-xs sm:text-sm text-[#f5e7ca] backdrop-blur-sm">
            <span>军争完整牌堆</span>
            <span className="text-[#f0cc75]/60">·</span>
            <span>十八手杀高爆明星将</span>
            <span className="text-[#f0cc75]/60">·</span>
            <span>手杀原生横屏牌桌</span>
          </p>
        </div>

        {/* Invite URL Highlight Banner */}
        {inviteRoomCode && (
          <div className="mb-4 flex w-full max-w-xl flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-sgs-gold-bright bg-gradient-to-r from-[#312314]/95 to-[#21180f]/95 px-4 py-3 shadow-gold-glow">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-5 w-5 text-sgs-gold-bright" />
              <div>
                <div className="font-serif text-sm font-bold text-sgs-gold-bright">
                  已收到好友邀战 · 房间号 {inviteRoomCode}
                </div>
                <div className="text-xs text-sgs-parchment/75">
                  确认昵称后点击右侧按钮一键入座
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleJoinRoom()}
              className="rounded-lg border border-sgs-gold-bright bg-gradient-to-b from-[#d8af57] to-[#9b7329] px-4 py-1.5 font-serif text-sm font-bold text-[#1a120a] shadow hover:brightness-110 active:scale-95"
            >
              立即加入
            </button>
          </div>
        )}

        {/* Main Action Card */}
        <div className="sgs-panel w-full max-w-xl rounded-2xl p-5 sm:p-6">
          {/* Nickname Input */}
          <div className="mb-5">
            <label
              htmlFor="sgs-nickname"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-sgs-gold"
            >
              <User className="h-3.5 w-3.5" />
              <span>主公名号</span>
            </label>
            <input
              id="sgs-nickname"
              type="text"
              maxLength={14}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="输入你的昵称"
              className="w-full rounded-lg border border-sgs-gold/45 bg-[#120e0b] px-3.5 py-2.5 text-sm text-sgs-parchment placeholder-sgs-parchment/35 outline-none transition focus:border-sgs-gold-bright focus:shadow-gold-glow"
            />
          </div>

          {/* Primary Buttons: Solo VS AI + Create Room */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleSoloAi}
              className="group flex items-center justify-center gap-2.5 rounded-xl border-2 border-sgs-gold-bright bg-gradient-to-b from-[#a82924] via-[#891e1a] to-[#5e1311] px-4 py-3.5 text-[#fff4dd] shadow-crimson-glow transition hover:brightness-110 active:scale-[0.98]"
            >
              <Bot className="h-5 w-5 text-sgs-gold-bright transition-transform group-hover:scale-110" />
              <div className="text-left">
                <div className="font-serif text-base font-bold tracking-wider">
                  单人练手 (VS AI)
                </div>
                <div className="text-[11px] text-[#ffd9ce]/85">
                  一键配齐 AI 对手，即刻开局
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleCreateRoom}
              className="group flex items-center justify-center gap-2.5 rounded-xl border border-sgs-gold/80 bg-gradient-to-b from-[#3b2c1a] to-[#23190f] px-4 py-3.5 text-sgs-gold-bright shadow-gold-glow transition hover:border-sgs-gold-bright hover:brightness-110 active:scale-[0.98]"
            >
              <PlusCircle className="h-5 w-5 transition-transform group-hover:scale-110" />
              <div className="text-left">
                <div className="font-serif text-base font-bold tracking-wider">
                  创建房间
                </div>
                <div className="text-[11px] text-sgs-parchment/70">
                  生成房间号与好友联机对决
                </div>
              </div>
            </button>
          </div>

          {/* Divider */}
          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-sgs-gold/20" />
            <span className="text-[11px] text-sgs-parchment/45">或输入房间号加入</span>
            <div className="h-px flex-1 bg-sgs-gold/20" />
          </div>

          {/* Join by Room Code */}
          <form onSubmit={handleJoinRoom} className="flex items-stretch gap-2.5">
            <input
              type="text"
              maxLength={8}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="输入 4~6 位房间号（如 ABCD）"
              className="flex-1 rounded-lg border border-sgs-border/80 bg-[#120e0b] px-3.5 py-2.5 font-mono text-sm uppercase tracking-widest text-sgs-gold-bright placeholder-sgs-parchment/30 outline-none transition focus:border-sgs-gold-bright"
            />
            <button
              type="submit"
              disabled={!roomCode.trim()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-5 py-2.5 font-serif text-sm font-bold transition ${
                roomCode.trim()
                  ? 'border-sgs-gold bg-[#2d2217] text-sgs-gold-bright hover:border-sgs-gold-bright hover:bg-[#3a2c1d] active:scale-95'
                  : 'cursor-not-allowed border-sgs-border/40 bg-[#1c1611] text-sgs-parchment/35'
              }`}
            >
              <DoorOpen className="h-4 w-4" />
              <span>加入房间</span>
            </button>
          </form>

          {!isConnected && (
            <p className="mt-3 text-center text-[11px] text-sgs-amber">
              正在连接对局服务器… 点击操作将在连线后自动发送
            </p>
          )}
        </div>

        {/* Collapsible 18 Generals Roster & Custom Asset Guide */}
        <div className="mt-5 w-full max-w-4xl">
          <button
            type="button"
            onClick={() => {
              sfxSynth.play('ui_click');
              setRosterOpen((o) => !o);
            }}
            className="flex w-full items-center justify-between rounded-xl border border-sgs-gold/35 bg-[#18130e]/90 px-4 py-3 text-left transition hover:border-sgs-gold/70"
          >
            <div className="flex items-center gap-2">
              <Swords className="h-4 w-4 text-sgs-gold-bright" />
              <span className="font-serif text-sm font-bold text-sgs-gold-bright">
                V1 首发 18 名武将图鉴 & 自定义立绘/语音指南
              </span>
            </div>
            {rosterOpen ? (
              <ChevronUp className="h-4 w-4 text-sgs-gold" />
            ) : (
              <ChevronDown className="h-4 w-4 text-sgs-gold" />
            )}
          </button>

          {rosterOpen && (
            <div className="sgs-panel mt-2 rounded-xl p-4">
              {/* Group Switcher */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRosterTab('star')}
                    className={`rounded-md border px-3 py-1 text-xs font-semibold transition ${
                      rosterTab === 'star'
                        ? 'border-sgs-gold-bright bg-sgs-gold/25 text-sgs-gold-bright'
                        : 'border-sgs-border/50 bg-[#1a140f] text-sgs-parchment/70'
                    }`}
                  >
                    高爆明星组 ({starGenerals.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRosterTab('classic')}
                    className={`rounded-md border px-3 py-1 text-xs font-semibold transition ${
                      rosterTab === 'classic'
                        ? 'border-sgs-gold-bright bg-sgs-gold/25 text-sgs-gold-bright'
                        : 'border-sgs-border/50 bg-[#1a140f] text-sgs-parchment/70'
                    }`}
                  >
                    核心界 / SP 组 ({classicGenerals.length})
                  </button>
                </div>
                <span className="text-[11px] text-sgs-parchment/55">
                  支持随机 5 选 1 与自由点将模式
                </span>
              </div>

              {/* Roster Grid with Shousha Portrait Thumbnails */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {shownGenerals.map((g) => {
                  const theme = getKingdomTheme(g.kingdom);
                  return (
                    <div
                      key={g.id}
                      className="flex gap-2.5 rounded-lg border border-sgs-gold/30 bg-[#18120d]/92 p-2.5"
                    >
                      <div className="h-24 w-[70px] shrink-0 overflow-hidden rounded-md border border-[#b89452]/75">
                        <GeneralPortrait
                          generalId={g.id}
                          kingdom={g.kingdom}
                          compact
                          shoushaOverlay
                          className="h-full w-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1 min-w-0">
                            <span
                              className={`rounded border px-1 py-0.5 font-serif text-[10px] font-bold ${theme.badgeBg}`}
                            >
                              {KINGDOM_NAME_ZH[g.kingdom]}
                            </span>
                            <span className="truncate font-serif text-sm font-bold text-[#ffe599]">
                              {g.nameZh}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-[#83eb9f]">
                            {g.initialHp ? `${g.initialHp}/${g.maxHp}` : `${g.maxHp}`}血
                          </span>
                        </div>
                        <div className="mt-1 space-y-1">
                          {g.skills.map((s) => (
                            <p
                              key={s.id}
                              className="text-[11px] leading-snug text-sgs-parchment/80"
                            >
                              <strong className="font-serif text-[#f3d485]">
                                【{s.nameZh}】
                              </strong>
                              {s.descriptionZh}
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Custom Asset Path Tip */}
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-sgs-gold/25 bg-[#120e0b] p-3 text-xs text-sgs-parchment/80">
                <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-sgs-gold" />
                <div className="space-y-1">
                  <div className="font-semibold text-sgs-gold-bright">
                    本地原皮立绘 / 卡牌图 / 配音热替换（支持无名杀一键导入）
                  </div>
                  <p className="text-[11px] leading-relaxed text-sgs-parchment/75">
                    可直接运行根目录的{' '}
                    <code className="rounded bg-white/10 px-1 text-[#ffe599]">
                      导入无名杀素材.bat
                    </code>{' '}
                    一键导入本机无名杀原皮与卡牌图，或手动放至{' '}
                    <code className="rounded bg-white/10 px-1 text-sgs-gold-bright">
                      assets/custom/generals/
                    </code>
                    、
                    <code className="rounded bg-white/10 px-1 text-sgs-gold-bright">
                      assets/custom/cards/
                    </code>
                    、
                    <code className="rounded bg-white/10 px-1 text-sgs-gold-bright">
                      assets/custom/audio/
                    </code>
                    ，刷新网页即可自动生效。
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
