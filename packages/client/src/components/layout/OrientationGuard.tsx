import React, { useEffect, useState } from 'react';
import { RotateCw } from 'lucide-react';

export const OrientationGuard: React.FC = () => {
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const check = () => {
      const portrait = window.innerHeight > window.innerWidth && window.innerWidth < 768;
      setIsPortraitMobile(portrait);
      if (!portrait) {
        setDismissed(false);
      }
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);

  if (!isPortraitMobile || dismissed) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0d0a08]/95 p-6 backdrop-blur-md">
      <div className="sgs-panel flex max-w-xs flex-col items-center rounded-xl p-6 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-sgs-gold/50 bg-[#1b1612] text-sgs-gold-bright shadow-gold-glow">
          <RotateCw className="h-8 w-8 animate-spin" style={{ animationDuration: '4s' }} />
        </div>
        <h2 className="font-serif text-lg font-bold tracking-wider text-sgs-gold-bright">
          请横屏游玩获得最佳体验
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-sgs-parchment/75">
          军争牌桌采用经典横屏手杀布局，将手机旋转至横屏可完整展示手牌、装备与战场特效。
        </p>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="mt-5 rounded-md border border-sgs-gold/50 bg-[#261d15] px-4 py-2 text-xs font-medium text-sgs-parchment transition hover:border-sgs-gold-bright hover:text-sgs-gold-bright"
        >
          继续竖屏查看
        </button>
      </div>
    </div>
  );
};
