import React, { useEffect } from 'react';
import { AlertCircle, CheckCircle2, Info, Wifi, WifiOff, X } from 'lucide-react';
import { assetManager } from './assets/assetManager';
import { wsClient } from './net/wsClient';
import { GameTablePage } from './pages/GameTablePage';
import { HomePage } from './pages/HomePage';
import { RoomWaitPage } from './pages/RoomWaitPage';
import { useGameStore, type ToastItem } from './store/useGameStore';

const TOAST_STYLES: Record<ToastItem['tone'], string> = {
  info: 'border-sgs-gold/60 bg-[#1e1711]/95 text-sgs-parchment',
  success: 'border-sgs-jade/80 bg-[#13261c]/95 text-[#dcffec]',
  warning: 'border-sgs-amber/80 bg-[#2b1f0f]/95 text-[#ffebc2]',
  error: 'border-sgs-crimson bg-[#2c1110]/95 text-[#ffd9d6]',
};

export const App: React.FC = () => {
  const connectionStatus = useGameStore((s) => s.connectionStatus);
  const roomState = useGameStore((s) => s.roomState);
  const gameState = useGameStore((s) => s.gameState);
  const toasts = useGameStore((s) => s.toasts);
  const dismissToast = useGameStore((s) => s.dismissToast);

  useEffect(() => {
    wsClient.connect();
    void assetManager.loadManifest();
  }, []);

  const showGameTable = Boolean(
    gameState || (roomState && roomState.phase !== 'waiting')
  );

  return (
    <div className="relative h-[100dvh] w-[100dvw] overflow-hidden bg-sgs-bg text-sgs-parchment">
      {/* Main View Router */}
      {showGameTable ? (
        <GameTablePage />
      ) : roomState ? (
        <RoomWaitPage room={roomState} />
      ) : (
        <HomePage />
      )}

      {/* Connection Status Indicator (visible when not connected, or subtle dot on lobby) */}
      {connectionStatus !== 'connected' ? (
        <div className="fixed bottom-3 left-3 z-[70] flex items-center gap-2 rounded-full border border-sgs-amber/70 bg-[#1e160d]/95 px-3 py-1.5 text-xs text-sgs-amber shadow-card backdrop-blur">
          <WifiOff className="h-3.5 w-3.5 animate-pulse" />
          <span>
            {connectionStatus === 'connecting'
              ? '正在连接服务器…'
              : connectionStatus === 'reconnecting'
                ? '连接已断开，正在自动重连…'
                : '未连接'}
          </span>
        </div>
      ) : (
        !showGameTable && (
          <div className="pointer-events-none fixed bottom-3 left-3 z-40 flex items-center gap-1.5 rounded-full border border-sgs-jade/35 bg-[#121a15]/80 px-2.5 py-1 text-[11px] text-[#7be0a9]">
            <Wifi className="h-3 w-3" />
            <span>已连线</span>
          </div>
        )
      )}

      {/* Global Toast Notifications */}
      {toasts.length > 0 && (
        <div
          className={`pointer-events-none fixed z-[75] flex flex-col gap-2 ${
            showGameTable
              ? 'right-2.5 top-12 sm:right-4 sm:top-14 w-[72vw] max-w-[290px] items-end'
              : 'left-1/2 top-3 w-[92vw] max-w-md -translate-x-1/2 items-center'
          }`}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs sm:text-sm shadow-card backdrop-blur-md ${TOAST_STYLES[toast.tone]}`}
            >
              <div className="flex items-center gap-2">
                {toast.tone === 'error' || toast.tone === 'warning' ? (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                ) : toast.tone === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <Info className="h-4 w-4 shrink-0" />
                )}
                <span>{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="rounded p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100"
                aria-label="关闭提示"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default App;
