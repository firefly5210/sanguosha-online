import { useEffect, useState } from 'react';

export interface ViewportSize {
  width: number;
  height: number;
  /** True for mobile landscape or short viewports where vertical space is tight (<= 540px). */
  isShort: boolean;
  /** True for typical 768p laptop browser viewports (541px..680px height) where spacing should tighten gently. */
  isMediumShort: boolean;
  /** True for large PC monitors (e.g. 1440x900, 1920x1080+) where portraits & skill plaques scale up generously. */
  isLargeDesktop: boolean;
}

function readViewport(): ViewportSize {
  if (typeof window === 'undefined') {
    return {
      width: 1280,
      height: 720,
      isShort: false,
      isMediumShort: false,
      isLargeDesktop: false,
    };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  return {
    width,
    height,
    isShort: height <= 540,
    isMediumShort: height > 540 && height <= 680,
    isLargeDesktop: width >= 1200 && height >= 820,
  };
}

export function useViewport(): ViewportSize {
  const [size, setSize] = useState<ViewportSize>(readViewport);

  useEffect(() => {
    const onResize = () => {
      setSize((prev) => {
        const next = readViewport();
        if (prev.width === next.width && prev.height === next.height) {
          return prev;
        }
        return next;
      });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  return size;
}
