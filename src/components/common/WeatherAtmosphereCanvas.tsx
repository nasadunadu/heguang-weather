import { useEffect, useRef } from 'react';
import { getWeatherInfo } from '../../constants/weather';
import type { WxKey } from '../../types/weather';

interface WeatherAtmosphereCanvasProps {
  code: number;
  wxKey?: WxKey;
  isDay: boolean;
  windSpeed: number;
  precip: number;
  paused?: boolean;
}

interface CloudPuff {
  x: number;
  y: number;
  rx: number;
  ry: number;
  vx: number;
  alpha: number;
  layer: number;
  phase: number;
}

interface WindStreak {
  x: number;
  y: number;
  len: number;
  vx: number;
  amp: number;
  alpha: number;
  phase: number;
}

interface BokehSpot {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
  warm: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  life?: number;
  maxLife?: number;
  kind: 'mote' | 'petal' | 'rain' | 'snow' | 'star' | 'leaf' | 'burst';
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  alpha: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

/**
 * 「和光同尘」全天象 60fps 细腻物理光影画布：
 * - 晴天：斜射丁达尔暖阳 + 树影/叶隙阳光散射斑驳光斑（Dappled Bokeh） + 金色微尘 + 轻舞花瓣
 * - 多云/阴天：分层银灰云海流动（无直射金光）
 * - 雾天：乳白轻纱流动雾带
 * - 雨天/夜雨：高对比亮银雨丝 + 水面波纹 + 雷雨云闪
 * - 雪天：多景深摇曳飞雪
 * - 大风：凌厉风带流线 + 翻飞竹叶
 * - 晴夜：呼吸星河 + 偶发流星
 */
export function WeatherAtmosphereCanvas({
  code,
  wxKey,
  isDay,
  windSpeed,
  precip,
  paused = false,
}: WeatherAtmosphereCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ripplesRef = useRef<Ripple[]>([]);
  const burstsRef = useRef<Particle[]>([]);
  const pausedRef = useRef<boolean>(paused);
  const resumeRef = useRef<(() => void) | null>(null);
  pausedRef.current = paused;

  useEffect(() => {
    if (!paused) {
      resumeRef.current?.();
    }
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const { kind } = getWeatherInfo(code, wxKey);
    const isSleet = wxKey === 'sleet';
    const isRain = !isSleet && (kind === 'drizzle' || kind === 'rain' || kind === 'heavy-rain' || kind === 'thunder');
    const isSnow = !isSleet && kind === 'snow';
    const isThunder = kind === 'thunder';
    const isFog = kind === 'fog';
    const isOvercast = kind === 'cloud';
    const isPartlyCloudy = kind === 'partly';
    const isWindy = windSpeed >= 24 && !isRain && !isSnow;
    const isClearSun = isDay && kind === 'sun' && !isWindy;

    let rafId = 0;
    let disposed = false;
    let initialized = false;
    let width = 0;
    let height = 0;
    // 安卓高刷高分屏将氛围柔焦画布 DPR 收敛至 1.5x，肉眼零差异且降低 44% GPU 填充带宽
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));
      width = rect.width;
      height = rect.height;
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (initialized) render();
      }
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const windFactor = Math.max(0.6, Math.min(2.8, windSpeed / 9));

    // 1. 分层浮云 / 雾带（夜间整体下移并降透，绝不遮挡顶部地址文字）
    const clouds: CloudPuff[] = [];
    const cloudTotal = isFog ? (isDay ? 10 : 5) : isOvercast ? 11 : isRain || isPartlyCloudy ? 8 : isClearSun ? 4 : 6;
    for (let i = 0; i < cloudTotal; i++) {
      const layer = i % 3;
      clouds.push({
        x: Math.random() * (width || 410),
        y: !isDay
          ? 148 + layer * 105 + Math.random() * 48
          : isFog
            ? 118 + layer * 110 + Math.random() * 55
            : 46 + layer * 44 + Math.random() * 34,
        rx: (isFog ? 130 : 76 + Math.random() * 72) * (1 + layer * 0.25),
        ry: (isFog ? 44 : 24 + Math.random() * 20) * (1 + layer * 0.18),
        vx: (isFog ? 0.14 : 0.24 + layer * 0.18 + Math.random() * 0.14) * windFactor,
        alpha: !isDay
          ? isFog
            ? 0.14 + layer * 0.04
            : 0.1 + layer * 0.04
          : isFog
            ? 0.28 + layer * 0.07
            : isOvercast
              ? 0.36 + layer * 0.1
              : 0.2 + layer * 0.06,
        layer,
        phase: Math.random() * Math.PI * 2,
      });
    }

    // 2. 晴天细腻阳光散射斑驳光斑（Dappled Bokeh，沿右上至左下斜射路径散布）
    const bokehSpots: BokehSpot[] = [];
    if (isDay && !isRain && !isSnow && !isOvercast && !isFog && !isWindy) {
      const spotCount = isClearSun ? 18 : 9;
      for (let i = 0; i < spotCount; i++) {
        const t = i / spotCount;
        bokehSpots.push({
          x: (width || 410) * (0.94 - t * 0.78 + (Math.random() - 0.5) * 0.18),
          y: (height || 560) * (0.08 + t * 0.72 + (Math.random() - 0.5) * 0.14),
          r: 10 + Math.random() * 26,
          phase: Math.random() * Math.PI * 2,
          speed: 0.55 + Math.random() * 0.75,
          warm: i % 3 !== 0,
        });
      }
    }

    // 3. 大风流线
    const windStreaks: WindStreak[] = [];
    if (isWindy) {
      for (let i = 0; i < 13; i++) {
        windStreaks.push({
          x: Math.random() * (width || 410),
          y: 35 + Math.random() * ((height || 460) * 0.72),
          len: 70 + Math.random() * 96,
          vx: 3.6 + Math.random() * 3.4,
          amp: 4 + Math.random() * 6,
          alpha: 0.24 + Math.random() * 0.28,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    // 4. 天象主粒子
    const particles: Particle[] = [];
    if (isRain) {
      const isGentleDrizzle = kind === 'drizzle' || (kind === 'rain' && precip < 0.4);
      const rainCount = kind === 'heavy-rain' || precip >= 8 ? 96 : isGentleDrizzle ? 36 : 72;
      for (let i = 0; i < rainCount; i++) {
        particles.push({
          x: Math.random() * ((width || 410) + 90),
          y: Math.random() * (height || 520),
          vx: (isGentleDrizzle ? -1.0 : -1.6) * windFactor,
          vy: isGentleDrizzle ? 5.2 + Math.random() * 3.0 : 7.0 + Math.random() * 4.8,
          size: isGentleDrizzle ? 9 + Math.random() * 8 : 14 + Math.random() * 14,
          alpha: isGentleDrizzle ? 0.26 + Math.random() * 0.26 : 0.42 + Math.random() * 0.4,
          phase: Math.random() * Math.PI * 2,
          kind: 'rain',
        });
      }
    } else if (isSleet) {
      for (let i = 0; i < 36; i++) {
        particles.push({
          x: Math.random() * (width || 410),
          y: Math.random() * (height || 520),
          vx: (Math.random() - 0.5) * 0.85,
          vy: 0.9 + Math.random() * 1.5,
          size: 2.0 + Math.random() * 3.4,
          alpha: 0.6 + Math.random() * 0.35,
          phase: Math.random() * Math.PI * 2,
          kind: 'snow',
        });
      }
      for (let i = 0; i < 26; i++) {
        particles.push({
          x: Math.random() * ((width || 410) + 90),
          y: Math.random() * (height || 520),
          vx: -1.1 * windFactor,
          vy: 5.5 + Math.random() * 3.2,
          size: 10 + Math.random() * 9,
          alpha: 0.28 + Math.random() * 0.26,
          phase: Math.random() * Math.PI * 2,
          kind: 'rain',
        });
      }
    } else if (isSnow) {
      for (let i = 0; i < 66; i++) {
        particles.push({
          x: Math.random() * (width || 410),
          y: Math.random() * (height || 520),
          vx: (Math.random() - 0.5) * 0.85,
          vy: 0.8 + Math.random() * 1.4,
          size: 2.0 + Math.random() * 3.6,
          alpha: 0.62 + Math.random() * 0.36,
          phase: Math.random() * Math.PI * 2,
          kind: 'snow',
        });
      }
    } else if (!isDay) {
      for (let i = 0; i < 52; i++) {
        particles.push({
          x: Math.random() * (width || 410),
          y: 12 + Math.random() * ((height || 520) * 0.62),
          vx: 0.04,
          vy: 0,
          size: 1.1 + Math.random() * 2.1,
          alpha: 0.38 + Math.random() * 0.6,
          phase: Math.random() * Math.PI * 2,
          kind: 'star',
        });
      }
    } else if (isWindy) {
      for (let i = 0; i < 18; i++) {
        particles.push({
          x: Math.random() * (width || 410),
          y: Math.random() * ((height || 520) * 0.8),
          vx: 2.8 + Math.random() * 2.4,
          vy: 0.4 + Math.random() * 0.9,
          size: 3.2 + Math.random() * 2.4,
          alpha: 0.5 + Math.random() * 0.35,
          phase: Math.random() * Math.PI * 2,
          kind: 'leaf',
        });
      }
    } else if (!isOvercast && !isFog) {
      const moteCount = isClearSun ? 38 : 16;
      for (let i = 0; i < moteCount; i++) {
        particles.push({
          x: Math.random() * (width || 410),
          y: 18 + Math.random() * ((height || 520) * 0.78),
          vx: (0.22 + Math.random() * 0.3) * windFactor,
          vy: -0.14 - Math.random() * 0.22,
          size: 2.0 + Math.random() * 2.8,
          alpha: 0.4 + Math.random() * 0.42,
          phase: Math.random() * Math.PI * 2,
          kind: 'mote',
        });
      }
      if (isClearSun) {
        for (let i = 0; i < 8; i++) {
          particles.push({
            x: Math.random() * (width || 410),
            y: Math.random() * ((height || 520) * 0.75),
            vx: (0.45 + Math.random() * 0.32) * windFactor,
            vy: 0.24 + Math.random() * 0.32,
            size: 2.6 + Math.random() * 1.9,
            alpha: 0.45 + Math.random() * 0.32,
            phase: Math.random() * Math.PI * 2,
            kind: 'petal',
          });
        }
      }
    }

    let tick = 0;
    let flashAlpha = 0;
    let meteor: Meteor | null = null;

    const render = () => {
      tick += 0.02;
      ctx.clearRect(0, 0, width, height);

      // 1. 晴天 / 少云：细腻丁达尔阳光光束 + 叶隙散射斑驳光斑（Dappled Bokeh）
      if (isDay && !isRain && !isSnow && !isOvercast && !isFog && !isWindy) {
        const strength = isClearSun ? 1 : 0.45;
        const rays = [
          { ox: width * 0.82, w: 108, ang: 0.36, phase: 0 },
          { ox: width * 0.94, w: 76, ang: 0.44, phase: 1.7 },
          { ox: width * 0.66, w: 62, ang: 0.3, phase: 3.1 },
          { ox: width * 0.74, w: 42, ang: 0.25, phase: 4.5 },
        ];
        ctx.save();
        for (const r of rays) {
          const sway = Math.sin(tick * 0.55 + r.phase) * 14;
          const op = (0.14 + 0.07 * Math.sin(tick * 0.9 + r.phase)) * strength;
          const grad = ctx.createLinearGradient(r.ox + sway, -10, r.ox - 150 + sway, height * 0.88);
          grad.addColorStop(0, `rgba(255, 248, 218, ${op * 1.55})`);
          grad.addColorStop(0.55, `rgba(255, 236, 186, ${op * 0.72})`);
          grad.addColorStop(1, 'rgba(255, 244, 214, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(r.ox - r.w * 0.45 + sway, -15);
          ctx.lineTo(r.ox + r.w * 0.45 + sway, -15);
          ctx.lineTo(r.ox - height * r.ang + r.w * 0.95 + sway, height * 0.92);
          ctx.lineTo(r.ox - height * r.ang - r.w * 0.95 + sway, height * 0.92);
          ctx.closePath();
          ctx.fill();
        }

        // 细腻散射斑驳光斑（像阳光穿过树叶投射的柔焦圆斑）
        for (const s of bokehSpots) {
          const shimmer = 0.45 + 0.55 * Math.sin(tick * s.speed + s.phase);
          const bx = s.x + Math.sin(tick * 0.45 + s.phase) * 6;
          const by = s.y + Math.cos(tick * 0.4 + s.phase) * 4;
          const op = (s.warm ? 0.16 : 0.12) * shimmer * strength;
          const bg = ctx.createRadialGradient(bx, by, 1, bx, by, s.r);
          if (s.warm) {
            bg.addColorStop(0, `rgba(255, 250, 224, ${op * 1.4})`);
            bg.addColorStop(0.58, `rgba(252, 224, 152, ${op * 0.68})`);
            bg.addColorStop(1, 'rgba(252, 224, 152, 0)');
          } else {
            bg.addColorStop(0, `rgba(255, 255, 248, ${op * 1.25})`);
            bg.addColorStop(0.65, `rgba(255, 245, 220, ${op * 0.45})`);
            bg.addColorStop(1, 'rgba(255, 245, 220, 0)');
          }
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(bx, by, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 2. 雷雨云层微闪
      if (isThunder) {
        if (Math.random() < 0.007 && flashAlpha <= 0.01) flashAlpha = 0.32;
        if (flashAlpha > 0.005) {
          ctx.fillStyle = `rgba(246, 251, 255, ${flashAlpha})`;
          ctx.fillRect(0, 0, width, height);
          flashAlpha *= 0.86;
        }
      }

      // 3. 分层浮云 / 轻纱雾带
      for (const c of clouds) {
        c.x += c.vx;
        if (c.x - c.rx * 1.2 > width) c.x = -c.rx * 1.2;
        const bobY = c.y + Math.sin(tick * 0.6 + c.phase) * 3.5;
        const grad = ctx.createRadialGradient(c.x, bobY, 4, c.x, bobY, c.rx);
        const rgb = !isDay
          ? '180, 206, 226'
          : isFog
            ? '246, 248, 250'
            : isRain
              ? '186, 206, 218'
              : isOvercast
                ? '214, 222, 228'
                : '255, 253, 247';
        grad.addColorStop(0, `rgba(${rgb}, ${c.alpha})`);
        grad.addColorStop(0.5, `rgba(${rgb}, ${c.alpha * 0.54})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(c.x, bobY, c.rx, c.ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. 大风飘逸流线
      if (isWindy) {
        ctx.save();
        for (const ws of windStreaks) {
          ws.x += ws.vx;
          if (ws.x - ws.len > width + 20) {
            ws.x = -ws.len - Math.random() * 60;
            ws.y = 30 + Math.random() * (height * 0.72);
          }
          const wg = ctx.createLinearGradient(ws.x - ws.len, ws.y, ws.x, ws.y);
          wg.addColorStop(0, 'rgba(255,255,255,0)');
          wg.addColorStop(0.65, `rgba(255,255,255,${ws.alpha})`);
          wg.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = wg;
          ctx.lineWidth = 1.7;
          ctx.lineCap = 'round';
          ctx.beginPath();
          const midY = ws.y + Math.sin(tick * 2.2 + ws.phase) * ws.amp;
          ctx.moveTo(ws.x - ws.len, ws.y);
          ctx.quadraticCurveTo(ws.x - ws.len * 0.5, midY, ws.x, ws.y - 3);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. 夜晚偶发流星
      if (!isDay && !isRain && !isSnow) {
        if (!meteor && Math.random() < 0.007) {
          meteor = {
            x: width * (0.35 + Math.random() * 0.6),
            y: 12 + Math.random() * 55,
            vx: -4.2 - Math.random() * 2.2,
            vy: 1.9 + Math.random() * 1.2,
            len: 36 + Math.random() * 28,
            alpha: 0.85,
          };
        }
        if (meteor) {
          meteor.x += meteor.vx;
          meteor.y += meteor.vy;
          meteor.alpha *= 0.96;
          const mg = ctx.createLinearGradient(
            meteor.x,
            meteor.y,
            meteor.x - meteor.vx * 6,
            meteor.y - meteor.vy * 6
          );
          mg.addColorStop(0, `rgba(255, 248, 226, ${meteor.alpha})`);
          mg.addColorStop(1, 'rgba(255, 248, 226, 0)');
          ctx.strokeStyle = mg;
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(meteor.x, meteor.y);
          ctx.lineTo(meteor.x - meteor.vx * 6, meteor.y - meteor.vy * 6);
          ctx.stroke();
          if (meteor.alpha < 0.04 || meteor.x < -40 || meteor.y > height * 0.7) meteor = null;
        }
      }

      // 6. 主气象粒子
      for (const p of particles) {
        if (p.kind === 'mote') {
          p.x += p.vx + Math.sin(tick * 1.1 + p.phase) * 0.22;
          p.y += p.vy + Math.cos(tick * 0.9 + p.phase) * 0.14;
          if (p.x > width + 14) p.x = -14;
          if (p.y < -14) {
            p.y = height * 0.84;
            p.x = Math.random() * width;
          }
          const glow = p.alpha * (0.55 + 0.45 * Math.sin(tick * 2.2 + p.phase));
          const g = ctx.createRadialGradient(p.x, p.y, 0.3, p.x, p.y, p.size * 3.0);
          g.addColorStop(0, `rgba(255, 250, 232, ${glow})`);
          g.addColorStop(0.42, `rgba(244, 206, 134, ${glow * 0.58})`);
          g.addColorStop(1, 'rgba(244, 206, 134, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 3.0, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'petal' || p.kind === 'leaf') {
          p.x += p.vx + Math.sin(tick * 1.5 + p.phase) * (p.kind === 'leaf' ? 0.65 : 0.35);
          p.y += p.vy + Math.cos(tick * 1.2 + p.phase) * 0.22;
          if (p.x > width + 18 || p.y > height * 0.88) {
            p.x = -14;
            p.y = Math.random() * (height * 0.65);
          }
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(tick * (p.kind === 'leaf' ? 1.8 : 0.8) + p.phase);
          ctx.fillStyle =
            p.kind === 'leaf'
              ? `rgba(88, 128, 108, ${p.alpha})`
              : `rgba(255, 248, 236, ${p.alpha})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 1.45, p.size * 0.52, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (p.kind === 'rain') {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y > height * 0.92) {
            if (Math.random() < 0.22 && ripplesRef.current.length < 14) {
              ripplesRef.current.push({
                x: p.x,
                y: height * (0.72 + Math.random() * 0.16),
                r: 1.5,
                maxR: 16 + Math.random() * 14,
                alpha: 0.45,
              });
            }
            p.y = -p.size;
            p.x = Math.random() * (width + 90);
          }
          ctx.strokeStyle = `rgba(214, 236, 248, ${p.alpha})`;
          ctx.lineWidth = 1.3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + p.vx * 1.7, p.y + p.size);
          ctx.stroke();
        } else if (p.kind === 'snow') {
          p.x += p.vx + Math.sin(tick * 1.5 + p.phase) * 0.6;
          p.y += p.vy;
          if (p.y > height + 8) {
            p.y = -8;
            p.x = Math.random() * width;
          }
          ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'star') {
          const twinkle = p.alpha * (0.35 + 0.65 * Math.sin(tick * 2.4 + p.phase));
          ctx.fillStyle = `rgba(255, 247, 224, ${twinkle})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 7. 水面涟漪
      const nextRipples: Ripple[] = [];
      for (const r of ripplesRef.current) {
        r.r += 0.9;
        r.alpha *= 0.945;
        if (r.r < r.maxR && r.alpha > 0.02) {
          ctx.strokeStyle = `rgba(232, 244, 252, ${r.alpha})`;
          ctx.lineWidth = 1.35;
          ctx.beginPath();
          ctx.ellipse(r.x, r.y, r.r, r.r * 0.44, 0, 0, Math.PI * 2);
          ctx.stroke();
          nextRipples.push(r);
        }
      }
      ripplesRef.current = nextRipples;

      // 8. 点击星尘绽放
      const nextBursts: Particle[] = [];
      for (const b of burstsRef.current) {
        b.x += b.vx;
        b.y += b.vy;
        b.vx *= 0.955;
        b.vy *= 0.955;
        b.life = (b.life || 0) + 1;
        const ratio = 1 - b.life / (b.maxLife || 40);
        if (ratio > 0.02) {
          ctx.fillStyle = `rgba(255, 243, 206, ${ratio * b.alpha})`;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.size * ratio, 0, Math.PI * 2);
          ctx.fill();
          nextBursts.push(b);
        }
      }
      burstsRef.current = nextBursts;
    };

    const drawFrame = () => {
      rafId = 0;
      if (disposed) return;
      render();
      if (!pausedRef.current && !disposed) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const scheduleIfActive = () => {
      if (!disposed && !pausedRef.current && rafId === 0) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };
    resumeRef.current = scheduleIfActive;

    // 无论是否暂停，首帧立刻绘出静态天象底帧，相邻城滑入时与激活态视觉 100% 连续无闪亮
    initialized = true;
    render();
    if (!pausedRef.current) {
      rafId = requestAnimationFrame(drawFrame);
    }
    return () => {
      disposed = true;
      resumeRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [code, wxKey, isDay, windSpeed, precip]);

  const triggerSkyBloom = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    ripplesRef.current.push({ x, y, r: 4, maxR: 54, alpha: 0.72 });
    ripplesRef.current.push({ x, y, r: 1, maxR: 34, alpha: 0.5 });
    for (let i = 0; i < 14; i++) {
      const ang = (Math.PI * 2 * i) / 14 + Math.random() * 0.25;
      const spd = 1.0 + Math.random() * 1.8;
      burstsRef.current.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.4 + Math.random() * 2.0,
        alpha: 0.9,
        phase: 0,
        life: 0,
        maxLife: 34 + Math.random() * 16,
        kind: 'burst',
      });
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={triggerSkyBloom}
      aria-hidden="true"
      className="absolute inset-0 z-[5] h-full w-full cursor-pointer"
    />
  );
}
