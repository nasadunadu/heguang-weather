import { GripVertical, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const STORAGE_KEY = 'hgtc_blessing_pill_pos_v1';
const DRAG_THRESHOLD_PX = 6;
const EDGE_MARGIN_X = 8;
const EDGE_MARGIN_Y = 8;
const CLICK_SUPPRESS_MS = 350;

interface StoredRatio {
  rx: number;
  ry: number;
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface DraggableBlessingPillProps {
  talismanSrc: string;
  isTodayBlessedVisual: boolean;
  /** 可选参考锚点：用户从未拖动过时，初始垂直位置默认贴近该元素底边 */
  anchorRef?: React.RefObject<HTMLDivElement | null>;
  onActivate: () => void;
}

function readStoredRatio(): StoredRatio | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { rx?: unknown; ry?: unknown };
    if (
      typeof parsed.rx === 'number' &&
      typeof parsed.ry === 'number' &&
      Number.isFinite(parsed.rx) &&
      Number.isFinite(parsed.ry)
    ) {
      return {
        rx: Math.min(1, Math.max(0, parsed.rx)),
        ry: Math.min(1, Math.max(0, parsed.ry)),
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveStoredRatio(ratio: StoredRatio): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        rx: Math.round(ratio.rx * 10000) / 10000,
        ry: Math.round(ratio.ry * 10000) / 10000,
      })
    );
  } catch {
    // ignore storage errors
  }
}

function clamp(val: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, val));
}

function findShellHost(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return (
    document.querySelector<HTMLElement>('[data-app-shell-host="true"]') ||
    document.querySelector<HTMLElement>('.iphone-screen') ||
    document.querySelector<HTMLElement>('.mobile-full-shell')
  );
}

export function DraggableBlessingPill({
  talismanSrc,
  isTodayBlessedVisual,
  anchorRef,
  onActivate,
}: DraggableBlessingPillProps) {
  const pillRef = useRef<HTMLButtonElement>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(() => findShellHost());
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const posRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const ratioRef = useRef<StoredRatio | null>(readStoredRatio());
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    bounds: Bounds;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const suppressClickTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!portalHost || !portalHost.isConnected) {
      const found = findShellHost();
      if (found && found !== portalHost) {
        setPortalHost(found);
      }
    }
  }, [portalHost]);

  useEffect(() => {
    return () => {
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    };
  }, []);

  const measureBounds = useCallback((): Bounds & { hostTop: number } => {
    const pillEl = pillRef.current;
    const pillW = pillEl?.offsetWidth || 136;
    const pillH = pillEl?.offsetHeight || 40;

    const hostEl =
      (portalHost?.isConnected ? portalHost : null) ||
      (pillEl?.closest('[data-app-shell-host="true"]') as HTMLElement | null) ||
      findShellHost();

    const hostRect = hostEl
      ? hostEl.getBoundingClientRect()
      : {
          left: 0,
          top: 0,
          width: window.innerWidth,
          height: window.innerHeight,
        };

    // 避让万年历顶部粘性栏顶行（忽略展开的年月面板，避免 minY 被撑大污染保存的 ry）与全局底部 Tab 栏
    const headerEl = hostEl?.querySelector('header');
    const headerTopRow = headerEl?.firstElementChild as HTMLElement | null;
    const navEl = hostEl?.querySelector('nav[aria-label="主视图切换"]');

    const headerBottomRel = headerTopRow
      ? headerTopRow.getBoundingClientRect().bottom - hostRect.top
      : headerEl
        ? headerEl.getBoundingClientRect().bottom - hostRect.top
        : 54;
    const navTopRel = navEl
      ? navEl.getBoundingClientRect().top - hostRect.top
      : hostRect.height - 78;

    const minX = EDGE_MARGIN_X;
    const maxX = Math.max(minX, hostRect.width - pillW - EDGE_MARGIN_X);
    const minY = Math.max(EDGE_MARGIN_Y, headerBottomRel + 4);
    const maxY = Math.max(minY, navTopRel - pillH - EDGE_MARGIN_Y);

    return { minX, maxX, minY, maxY, hostTop: hostRect.top };
  }, [portalHost]);

  const syncPositionToBounds = useCallback(
    (preferAnchor: boolean) => {
      if (!portalHost || !pillRef.current || dragRef.current) return;
      const bounds = measureBounds();
      const spanX = Math.max(0, bounds.maxX - bounds.minX);
      const spanY = Math.max(0, bounds.maxY - bounds.minY);

      let nextX: number;
      let nextY: number;

      if (ratioRef.current) {
        nextX = bounds.minX + spanX * ratioRef.current.rx;
        nextY = bounds.minY + spanY * ratioRef.current.ry;
      } else {
        // 默认首次定位：靠右侧、垂直骑跨在首卡与月历卡缝隙处（延续熟悉位置）
        nextX = bounds.maxX - 4;
        const anchorRect = preferAnchor ? anchorRef?.current?.getBoundingClientRect() : null;
        const anchorBottomRel = anchorRect ? anchorRect.bottom - bounds.hostTop : null;
        if (
          anchorBottomRel !== null &&
          anchorBottomRel > bounds.minY &&
          anchorBottomRel < bounds.maxY + 24
        ) {
          nextY = anchorBottomRel - 18;
        } else {
          nextY = bounds.minY + spanY * 0.48;
        }
      }

      const clamped = {
        x: Math.round(clamp(nextX, bounds.minX, bounds.maxX)),
        y: Math.round(clamp(nextY, bounds.minY, bounds.maxY)),
      };
      posRef.current = clamped;
      setPos(clamped);
    },
    [anchorRef, measureBounds, portalHost]
  );

  useLayoutEffect(() => {
    if (!portalHost) return;
    syncPositionToBounds(true);
    const raf = window.requestAnimationFrame(() => syncPositionToBounds(true));
    return () => window.cancelAnimationFrame(raf);
  }, [portalHost, syncPositionToBounds]);

  useEffect(() => {
    if (!portalHost) return;
    const onResize = () => syncPositionToBounds(ratioRef.current === null);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);

    let lastW = Math.round(portalHost.clientWidth);
    let lastH = Math.round(portalHost.clientHeight);
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            const w = Math.round(rect ? rect.width : portalHost.clientWidth);
            const h = Math.round(rect ? rect.height : portalHost.clientHeight);
            if (w === lastW && h === lastH) return;
            lastW = w;
            lastH = h;
            syncPositionToBounds(ratioRef.current === null);
          })
        : null;
    ro?.observe(portalHost);

    const anchorEl = anchorRef?.current;
    let lastAnchorH = anchorEl ? Math.round(anchorEl.getBoundingClientRect().height) : 0;
    const anchorRo =
      anchorEl && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (ratioRef.current !== null) return;
            const nextH = Math.round(anchorEl.getBoundingClientRect().height);
            if (nextH === lastAnchorH) return;
            lastAnchorH = nextH;
            syncPositionToBounds(true);
          })
        : null;
    if (anchorEl) anchorRo?.observe(anchorEl);

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      ro?.disconnect();
      anchorRo?.disconnect();
    };
  }, [anchorRef, portalHost, syncPositionToBounds]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();

    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
    suppressClickRef.current = false;

    const bounds = measureBounds();
    const current = posRef.current;
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: current.x,
      originY: current.y,
      bounds,
      moved: false,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore on browsers without capture support
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    const becameDragging = !drag.moved;
    if (becameDragging) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
    }

    const nx = Math.round(clamp(drag.originX + dx, drag.bounds.minX, drag.bounds.maxX));
    const ny = Math.round(clamp(drag.originY + dy, drag.bounds.minY, drag.bounds.maxY));
    posRef.current = { x: nx, y: ny };

    // 直接驱动 GPU transform，拖动全程零 React 重排卡顿；拖动浮起缩放交由独立 CSS scale-105 承担
    if (pillRef.current) {
      pillRef.current.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
    }
    if (becameDragging) {
      setIsDragging(true);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const wasMoved = drag.moved;
    const bounds = drag.bounds;
    dragRef.current = null;

    if (wasMoved) {
      suppressClickRef.current = true;
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
      }
      suppressClickTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
        suppressClickTimerRef.current = null;
      }, CLICK_SUPPRESS_MS);

      const finalPos = posRef.current;
      if (pillRef.current) {
        pillRef.current.style.transform = `translate3d(${finalPos.x}px, ${finalPos.y}px, 0)`;
      }
      const spanX = bounds.maxX - bounds.minX;
      const spanY = bounds.maxY - bounds.minY;
      const nextRatio: StoredRatio = {
        rx: spanX > 0 ? clamp((finalPos.x - bounds.minX) / spanX, 0, 1) : 1,
        ry: spanY > 0 ? clamp((finalPos.y - bounds.minY) / spanY, 0, 1) : 0.5,
      };
      ratioRef.current = nextRatio;
      saveStoredRatio(nextRatio);
      setPos({ ...finalPos });
      setIsDragging(false);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onActivate();
  };

  if (!portalHost) return null;

  const ready = pos !== null;
  const currentPos = posRef.current;

  return createPortal(
    <button
      ref={pillRef}
      type="button"
      data-horizontal-scroll="true"
      aria-label="前往今日纳福灵符与壁纸详情，可按住随意拖动位置"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onClick={handleClick}
      style={{
        touchAction: 'none',
        transform: ready
          ? `translate3d(${currentPos.x}px, ${currentPos.y}px, 0)`
          : 'translate3d(-9999px, -9999px, 0)',
        opacity: ready ? 1 : 0,
      }}
      className={`absolute top-0 left-0 z-20 inline-flex select-none items-center gap-1 rounded-full border-2 py-1 pr-3 pl-1 text-[13px] font-bold backdrop-blur-md ${
        isDragging
          ? 'scale-105 cursor-grabbing shadow-[0_14px_30px_-6px_rgba(168,42,28,0.68)]'
          : 'cursor-grab shadow-[0_8px_22px_-6px_rgba(168,42,28,0.58)] transition-[opacity,box-shadow,scale] duration-150 active:scale-95'
      } ${
        isTodayBlessedVisual
          ? 'border-[#f0cf7b]/85 bg-[#1d2d37]/94 text-[#ffedb8]'
          : 'border-[#fae09b]/90 bg-gradient-to-br from-[#cf4430] to-[#9f2416] text-[#fff8e6]'
      }`}
    >
      <GripVertical className="h-3.5 w-3.5 shrink-0 opacity-55" aria-hidden="true" />
      <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#ffe8ad]/85 bg-black/20 shadow-xs">
        <img
          src={talismanSrc}
          alt=""
          draggable={false}
          className="pointer-events-none h-full w-full object-cover"
        />
      </span>
      <span className="whitespace-nowrap">{isTodayBlessedVisual ? '福 · 壁纸' : '今日纳福'}</span>
      <Sparkles className="h-3.5 w-3.5 shrink-0 opacity-90" aria-hidden="true" />
    </button>,
    portalHost
  );
}
