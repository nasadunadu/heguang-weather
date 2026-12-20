import { useId } from 'react';
import { resolveEmblemDescriptor } from '../../constants/atmosphere';
import { getWeatherInfo } from '../../constants/weather';
import type { WxKey } from '../../types/weather';

interface HeroWeatherEmblemProps {
  code: number;
  wxKey?: WxKey;
  isDay: boolean;
  windSpeed?: number;
  size?: number;
  celestialSuppressed?: boolean;
}

/**
 * 首屏独立大号艺术天气 ICON 图腾（全天象 9 大艺术表现）：
 * - 晴天：多圈暖金旋转光冕大太阳 + 散射光晕
 * - 多云：暖阳半掩双层通透白玉云
 * - 阴天：层次水墨银灰流云
 * - 下雨（小雨/中雨/暴雨）：立体青靛雨云 + 晶莹坠落雨丝
 * - 雷电（雷阵雨）：深靛雷暴云 + 金色闪烁闪电 + 急雨
 * - 下雪：冰蓝雪云 + 旋转六瓣冰晶雪花 + 飘雪粒
 * - 大风：三道灵动青岚流线风带 + 飞叶
 * - 雾/霾：三层柔雾轻纱波纹
 * - 晴夜/多云夜：金银弯月 + 呼吸星芒
 */
export function HeroWeatherEmblem({
  code,
  wxKey,
  isDay,
  windSpeed = 0,
  size = 92,
  celestialSuppressed = false,
}: HeroWeatherEmblemProps) {
  const uid = useId().replace(/:/g, '');
  const { kind } = getWeatherInfo(code, wxKey);
  const descriptor = resolveEmblemDescriptor(code, wxKey, isDay, windSpeed, celestialSuppressed);
  const { variant, discCount } = descriptor;

  if (variant === 'none') {
    return null;
  }

  // 1a. 夜间（原画已有月时，多云夜/阴夜仅绘流云、零月牙）
  if (variant === 'night-drift-cloud') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible drop-shadow-[0_10px_22px_rgba(14,32,58,0.28)]"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        <path
          d="M28 72 H74 A12 12 0 0 0 75 48 A17 17 0 0 0 44 43 A13 13 0 0 0 28 72 Z"
          fill="#DCE7F3"
          fillOpacity="0.82"
          className="hero-cloud-drift"
        />
      </svg>
    );
  }

  // 1b. 夜间（晴夜 / 多云夜，原画无月）
  if (variant === 'night-moon' || variant === 'night-moon-cloud') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible drop-shadow-[0_10px_22px_rgba(14,32,58,0.28)]"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`mGlow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFF5CC" stopOpacity="0.48" />
            <stop offset="60%" stopColor="#BFD9F5" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#BFD9F5" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`moon-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFF7D4" />
            <stop offset="100%" stopColor="#E6C87A" />
          </linearGradient>
        </defs>
        <circle cx="52" cy="46" r="44" fill={`url(#mGlow-${uid})`} className="hero-sun-breathe" />
        <path
          d="M58 20 A24 24 0 1 0 78 60 A19 19 0 1 1 58 20 Z"
          fill={`url(#moon-${uid})`}
          className="hero-moon-rock"
        />
        {/* 错峰闪烁星芒 */}
        <g fill="#FFF9E6">
          <path
            d="M24 24 L26 29 L31 31 L26 33 L24 38 L22 33 L17 31 L22 29 Z"
            className="hero-star-1"
          />
          <circle cx="77" cy="27" r="2.2" className="hero-star-2" />
          <circle cx="30" cy="70" r="1.6" className="hero-star-3" />
        </g>
        {kind !== 'sun' && (
          <path
            d="M34 76 H74 A11 11 0 0 0 75 54 A15 15 0 0 0 47 50 A12 12 0 0 0 34 76 Z"
            fill="#DCE7F3"
            fillOpacity="0.82"
            className="hero-cloud-drift"
          />
        )}
      </svg>
    );
  }

  // 2. 雷电 / 雷阵雨
  if (variant === 'thunder') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible drop-shadow-[0_12px_20px_rgba(24,42,64,0.3)]"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`thCloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8CA4B8" />
            <stop offset="100%" stopColor="#49657B" />
          </linearGradient>
          <linearGradient id={`bolt-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFE57A" />
            <stop offset="100%" stopColor="#F59E2D" />
          </linearGradient>
        </defs>
        <path
          d="M25 60 H76 A14 14 0 0 0 77 32 A21 21 0 0 0 37 26 A16 16 0 0 0 25 60 Z"
          fill={`url(#thCloud-${uid})`}
          className="hero-cloud-drift"
        />
        <polygon
          points="54,48 41,69 51,69 45,89 65,63 54,63"
          fill={`url(#bolt-${uid})`}
          className="hero-lightning"
        />
        <g stroke="#B8DEF2" strokeWidth="2.4" strokeLinecap="round" opacity="0.9">
          <line x1="30" y1="65" x2="26" y2="77" className="hero-rain-fast-1" />
          <line x1="39" y1="71" x2="35" y2="83" className="hero-rain-fast-2" />
          <line x1="72" y1="65" x2="68" y2="77" className="hero-rain-fast-3" />
        </g>
      </svg>
    );
  }

  // 3. 下雨（小雨 / 中雨 / 暴雨）
  if (variant === 'rain') {
    const heavy = kind === 'heavy-rain';
    const rainCls = (slot: 1 | 2 | 3 | 4) => (heavy ? `hero-rain-fast-${slot}` : `hero-rain-${slot}`);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible drop-shadow-[0_12px_20px_rgba(26,56,78,0.26)]"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`rCloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E6F1F7" />
            <stop offset="100%" stopColor="#8DB3C8" />
          </linearGradient>
        </defs>
        <path
          d="M24 58 H76 A14 14 0 0 0 77 30 A21 21 0 0 0 37 24 A16 16 0 0 0 24 58 Z"
          fill={`url(#rCloud-${uid})`}
          className="hero-cloud-drift"
        />
        {/* 晶莹斜坠水滴 */}
        <g fill="#6EC1E6">
          <path
            d="M34 62 C36.5 66.5 37.5 69.5 37.5 71.5 A3.5 3.5 0 1 1 30.5 71.5 C30.5 69.5 31.5 66.5 34 62 Z"
            className={rainCls(1)}
          />
          <path
            d="M51 64 C53.8 69 55 72.2 55 74.4 A4 4 0 1 1 47 74.4 C47 72.2 48.2 69 51 64 Z"
            className={rainCls(2)}
          />
          <path
            d="M68 62 C70.5 66.5 71.5 69.5 71.5 71.5 A3.5 3.5 0 1 1 64.5 71.5 C64.5 69.5 65.5 66.5 68 62 Z"
            className={rainCls(3)}
          />
          {heavy && (
            <path
              d="M42 66 C44 69.5 45 72 45 73.6 A3 3 0 1 1 39 73.6 C39 72 40 69.5 42 66 Z"
              className={rainCls(4)}
            />
          )}
        </g>
      </svg>
    );
  }

  // 4. 下雪
  if (variant === 'snow') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible drop-shadow-[0_10px_18px_rgba(74,116,154,0.22)]"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`sCloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#C8DFEE" />
          </linearGradient>
        </defs>
        <path
          d="M24 55 H76 A13 13 0 0 0 77 29 A20 20 0 0 0 38 24 A15 15 0 0 0 24 55 Z"
          fill={`url(#sCloud-${uid})`}
          className="hero-cloud-drift"
        />
        {/* 精致旋转六瓣冰晶主雪花 + 轻微风中摇曳（内外分组隔离平移与旋转轴） */}
        <g className="hero-snow-sway">
          <g
            stroke="#5C9AC7"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            className="hero-snow-spin"
          >
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <g key={deg} transform={`rotate(${deg} 50 74)`}>
                <line x1="50" y1="74" x2="50" y2="62" />
                <path d="M47.4 66.2 L50 63.6 L52.6 66.2" />
              </g>
            ))}
            <circle cx="50" cy="74" r="2.6" fill="#FFFFFF" stroke="#5C9AC7" strokeWidth="1.6" />
          </g>
        </g>
        <g fill="#FFFFFF" stroke="#7CB3DA" strokeWidth="1.2">
          <circle cx="31" cy="65" r="2.8" className="hero-snow-f1" />
          <circle cx="70" cy="66" r="2.6" className="hero-snow-f2" />
          <circle cx="39" cy="75" r="2.1" className="hero-snow-f3" />
          <circle cx="62" cy="76" r="2.2" className="hero-snow-f4" />
        </g>
      </svg>
    );
  }

  // 5. 大风
  if (variant === 'wind') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible drop-shadow-[0_8px_16px_rgba(32,76,88,0.16)]"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        {/* 柔和风轨底线 */}
        <g fill="none" stroke="#2D6E7E" strokeWidth="3.6" strokeLinecap="round" opacity="0.22">
          <path d="M16 38 H66 C76 38 78 24 68 22 C61 21 58 27 61 31" />
          <path d="M12 54 H78 C88 54 90 40 80 38" />
          <path d="M22 70 H60 C70 70 72 82 62 84 C56 85 53 80 56 76" />
        </g>
        {/* 连续奔涌的高光风带流线 */}
        <g fill="none" stroke="#2D6E7E" strokeWidth="3.6" strokeLinecap="round">
          <path
            d="M16 38 H66 C76 38 78 24 68 22 C61 21 58 27 61 31"
            pathLength={100}
            opacity="0.92"
            className="hero-wind-1"
          />
          <path
            d="M12 54 H78 C88 54 90 40 80 38"
            pathLength={100}
            opacity="0.82"
            className="hero-wind-2"
          />
          <path
            d="M22 70 H60 C70 70 72 82 62 84 C56 85 53 80 56 76"
            pathLength={100}
            opacity="0.88"
            className="hero-wind-3"
          />
        </g>
        {/* 翻飞竹叶装饰 */}
        <ellipse cx="78" cy="62" rx="5.5" ry="2.4" fill="#4D8E74" className="hero-leaf-1" />
        <ellipse cx="64" cy="44" rx="4.2" ry="1.8" fill="#5CA084" className="hero-leaf-2" />
      </svg>
    );
  }

  // 6. 雾 / 霾（原画有日月时隐藏雾中光盘，仅保留三道轻纱雾丝）
  if (variant === 'fog-disc' || variant === 'fog-strands-only') {
    const hazeColor = isDay ? '#F2C879' : '#EAE0B8';
    const showFogDisc = variant === 'fog-disc';
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        {showFogDisc && (
          <>
            <defs>
              <radialGradient id={`fogGlow-${uid}`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor={hazeColor} stopOpacity="0.45" />
                <stop offset="100%" stopColor={hazeColor} stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle cx="54" cy="36" r="28" fill={`url(#fogGlow-${uid})`} className="hero-sun-breathe" />
            <circle cx="54" cy="36" r="15.5" fill={hazeColor} className="hero-fog-sun" />
          </>
        )}
        <g fill="none" stroke="#6E8694" strokeWidth="4.2" strokeLinecap="round">
          <path d="M18 48 Q38 42 54 48 T84 48" className="hero-fog-1" />
          <path d="M14 62 Q36 56 54 62 T86 62" className="hero-fog-2" />
          <path d="M24 76 Q44 71 60 76 T82 76" className="hero-fog-3" />
        </g>
      </svg>
    );
  }

  // 7. 阴天（或原画有日时的白昼多云降级双层流云）
  if (variant === 'overcast') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible drop-shadow-[0_10px_18px_rgba(44,68,84,0.16)]"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`ovBack-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D7E2EA" />
            <stop offset="100%" stopColor="#9FB3C2" />
          </linearGradient>
          <linearGradient id={`ovFront-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#CBD8E2" />
          </linearGradient>
        </defs>
        <path
          d="M34 52 H78 A11 11 0 0 0 79 30 A16 16 0 0 0 49 25 A12 12 0 0 0 34 52 Z"
          fill={`url(#ovBack-${uid})`}
          opacity="0.88"
          className="hero-cloud-drift-rev"
        />
        <path
          d="M18 72 H74 A14 14 0 0 0 75 44 A21 21 0 0 0 35 38 A16 16 0 0 0 18 72 Z"
          fill={`url(#ovFront-${uid})`}
          className="hero-cloud-drift"
        />
      </svg>
    );
  }

  // 8. 多云（暖阳半掩通透白玉云）
  if (variant === 'partly-sun') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="overflow-visible drop-shadow-[0_10px_20px_rgba(204,136,56,0.2)]"
        data-emblem-variant={variant}
        data-emblem-disc-count={discCount}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`pSun-${uid}`} cx="38%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#FFF5C2" />
            <stop offset="55%" stopColor="#F8BE58" />
            <stop offset="100%" stopColor="#E68A38" />
          </radialGradient>
          <linearGradient id={`pCloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#E3EDF2" />
          </linearGradient>
        </defs>
        {/* 后方暖阳光晕、慢旋短芒与柔和日核 */}
        <circle cx="62" cy="36" r="28" fill="#FCD684" fillOpacity="0.32" className="hero-sun-breathe" />
        <g
          stroke="#F5B44C"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.82"
          className="hero-sun-spin"
        >
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line
              key={deg}
              x1="62"
              y1="15"
              x2="62"
              y2="11"
              transform={`rotate(${deg} 62 36)`}
            />
          ))}
        </g>
        <circle cx="62" cy="36" r="17.5" fill={`url(#pSun-${uid})`} className="hero-sun-core" />
        {/* 前方柔和白玉云 */}
        <path
          d="M18 74 H72 A14 14 0 0 0 73 46 A20 20 0 0 0 35 41 A16 16 0 0 0 18 74 Z"
          fill={`url(#pCloud-${uid})`}
          className="hero-cloud-drift"
        />
      </svg>
    );
  }

  // 9. 晴天：大号艺术太阳图腾（旋转光冕 + 多层暖金光晕 + 散射斑驳光粒）
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 104 104"
      className="overflow-visible drop-shadow-[0_10px_24px_rgba(232,150,52,0.28)]"
      data-emblem-variant={variant}
      data-emblem-disc-count={discCount}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`sunHalo-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFF6D1" stopOpacity="0.72" />
          <stop offset="50%" stopColor="#F9C665" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#F9C665" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`sunCore-${uid}`} cx="36%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#FFFBE0" />
          <stop offset="48%" stopColor="#FBC35A" />
          <stop offset="100%" stopColor="#E48436" />
        </radialGradient>
      </defs>

      {/* 外围温暖漫射光环 */}
      <circle cx="52" cy="52" r="50" fill={`url(#sunHalo-${uid})`} className="hero-sun-breathe" />

      {/* 流畅旋转的 12 道艺术光冕（fill-box 居中旋转轴，iOS WebKit 稳定无偏心） */}
      <g
        stroke="#F6B24A"
        strokeWidth="2.8"
        strokeLinecap="round"
        opacity="0.92"
        className="hero-sun-spin"
      >
        {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg, idx) => (
          <line
            key={deg}
            x1="52"
            y1={idx % 2 === 0 ? 22 : 23}
            x2="52"
            y2={idx % 2 === 0 ? 11 : 16}
            transform={`rotate(${deg} 52 52)`}
          />
        ))}
      </g>

      {/* 主太阳内核与内高光 */}
      <g className="hero-sun-core">
        <circle cx="52" cy="52" r="23" fill={`url(#sunCore-${uid})`} />
        <ellipse cx="45" cy="44" rx="7" ry="4.5" transform="rotate(-28 45 44)" fill="#FFFFFF" fillOpacity="0.45" />
      </g>

      {/* 散射斑驳微浮光点 */}
      <circle cx="16" cy="84" r="4.2" fill="#FFF4CF" className="hero-bokeh-1" />
      <circle cx="28" cy="92" r="2.4" fill="#FBD37D" className="hero-bokeh-2" />
    </svg>
  );
}
