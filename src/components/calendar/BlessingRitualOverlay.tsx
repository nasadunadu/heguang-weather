import { useEffect, useRef } from 'react';
import { TALISMAN_PALETTES, type DailyCalendarTheme } from '../../data/dailyCalendarCatalog';

export interface BlessingRitualRequest {
  id: number;
  theme: DailyCalendarTheme;
  targetDateKey: string;
}

interface BlessingRitualOverlayProps {
  request: BlessingRitualRequest | null;
  onSwitchToMonth: () => void;
  onImpact: (req: BlessingRitualRequest) => void;
  onComplete: () => void;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  decay: number;
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function tryHaptic(ms: number): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // 忽略不支持震动的宿主
  }
}

/**
 * 60fps「符 → 球 → 印」祈福签到动效层
 * 严格对齐已验收原型 heguang-blessing-interactive.html（单 Canvas lighter 叠加 + DOM 轻合成，2750ms 四幕）
 */
export function BlessingRitualOverlay({
  request,
  onSwitchToMonth,
  onImpact,
  onComplete,
}: BlessingRitualOverlayProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const talismanRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLDivElement>(null);
  const sealRef = useRef<HTMLDivElement>(null);
  const wordLRef = useRef<HTMLDivElement>(null);
  const wordRRef = useRef<HTMLDivElement>(null);

  const callbacksRef = useRef({ onSwitchToMonth, onImpact, onComplete });
  callbacksRef.current = { onSwitchToMonth, onImpact, onComplete };

  useEffect(() => {
    if (!request) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      callbacksRef.current.onSwitchToMonth();
      const t1 = window.setTimeout(() => {
        tryHaptic(12);
        callbacksRef.current.onImpact(request);
      }, 180);
      const t2 = window.setTimeout(() => {
        callbacksRef.current.onComplete();
      }, 420);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }

    const layer = layerRef.current;
    const veil = veilRef.current;
    const canvas = canvasRef.current;
    const fxTal = talismanRef.current;
    const fxSheen = sheenRef.current;
    const fxSeal = sealRef.current;
    const fxWordL = wordLRef.current;
    const fxWordR = wordRRef.current;
    if (!layer || !veil || !canvas || !fxTal || !fxSheen || !fxSeal || !fxWordL || !fxWordR) {
      callbacksRef.current.onSwitchToMonth();
      callbacksRef.current.onImpact(request);
      callbacksRef.current.onComplete();
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      callbacksRef.current.onSwitchToMonth();
      callbacksRef.current.onImpact(request);
      callbacksRef.current.onComplete();
      return;
    }

    const palette = TALISMAN_PALETTES[request.theme.color];
    const rect = layer.getBoundingClientRect();
    const W = Math.max(320, rect.width);
    const H = Math.max(480, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = W * 0.5;
    const cy = H * 0.46;

    // Reset DOM initial states
    veil.style.opacity = '1';
    fxWordL.style.opacity = '0';
    fxWordL.style.transform = 'translateY(18px)';
    fxWordR.style.opacity = '0';
    fxWordR.style.transform = 'translateY(18px)';

    fxTal.style.transition = 'none';
    fxTal.style.opacity = '0';
    fxTal.style.transform = 'translate(0, 18px) scale(0.68)';
    fxTal.style.filter = 'brightness(1)';
    fxTal.style.borderRadius = '14px';
    fxTal.style.boxShadow = `0 0 42px ${palette.orbGlow}, 0 18px 40px rgba(0,0,0,0.45)`;

    fxSheen.style.transition = 'none';
    fxSheen.style.transform = 'translateX(-130%)';

    fxSeal.style.transition = 'none';
    fxSeal.style.opacity = '0';
    fxSeal.style.transform = 'translate(-50%, -50%) scale(2.3)';

    let cancelled = false;
    let rafId = 0;

    const enterRaf = requestAnimationFrame(() => {
      if (cancelled) return;
      fxTal.style.transition = 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.32s ease';
      fxTal.style.opacity = '1';
      fxTal.style.transform = 'translate(0, 0) scale(1)';

      fxSheen.style.transition = 'transform 0.72s cubic-bezier(0.22, 1, 0.36, 1) 0.14s';
      fxSheen.style.transform = 'translateX(150%)';

      fxWordL.style.opacity = '0.95';
      fxWordL.style.transform = 'translateY(0)';
      fxWordR.style.opacity = '0.95';
      fxWordR.style.transform = 'translateY(0)';
    });

    // Stage 1b: Seal lands softly at 380ms
    const sealTimer = window.setTimeout(() => {
      if (cancelled) return;
      fxSeal.style.transition = 'transform 0.28s cubic-bezier(0.2, 1.35, 0.4, 1), opacity 0.18s ease';
      fxSeal.style.opacity = '1';
      fxSeal.style.transform = 'translate(-50%, -50%) scale(1)';
      tryHaptic(12);
    }, 380);

    // Prepare particle state
    const rays = Array.from({ length: 34 }, (_, i) => ({
      ang: (Math.PI * 2 * i) / 34 + (Math.random() - 0.5) * 0.12,
      dist: 170 + Math.random() * 140,
      len: 42 + Math.random() * 64,
      speed: 0.75 + Math.random() * 0.55,
      width: 1.2 + Math.random() * 2.2,
    }));
    const swirls = Array.from({ length: 64 }, () => ({
      ang: Math.random() * Math.PI * 2,
      rad: 90 + Math.random() * 145,
      spin: 0.045 + Math.random() * 0.055,
      size: 1.5 + Math.random() * 2.6,
      alpha: 0.6 + Math.random() * 0.4,
    }));
    const trail: { x: number; y: number }[] = [];
    const burstSparks: Spark[] = [];

    let targetX = W * 0.52;
    let targetY = Math.min(220, H * 0.3);
    let switchedToMonth = false;
    let wordsHidden = false;
    let burstFired = false;

    const measureTodayTarget = () => {
      const cell = document.querySelector<HTMLElement>('[data-calendar-today="true"]');
      if (!cell) return;
      const tr = cell.getBoundingClientRect();
      const lr = layer.getBoundingClientRect();
      if (tr.width > 0 && tr.height > 0) {
        targetX = tr.right - lr.left - 6;
        targetY = tr.top - lr.top + 6;
      }
    };

    const t0 = performance.now();
    const DURATION = 2750;
    const rRgb = palette.rayRgb;
    const sRgb = palette.sparkRgb;

    const frame = (now: number) => {
      if (cancelled) return;
      const el = now - t0;
      ctx.clearRect(0, 0, W, H);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // ---------- STAGE 1: 0..900ms Rotating Halo + Laser Perimeter + Shockwave ----------
      if (el < 920) {
        const p = Math.min(1, el / 900);
        const rot = el * 0.0014;

        ctx.strokeStyle = `rgba(${rRgb}, ${0.58 * Math.sin(p * Math.PI * 0.85 + 0.15)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, 146 + Math.sin(el * 0.008) * 4, rot, rot + Math.PI * 1.65);
        ctx.stroke();

        ctx.strokeStyle = `rgba(${sRgb}, 0.36)`;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 8]);
        ctx.beginPath();
        ctx.arc(cx, cy, 166, -rot * 0.8, -rot * 0.8 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // 2 laser sparks orbiting talisman border
        const bx = cx - 98;
        const by = cy - 147;
        const bw = 196;
        const bh = 294;
        const perim = 2 * (bw + bh);
        for (let k = 0; k < 2; k++) {
          const d = ((p * 1.45 + k * 0.5) % 1) * perim;
          let px = bx;
          let py = by;
          if (d < bw) {
            px = bx + d;
            py = by;
          } else if (d < bw + bh) {
            px = bx + bw;
            py = by + (d - bw);
          } else if (d < 2 * bw + bh) {
            px = bx + bw - (d - bw - bh);
            py = by + bh;
          } else {
            px = bx;
            py = by + bh - (d - 2 * bw - bh);
          }
          const g = ctx.createRadialGradient(px, py, 1, px, py, 24);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.35, `rgba(${rRgb}, 0.95)`);
          g.addColorStop(1, `rgba(${rRgb}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, 24, 0, Math.PI * 2);
          ctx.fill();
        }

        // Seal landing shockwave 400..860ms
        if (el > 400 && el < 860) {
          const sp = (el - 400) / 460;
          const sr = 24 + sp * 155;
          ctx.strokeStyle = `rgba(${rRgb}, ${(1 - sp) * 0.85})`;
          ctx.lineWidth = 3 * (1 - sp);
          ctx.beginPath();
          ctx.arc(cx, cy, sr, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // ---------- STAGE 2: 900..1600ms Imploding Rays + Talisman Morphs Into Energy Orb ----------
      if (el >= 900 && el < 1620) {
        const p = Math.min(1, (el - 900) / 680);
        const ep = easeInOutCubic(p);

        if (!wordsHidden) {
          wordsHidden = true;
          fxWordL.style.opacity = '0';
          fxWordL.style.transform = 'translateY(-20px)';
          fxWordR.style.opacity = '0';
          fxWordR.style.transform = 'translateY(-20px)';
        }

        const scale = Math.max(0.05, 1 - ep * 0.92);
        const rotDeg = ep * 240;
        const radius = 14 + ep * 140;
        fxTal.style.transition = 'none';
        fxTal.style.transform = `scale(${scale}) rotate(${rotDeg}deg)`;
        fxTal.style.borderRadius = `${radius}px`;
        fxTal.style.filter = `brightness(${1 + ep * 1.9}) saturate(${1 + ep * 0.6})`;
        fxTal.style.opacity = p > 0.82 ? String(Math.max(0, 1 - (p - 0.82) / 0.18)) : '1';

        // Seamlessly switch background to Month view at 1320ms while veil still covers screen
        if (el >= 1320 && !switchedToMonth) {
          switchedToMonth = true;
          callbacksRef.current.onSwitchToMonth();
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (!cancelled) measureTodayTarget();
            });
          });
        }

        // 34 converging radial beams
        for (const r of rays) {
          const headDist = Math.max(4, r.dist * (1 - ep * r.speed));
          const tailDist = headDist + r.len * (1 - ep * 0.55);
          const x1 = cx + Math.cos(r.ang) * tailDist;
          const y1 = cy + Math.sin(r.ang) * tailDist;
          const x2 = cx + Math.cos(r.ang) * headDist;
          const y2 = cy + Math.sin(r.ang) * headDist;
          const grad = ctx.createLinearGradient(x1, y1, x2, y2);
          grad.addColorStop(0, `rgba(${rRgb}, 0)`);
          grad.addColorStop(0.6, `rgba(${rRgb}, ${0.75 * (1 - p * 0.25)})`);
          grad.addColorStop(1, '#ffffff');
          ctx.strokeStyle = grad;
          ctx.lineWidth = r.width;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }

        // 64 swirling sparks
        for (const sw of swirls) {
          sw.ang += sw.spin * (1 + ep * 2.2);
          const curR = sw.rad * (1 - ep * 0.92);
          const sx = cx + Math.cos(sw.ang) * curR;
          const sy = cy + Math.sin(sw.ang) * curR;
          ctx.fillStyle = `rgba(${rRgb}, ${sw.alpha})`;
          ctx.beginPath();
          ctx.arc(sx, sy, sw.size * (1 - ep * 0.35), 0, Math.PI * 2);
          ctx.fill();
        }

        // Emerging glowing Orb
        const orbR = 10 + ep * 22 + (p > 0.85 ? Math.sin((p - 0.85) * Math.PI * 6) * 5 : 0);
        const og = ctx.createRadialGradient(cx, cy, 2, cx, cy, orbR * 2.8);
        og.addColorStop(0, '#ffffff');
        og.addColorStop(0.24, palette.orbCore);
        og.addColorStop(0.52, palette.orbMid);
        og.addColorStop(1, 'rgba(255,210,100,0)');
        ctx.fillStyle = og;
        ctx.beginPath();
        ctx.arc(cx, cy, orbR * 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Peak synthesis flash ring at 1420ms
        if (el > 1420) {
          const fp = (el - 1420) / 200;
          ctx.strokeStyle = `rgba(255, 250, 220, ${(1 - fp) * 0.95})`;
          ctx.lineWidth = 4 * (1 - fp);
          ctx.beginPath();
          ctx.arc(cx, cy, 24 + fp * 115, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // ---------- STAGE 3: 1600..2260ms Orb Flies Along Cubic Bezier Arc ----------
      if (el >= 1600 && el < 2280) {
        veil.style.opacity = '0';
        fxTal.style.opacity = '0';
        if (el < 1660) {
          measureTodayTarget();
        }
        const p = Math.min(1, (el - 1600) / 660);
        const ep = easeInOutCubic(p);

        const c1x = cx + 115;
        const c1y = cy - 40;
        const c2x = targetX + 75;
        const c2y = targetY + 65;

        const u = 1 - ep;
        const ox = u * u * u * cx + 3 * u * u * ep * c1x + 3 * u * ep * ep * c2x + ep * ep * ep * targetX;
        const oy = u * u * u * cy + 3 * u * u * ep * c1y + 3 * u * ep * ep * c2y + ep * ep * ep * targetY;

        trail.push({ x: ox, y: oy });
        if (trail.length > 26) trail.shift();

        for (let i = 0; i < 2; i++) {
          burstSparks.push({
            x: ox + (Math.random() - 0.5) * 10,
            y: oy + (Math.random() - 0.5) * 10,
            vx: (Math.random() - 0.5) * 1.4,
            vy: (Math.random() - 0.3) * 1.4,
            size: 1.5 + Math.random() * 2.2,
            life: 1,
            decay: 0.045,
          });
        }

        // Comet ribbon
        for (let i = 1; i < trail.length; i++) {
          const a = i / trail.length;
          ctx.strokeStyle = `rgba(${rRgb}, ${a * 0.9})`;
          ctx.lineWidth = a * 12;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
          ctx.lineTo(trail[i].x, trail[i].y);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${a * 0.75})`;
          ctx.lineWidth = a * 4;
          ctx.beginPath();
          ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
          ctx.lineTo(trail[i].x, trail[i].y);
          ctx.stroke();
        }

        const orbSize = 26 - ep * 12;
        const og = ctx.createRadialGradient(ox, oy, 1, ox, oy, orbSize * 2.4);
        og.addColorStop(0, '#ffffff');
        og.addColorStop(0.28, palette.orbCore);
        og.addColorStop(0.6, palette.orbMid);
        og.addColorStop(1, 'rgba(255,210,100,0)');
        ctx.fillStyle = og;
        ctx.beginPath();
        ctx.arc(ox, oy, orbSize * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // ---------- STAGE 4: 2260..2750ms Impact Burst -> Permanent Fu Seal ----------
      if (el >= 2260) {
        if (!burstFired) {
          burstFired = true;
          measureTodayTarget();
          tryHaptic(15);
          callbacksRef.current.onImpact(request);
          for (let i = 0; i < 24; i++) {
            const ang = (Math.PI * 2 * i) / 24 + Math.random() * 0.2;
            const spd = 1.6 + Math.random() * 3.6;
            burstSparks.push({
              x: targetX,
              y: targetY,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              size: 1.8 + Math.random() * 2.6,
              life: 1,
              decay: 0.032,
            });
          }
        }
        const bp = Math.min(1, (el - 2260) / 450);
        ctx.strokeStyle = `rgba(${rRgb}, ${(1 - bp) * 0.95})`;
        ctx.lineWidth = 3.2 * (1 - bp);
        ctx.beginPath();
        ctx.arc(targetX, targetY, 8 + bp * 54, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(${sRgb}, ${(1 - bp) * 0.75})`;
        ctx.lineWidth = 1.8 * (1 - bp);
        ctx.beginPath();
        ctx.arc(targetX, targetY, 4 + bp * 32, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Living sparks
      for (let i = burstSparks.length - 1; i >= 0; i--) {
        const sp = burstSparks[i];
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.vx *= 0.95;
        sp.vy *= 0.95;
        sp.life -= sp.decay;
        if (sp.life <= 0) {
          burstSparks.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `rgba(${rRgb}, ${sp.life})`;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size * sp.life, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      if (el < DURATION) {
        rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, W, H);
        callbacksRef.current.onComplete();
      }
    };

    // 兜底安全阀：防止 WebView 切后台丢帧导致动效遮罩残留拦截点击
    const safetyTimer = window.setTimeout(() => {
      if (cancelled) return;
      if (!burstFired) {
        burstFired = true;
        callbacksRef.current.onSwitchToMonth();
        callbacksRef.current.onImpact(request);
      }
      ctx.clearRect(0, 0, W, H);
      callbacksRef.current.onComplete();
    }, DURATION + 450);

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelled = true;
      cancelAnimationFrame(enterRaf);
      cancelAnimationFrame(rafId);
      window.clearTimeout(sealTimer);
      window.clearTimeout(safetyTimer);
    };
  }, [request]);

  if (!request) return null;

  const { theme } = request;

  return (
    <div
      ref={layerRef}
      className="pointer-events-auto absolute inset-0 z-50 overflow-hidden"
      aria-live="polite"
      aria-label="祈福签到仪式动效"
    >
      {/* 暗色柔焦蒙层 */}
      <div
        ref={veilRef}
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(28, 22, 18, 0.56), rgba(14, 16, 20, 0.80))',
          backdropFilter: 'blur(7px)',
          WebkitBackdropFilter: 'blur(7px)',
          transition: 'opacity 0.36s ease',
        }}
        className="absolute inset-0 opacity-0"
      />

      {/* 左右竖排四字微光吉语 */}
      <div
        ref={wordLRef}
        style={{
          writingMode: 'vertical-rl',
          textOrientation: 'upright',
          textShadow: '0 0 16px rgba(255, 198, 86, 0.95)',
          transition: 'opacity 0.55s cubic-bezier(0.22, 1, 0.36, 1), transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="font-serif-editorial pointer-events-none absolute top-[18%] left-6 z-[54] text-[20px] font-semibold tracking-[0.24em] text-[#fff3cf] opacity-0"
      >
        {theme.words[0]}
      </div>
      <div
        ref={wordRRef}
        style={{
          writingMode: 'vertical-rl',
          textOrientation: 'upright',
          textShadow: '0 0 16px rgba(255, 198, 86, 0.95)',
          transition: 'opacity 0.55s cubic-bezier(0.22, 1, 0.36, 1), transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="font-serif-editorial pointer-events-none absolute top-[18%] right-6 z-[54] text-[20px] font-semibold tracking-[0.24em] text-[#fff3cf] opacity-0"
      >
        {theme.words[1]}
      </div>

      {/* 居中灵符与朱砂落印舞台 */}
      <div className="pointer-events-none absolute inset-0 z-[52] flex items-center justify-center pb-[8%]">
        <div
          ref={talismanRef}
          className="relative h-[294px] w-[196px] overflow-hidden rounded-[14px] opacity-0"
        >
          <img
            src={theme.talismanSrc}
            alt={theme.motif}
            className="block h-full w-full object-cover"
          />
          <div
            ref={sheenRef}
            style={{
              background:
                'linear-gradient(115deg, transparent 36%, rgba(255,244,196,0.92) 50%, transparent 64%)',
            }}
            className="absolute -inset-[40%]"
          />
          <div
            ref={sealRef}
            className="font-serif-editorial absolute top-1/2 left-1/2 flex h-[68px] w-[68px] items-center justify-center rounded-xl border-2 border-[#ffe49e] bg-[#be2618]/94 text-center text-[20px] leading-[1.12] font-bold tracking-[0.08em] text-[#fff5d6] opacity-0 shadow-[0_0_28px_rgba(255,200,96,0.85)]"
          >
            和光
            <br />
            纳福
          </div>
        </div>
      </div>

      {/* 单 Canvas 60fps 光线/光球/彗尾/星火 */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 z-[53] h-full w-full"
      />
    </div>
  );
}
