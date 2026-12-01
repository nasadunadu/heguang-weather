import { useRef, useState } from 'react';

interface UseSwipeBackOptions {
  enabled: boolean;
  onBack: () => void;
  /** 允许从左缘多少像素内起手右滑返回，默认 42px；若 allowAnywhere=true 则不限起手区域 */
  edgeWidth?: number;
  allowAnywhere?: boolean;
}

/**
 * 面向 iPhone PWA Standalone（无浏览器操作条）的边缘滑动返回手势 Hook：
 * - 从屏幕左缘向右滑动 >= 68px 触发返回（模拟原生 iOS 右滑返回）
 * - 同时支持从右缘向左滑 >= 76px 触发关闭/退出（兼容单手左滑习惯）
 * - 自动避让带有 data-horizontal-scroll="true" 的横向滚动区，不与 15 天列表横滑冲突
 */
export function useSwipeBack({
  enabled,
  onBack,
  edgeWidth = 44,
  allowAnywhere = false,
}: UseSwipeBackOptions) {
  const startRef = useRef<{ x: number; y: number; mode: 'left-edge' | 'right-edge' | 'any' } | null>(null);
  const [dragOffset, setDragOffset] = useState(0);

  const onTouchStart = (e: React.TouchEvent) => {
    if (!enabled || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-horizontal-scroll="true"]')) return;

    const t = e.touches[0];
    const vw = window.innerWidth;
    if (t.clientX <= edgeWidth) {
      startRef.current = { x: t.clientX, y: t.clientY, mode: 'left-edge' };
    } else if (t.clientX >= vw - edgeWidth) {
      startRef.current = { x: t.clientX, y: t.clientY, mode: 'right-edge' };
    } else if (allowAnywhere) {
      startRef.current = { x: t.clientX, y: t.clientY, mode: 'any' };
    } else {
      startRef.current = null;
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!startRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - startRef.current.x;
    const dy = t.clientY - startRef.current.y;

    // 纵向滚动优先，立刻放弃返回手势
    if (Math.abs(dy) > Math.abs(dx) * 1.15 && Math.abs(dy) > 12) {
      startRef.current = null;
      setDragOffset(0);
      return;
    }

    if (startRef.current.mode === 'left-edge' && dx > 8) {
      setDragOffset(Math.min(110, dx * 0.65));
    } else if (startRef.current.mode === 'right-edge' && dx < -8) {
      setDragOffset(Math.max(-110, dx * 0.65));
    } else if (startRef.current.mode === 'any' && Math.abs(dx) > 14) {
      setDragOffset(Math.max(-110, Math.min(110, dx * 0.55)));
    }
  };

  const onTouchEnd = () => {
    if (!startRef.current) return;
    const shouldTrigger = Math.abs(dragOffset) >= 46;
    startRef.current = null;
    setDragOffset(0);
    if (shouldTrigger) {
      onBack();
    }
  };

  return {
    dragOffset,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}
