import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getWmoInfo } from '../../constants/weather';
import type { SolarTermSpec } from '../../data/solarTermsCatalog';
import type { AlmanacDayDetail } from '../../services/calendarEngine';
import type { DailyForecast } from '../../types/weather';
import { WeatherIcon } from '../common/WeatherIcon';

interface SolarTermHeroHeaderProps {
  detail: AlmanacDayDetail;
  solarTerm: SolarTermSpec | null;
  dayWeather?: DailyForecast | null;
  isToday?: boolean;
  onPrevDay?: () => void;
  onNextDay?: () => void;
}

/** 四角中式细金回纹（仅 24 节气正日专享的宣纸画卷装裱） */
function CornerFret({
  position,
  color,
}: {
  position: 'tl' | 'tr' | 'bl' | 'br';
  color: string;
}) {
  const posClass =
    position === 'tl'
      ? 'top-[6px] left-[6px]'
      : position === 'tr'
        ? 'top-[6px] right-[6px] -scale-x-100'
        : position === 'bl'
          ? 'bottom-[8px] left-[6px] -scale-y-100'
          : 'bottom-[8px] right-[6px] -scale-x-100 -scale-y-100';

  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none absolute z-[3] h-[16px] w-[16px] ${posClass}`}
    >
      <path
        d="M1 17V1H17M4.5 14V4.5H14M4.5 9.5H9.5V4.5"
        stroke={color}
        strokeWidth="1.05"
        strokeLinecap="square"
      />
    </svg>
  );
}

/** 底部居中淡金祥云分隔饰带（仅 24 节气正日专享） */
function CloudDivider({ color }: { color: string }) {
  return (
    <div
      className="pointer-events-none absolute inset-x-4 bottom-0 z-10 flex items-center gap-2"
      aria-hidden="true"
    >
      <div
        className="h-[1px] flex-1"
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${color} 100%)`,
        }}
      />
      <svg viewBox="0 0 44 10" fill="none" className="h-[9px] w-[40px] shrink-0">
        <path
          d="M2 7.5C6.5 7.5 8 3 12 3C14.8 3 15.8 5.2 18.2 5.2C20 5.2 20.5 2 22 2C23.5 2 24 5.2 25.8 5.2C28.2 5.2 29.2 3 32 3C36 3 37.5 7.5 42 7.5"
          stroke={color}
          strokeWidth="1.05"
          strokeLinecap="round"
        />
      </svg>
      <div
        className="h-[1px] flex-1"
        style={{
          background: `linear-gradient(90deg, ${color} 0%, transparent 100%)`,
        }}
      />
    </div>
  );
}

/**
 * 统一 178px 恒定高度万年历头部（节气日与非节气日、单日与月历双态完全等高，0px 跳动）：
 * - 24 节气正日：宋画彩绘专属底图 + 四角淡金回纹 + 底部祥云 + 超大行楷书法大字 + 朱砂竖印 + 精确交节/物候/诗句
 * - 普通非节气日：极素雅淡雾水墨留白（无金框/无红印） + 典雅大号宋体农历日期 + 干支三柱 + 时令雅韵题跋
 */
export function SolarTermHeroHeader({
  detail,
  solarTerm,
  dayWeather,
  isToday = false,
  onPrevDay,
  onNextDay,
}: SolarTermHeroHeaderProps) {
  const dayPadded = String(detail.day).padStart(2, '0');
  const weatherShort = dayWeather ? getWmoInfo(dayWeather.code, dayWeather.wxKey).shortText : '';
  const hasNav = Boolean(onPrevDay && onNextDay);
  const subtitleLead = detail.theme.artSubtitle.split('·')[0]?.trim() || '';

  return (
    <div
      data-calendar-header="fixed-178"
      className={`relative flex h-[178px] flex-col justify-between overflow-hidden px-4 pt-3 pb-3.5 ${
        solarTerm ? '' : 'border-b border-[#f0ebe0]'
      }`}
      style={{
        background: solarTerm ? solarTerm.fallbackGrad : detail.theme.artFallbackGrad,
      }}
    >
      {/* 1. 底图层：节气正日用专属饱满宋画彩绘；普通日用极轻素雅留白底形成明暗仪式感反差 */}
      <img
        src={solarTerm ? solarTerm.artSrc : detail.theme.artSrc}
        alt={solarTerm ? `${solarTerm.name}节气画境` : detail.theme.artTitle}
        loading="eager"
        decoding="async"
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${
          solarTerm ? 'object-right opacity-95' : 'object-center opacity-42'
        }`}
      />

      {/* 2. 宣纸渐层托底：左侧稳稳护字，右侧按节气/普通日控制通透度 */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: solarTerm
            ? 'linear-gradient(90deg, rgba(255,253,248,0.95) 0%, rgba(255,253,248,0.84) 37%, rgba(255,253,248,0.28) 62%, rgba(255,253,248,0.04) 88%, rgba(255,253,248,0) 100%)'
            : 'linear-gradient(90deg, rgba(255,253,248,0.97) 0%, rgba(255,253,248,0.93) 48%, rgba(255,253,248,0.68) 78%, rgba(255,253,248,0.44) 100%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: solarTerm
            ? 'linear-gradient(180deg, rgba(255,253,248,0.14) 0%, rgba(255,253,248,0) 50%, rgba(255,253,248,0.72) 90%, rgba(255,255,255,0.98) 100%)'
            : 'linear-gradient(180deg, rgba(255,253,248,0.28) 0%, rgba(255,253,248,0.06) 54%, rgba(255,253,248,0.82) 92%, rgba(255,255,255,0.98) 100%)',
        }}
      />

      {/* 3. 四角淡金古典回纹细框（仅 24 节气正日点亮） */}
      {solarTerm && (
        <>
          <div
            className="pointer-events-none absolute inset-[6px] bottom-[8px] z-[2] rounded-[13px]"
            style={{
              border: `1px solid ${solarTerm.goldBorderColor}`,
              maskImage:
                'linear-gradient(180deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.65) 82%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(180deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.65) 82%, transparent 100%)',
            }}
            aria-hidden="true"
          />
          <CornerFret position="tl" color={solarTerm.goldBorderColor} />
          <CornerFret position="tr" color={solarTerm.goldBorderColor} />
          <CornerFret position="bl" color={solarTerm.goldBorderColor} />
          <CornerFret position="br" color={solarTerm.goldBorderColor} />
        </>
      )}

      {/* 4. 顶栏行（节气日与普通日像素坐标 100% 锁定对齐） */}
      <div className="relative z-10 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`font-serif-editorial shrink-0 text-[36px] leading-[0.86] font-bold tracking-tight tabular-nums ${
              isToday ? 'text-[#c24230]' : 'text-[#1c2e3a]'
            }`}
            style={{ textShadow: '0 0 10px rgba(255,253,248,0.92)' }}
          >
            {dayPadded}
          </span>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-[15px] leading-none font-bold text-[#1c2e3a] tabular-nums">
                {detail.month}月 · {detail.weekdayFull}
              </span>
              {isToday && (
                <span className="shrink-0 rounded-full bg-[#c24230] px-1.5 py-[2px] text-[10px] leading-none font-bold text-white">
                  今
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-1 whitespace-nowrap text-[11.5px] leading-none font-medium text-[#556774] tabular-nums">
              <span>{detail.year}年</span>
              <span className="opacity-40">·</span>
              <span>第{detail.weekOfYear}周</span>
              {detail.xingZuo && (
                <>
                  <span className="opacity-40">·</span>
                  <span>{detail.xingZuo}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="relative flex shrink-0 items-center">
          {hasNav && (
            <div className="inline-flex items-center rounded-full border border-[#e3dac9]/90 bg-white/85 p-0.5 shadow-2xs backdrop-blur-xs">
              <button
                type="button"
                onClick={onPrevDay}
                aria-label="前一天"
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#485a66] transition active:scale-90 active:bg-[#f2ede3]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="h-3 w-[1px] bg-[#e6dfd2]" aria-hidden="true" />
              <button
                type="button"
                onClick={onNextDay}
                aria-label="后一天"
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#485a66] transition active:scale-90 active:bg-[#f2ede3]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {dayWeather && (
            <div
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white/88 px-2 py-0.5 text-[11.5px] font-semibold text-[#23576a] shadow-2xs ring-1 ring-[#e6dfd2]/85 backdrop-blur-xs ${
                hasNav ? 'absolute top-full right-0 mt-1.5' : ''
              }`}
            >
              <WeatherIcon code={dayWeather.code} className="h-3.5 w-3.5 shrink-0" />
              <span>{weatherShort}</span>
              <span className="tabular-nums">
                {Math.round(dayWeather.tmin)}°~{Math.round(dayWeather.tmax)}°
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 5. 核心视觉主区（等高居中稳落，节气日为海报书法大字，普通日为素雅宋韵农历大字） */}
      {solarTerm ? (
        <div className="relative z-10">
          <div className="flex items-center gap-2">
            <h2
              className="font-term-calligraphy text-[48px] leading-[1.0] font-normal tracking-[0.06em]"
              style={{
                color: solarTerm.inkColor,
                textShadow:
                  '0 0 2px rgba(255,253,248,0.96), 0 0 12px rgba(255,253,248,0.92), 0 2px 10px rgba(255,253,248,0.68)',
              }}
            >
              {solarTerm.name}
            </h2>
            <span
              aria-label={`${solarTerm.sealText}节气印章`}
              className="font-serif-editorial -mt-0.5 inline-flex shrink-0 items-center justify-center rounded-[4px] px-[4px] py-[4.5px] text-[10.5px] leading-none font-bold text-[#fff8ee]"
              style={{
                writingMode: 'vertical-rl',
                letterSpacing: '0.14em',
                backgroundColor: solarTerm.sealBg,
                boxShadow:
                  'inset 0 0 0 1.25px rgba(255, 248, 238, 0.4), 0 2px 6px -2px rgba(184, 60, 46, 0.45)',
              }}
            >
              {solarTerm.sealText}
            </span>
          </div>

          <div
            className="mt-1.5 truncate text-[12px] leading-snug"
            style={{
              textShadow: '0 0 8px rgba(255,253,248,0.96), 0 0 14px rgba(255,253,248,0.85)',
            }}
          >
            <span className="font-serif-editorial text-[13px] font-bold text-[#1c2e3a]">
              农历{detail.lunarFullText}
            </span>
            <span className="mx-1.5 text-[#7c8992]">·</span>
            <span className="font-medium text-[#4b5d69]">
              {detail.ganZhiYear}({detail.zodiac}) · {detail.ganZhiMonth} · {detail.ganZhiDay}
            </span>
          </div>

          <div
            className="mt-1.5 inline-flex max-w-full items-center gap-x-1.5 overflow-hidden whitespace-nowrap rounded-lg border px-2.5 py-[3.5px] text-[11px] leading-snug backdrop-blur-[2px] max-[375px]:gap-x-1 max-[375px]:px-2 max-[375px]:text-[10.5px]"
            style={{
              backgroundColor: 'rgba(255, 253, 248, 0.8)',
              borderColor: solarTerm.goldBorderColor,
            }}
          >
            {detail.jieQiTime && (
              <span
                className="shrink-0 font-semibold tabular-nums"
                style={{ color: solarTerm.accentColor }}
              >
                {detail.jieQiTime} 交节
              </span>
            )}
            {detail.jieQiTime && detail.wuHou && <span className="text-[#9aa6ae]">·</span>}
            {detail.wuHou && (
              <span className="shrink-0 font-medium text-[#3e515e]">一候 {detail.wuHou}</span>
            )}
            {(detail.jieQiTime || detail.wuHou) && solarTerm.poem && (
              <span className="text-[#9aa6ae]">·</span>
            )}
            {solarTerm.poem && (
              <span className="font-serif-editorial truncate text-[#596872]">
                {solarTerm.poem}
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="relative z-10">
          <div className="flex items-center gap-2">
            <span
              className="font-serif-editorial text-[32px] leading-[1.15] font-bold tracking-[0.02em] text-[#1c2e3a]"
              style={{ textShadow: '0 0 10px rgba(255,253,248,0.95)' }}
            >
              农历{detail.lunarFullText}
            </span>
            {detail.holiday && (
              <span className="shrink-0 rounded-full bg-[#faebe7] px-2 py-0.5 text-[10.5px] leading-none font-semibold text-[#c24230]">
                {detail.holiday.name}
              </span>
            )}
            {!detail.holiday && detail.festivals[0] && (
              <span className="shrink-0 rounded-full bg-[#e6f0f3] px-2 py-0.5 text-[10.5px] leading-none font-semibold text-[#2a6478]">
                {detail.festivals[0]}
              </span>
            )}
          </div>

          <div
            className="mt-1.5 truncate text-[12.5px] leading-snug font-medium text-[#526470]"
            style={{ textShadow: '0 0 8px rgba(255,253,248,0.95)' }}
          >
            {detail.ganZhiYear}({detail.zodiac}) · {detail.ganZhiMonth} · {detail.ganZhiDay}
          </div>

          <div className="mt-2 inline-flex max-w-full items-center gap-x-1.5 overflow-hidden whitespace-nowrap rounded-lg border border-[#e9e2d4]/85 bg-white/75 px-2.5 py-[3.5px] text-[11px] leading-snug text-[#5b6c77] backdrop-blur-[2px]">
            <span className="shrink-0 font-semibold text-[#3c5766]">{detail.currentTerm}时节</span>
            <span className="text-[#a6b0b6]">·</span>
            <span className="font-serif-editorial shrink-0 text-[#485a66]">
              {detail.theme.artTitle}
            </span>
            {subtitleLead && (
              <>
                <span className="text-[#a6b0b6]">·</span>
                <span className="truncate text-[#687882]">{subtitleLead}</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* 6. 底部居中淡金祥云饰带（仅 24 节气正日专属） */}
      {solarTerm && <CloudDivider color={solarTerm.goldBorderColor} />}
    </div>
  );
}
