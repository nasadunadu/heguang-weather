import { ArrowDown, ArrowUp } from 'lucide-react';
import { getWmoInfo, type WmoInfo } from '../../constants/weather';
import type { HistoricalDayPoint } from '../../services/historicalApi';
import type { Daily40Point, WeatherStats40 } from '../../types/weather';
import { formatDateParts } from '../../utils/format';
import { WeatherIcon } from '../common/WeatherIcon';
import { isRainDay40 } from './Day40Chart';

interface Day40FeaturedCardProps {
  day: Daily40Point;
  stats: WeatherStats40;
  isCooling?: boolean;
  historical?: HistoricalDayPoint | null;
}

interface CardTheme {
  bg: string;
  border: string;
  dateColor: string;
  subColor: string;
  badgeBg: string;
  badgeText: string;
  iconHalo: string;
  highColor: string;
  lowColor: string;
  meanBg: string;
  meanText: string;
  motif: 'sun' | 'cloud' | 'rain' | 'snow' | 'history';
  motifColor: string;
}

function resolveCardTheme(kind: WmoInfo['kind'], isRain: boolean, isHistory: boolean): CardTheme {
  if (isHistory) {
    return {
      bg: 'linear-gradient(135deg, #FFFBF0 0%, #F8EED8 54%, #FBF5E8 100%)',
      border: '#E5CFA8',
      dateColor: '#5B3F14',
      subColor: '#8B6B38',
      badgeBg: 'rgba(196, 146, 69, 0.16)',
      badgeText: '#7D5416',
      iconHalo: 'rgba(255, 250, 238, 0.85)',
      highColor: '#C45B2C',
      lowColor: '#2E6E8A',
      meanBg: 'rgba(196, 146, 69, 0.14)',
      meanText: '#6F4B14',
      motif: 'history',
      motifColor: '#C99648',
    };
  }

  if (kind === 'snow') {
    return {
      bg: 'linear-gradient(135deg, #F5F9FF 0%, #E7F0FA 55%, #F2F6FC 100%)',
      border: '#C8DCEF',
      dateColor: '#1E3C5C',
      subColor: '#567391',
      badgeBg: 'rgba(67, 121, 184, 0.13)',
      badgeText: '#2A5D96',
      iconHalo: 'rgba(255, 255, 255, 0.86)',
      highColor: '#C45E38',
      lowColor: '#1D6296',
      meanBg: 'rgba(67, 121, 184, 0.12)',
      meanText: '#255282',
      motif: 'snow',
      motifColor: '#5B92C9',
    };
  }

  if (isRain || kind === 'drizzle' || kind === 'rain' || kind === 'heavy-rain' || kind === 'thunder') {
    return {
      bg: 'linear-gradient(135deg, #F2F9FF 0%, #E2F1FC 52%, #EFF6FA 100%)',
      border: '#BDDDF2',
      dateColor: '#153F5E',
      subColor: '#4A728F',
      badgeBg: 'rgba(30, 136, 229, 0.13)',
      badgeText: '#146BB8',
      iconHalo: 'rgba(255, 255, 255, 0.86)',
      highColor: '#C96236',
      lowColor: '#176BA8',
      meanBg: 'rgba(30, 136, 229, 0.12)',
      meanText: '#145C96',
      motif: 'rain',
      motifColor: '#2B8AD8',
    };
  }

  if (kind === 'sun') {
    return {
      bg: 'linear-gradient(135deg, #FFFBF1 0%, #FDEFD6 54%, #FBF6EA 100%)',
      border: '#EED6AE',
      dateColor: '#4E3418',
      subColor: '#8B6842',
      badgeBg: 'rgba(216, 136, 46, 0.14)',
      badgeText: '#A65D14',
      iconHalo: 'rgba(255, 252, 242, 0.88)',
      highColor: '#CE5724',
      lowColor: '#2B728E',
      meanBg: 'rgba(214, 132, 46, 0.13)',
      meanText: '#945112',
      motif: 'sun',
      motifColor: '#E0973A',
    };
  }

  if (kind === 'partly') {
    return {
      bg: 'linear-gradient(135deg, #F8FBF9 0%, #EBF5F7 52%, #F9F5EB 100%)',
      border: '#CFE2E7',
      dateColor: '#1E3C48',
      subColor: '#56727E',
      badgeBg: 'rgba(42, 106, 128, 0.12)',
      badgeText: '#1F6078',
      iconHalo: 'rgba(255, 255, 255, 0.88)',
      highColor: '#CC6032',
      lowColor: '#1F6D8F',
      meanBg: 'rgba(34, 98, 128, 0.11)',
      meanText: '#1D5670',
      motif: 'cloud',
      motifColor: '#4A8DA6',
    };
  }

  // 阴天 / 雾
  return {
    bg: 'linear-gradient(135deg, #F6F8F8 0%, #EAEFF2 54%, #F5F4EE 100%)',
    border: '#D3DFE4',
    dateColor: '#243A45',
    subColor: '#5D727D',
    badgeBg: 'rgba(72, 104, 120, 0.12)',
    badgeText: '#3A5868',
    iconHalo: 'rgba(255, 255, 255, 0.85)',
    highColor: '#C96337',
    lowColor: '#276B8A',
    meanBg: 'rgba(62, 104, 124, 0.11)',
    meanText: '#2A556A',
    motif: 'cloud',
    motifColor: '#6E8EA0',
  };
}

function CardMotif({ motif, color }: { motif: CardTheme['motif']; color: string }) {
  if (motif === 'sun') {
    return (
      <svg
        viewBox="0 0 180 120"
        className="pointer-events-none absolute -top-2 -right-2 h-[116px] w-[176px] opacity-[0.22]"
        aria-hidden="true"
      >
        <circle cx="144" cy="24" r="56" fill={color} fillOpacity="0.22" />
        <circle cx="144" cy="24" r="38" fill="none" stroke={color} strokeWidth="1.2" strokeDasharray="3 4" />
        <circle cx="144" cy="24" r="22" fill={color} fillOpacity="0.24" />
        <path d="M52 104 Q96 84 148 96 T190 88" fill="none" stroke={color} strokeWidth="1.1" strokeOpacity="0.45" />
      </svg>
    );
  }

  if (motif === 'rain') {
    return (
      <svg
        viewBox="0 0 180 120"
        className="pointer-events-none absolute -top-1 -right-1 h-[116px] w-[176px] opacity-[0.22]"
        aria-hidden="true"
      >
        <circle cx="148" cy="20" r="46" fill={color} fillOpacity="0.16" />
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.6">
          <line x1="112" y1="14" x2="102" y2="38" />
          <line x1="130" y1="10" x2="118" y2="42" />
          <line x1="148" y1="16" x2="137" y2="46" />
          <line x1="164" y1="22" x2="154" y2="48" />
          <line x1="124" y1="54" x2="115" y2="76" />
          <line x1="144" y1="56" x2="136" y2="78" />
        </g>
        <path d="M68 106 Q112 92 158 102" fill="none" stroke={color} strokeWidth="1.1" strokeOpacity="0.4" />
      </svg>
    );
  }

  if (motif === 'snow') {
    return (
      <svg
        viewBox="0 0 180 120"
        className="pointer-events-none absolute -top-1 -right-1 h-[116px] w-[176px] opacity-[0.24]"
        aria-hidden="true"
      >
        <circle cx="144" cy="24" r="48" fill={color} fillOpacity="0.14" />
        <g fill={color} fillOpacity="0.65">
          <circle cx="116" cy="24" r="2.2" />
          <circle cx="138" cy="18" r="2.8" />
          <circle cx="158" cy="34" r="2.1" />
          <circle cx="128" cy="48" r="1.9" />
          <circle cx="152" cy="58" r="2.5" />
        </g>
        <path d="M138 12 V24 M132 18 H144" stroke={color} strokeWidth="1.2" strokeLinecap="round" />
        <path d="M152 52 V64 M146 58 H158" stroke={color} strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    );
  }

  if (motif === 'history') {
    return (
      <svg
        viewBox="0 0 180 120"
        className="pointer-events-none absolute -top-1 -right-1 h-[116px] w-[176px] opacity-[0.22]"
        aria-hidden="true"
      >
        <rect x="114" y="10" width="54" height="54" rx="14" fill="none" stroke={color} strokeWidth="1.2" strokeDasharray="3 3" />
        <circle cx="141" cy="37" r="18" fill={color} fillOpacity="0.18" />
        <path d="M62 104 Q112 88 168 100" fill="none" stroke={color} strokeWidth="1.2" strokeOpacity="0.45" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 180 120"
      className="pointer-events-none absolute -top-1 -right-1 h-[116px] w-[176px] opacity-[0.2]"
      aria-hidden="true"
    >
      <path
        d="M84 38 C92 22, 118 20, 128 32 C139 24, 162 28, 166 44 C174 48, 174 62, 160 64 L92 64 C78 64, 74 48, 84 38 Z"
        fill={color}
        fillOpacity="0.22"
      />
      <path d="M56 102 Q104 86 164 98" fill="none" stroke={color} strokeWidth="1.2" strokeOpacity="0.45" />
    </svg>
  );
}

export function Day40FeaturedCard({ day, stats, isCooling = false, historical }: Day40FeaturedCardProps) {
  const isHist = Boolean(historical);
  const code = historical ? historical.code : day.code;
  const wmo = getWmoInfo(code);
  const rain = !isHist && isRainDay40(day);
  const theme = resolveCardTheme(wmo.kind, rain, isHist);

  const dateStr = historical ? historical.targetDate : day.date;
  const parts = formatDateParts(dateStr);
  const tmax = Math.round(historical ? historical.tmax : day.tmax);
  const tmin = Math.round(historical ? historical.tmin : day.tmin);
  const tmean = historical ? historical.tmean : day.tmean;

  // 计算当日 [tmin, tmax] 在 40 天全周期温域中的相对色带区间
  const rangeMin = Math.min(stats.minDay.tmin, tmin) - 1;
  const rangeMax = Math.max(stats.maxDay.tmax, tmax) + 1;
  const rangeSpan = Math.max(8, rangeMax - rangeMin);
  const leftPct = Math.max(0, Math.min(82, ((tmin - rangeMin) / rangeSpan) * 100));
  const widthPct = Math.max(14, Math.min(100 - leftPct, ((tmax - tmin) / rangeSpan) * 100));

  const statusBadge = isHist
    ? { label: '去年同期实况', bg: '#E6CFA6', text: '#6D4A14' }
    : day.dayIndex === 1
      ? { label: '今日 · 第1天', bg: '#1F6782', text: '#FFFFFF' }
      : day.dayIndex === 2
        ? { label: '明日 · 第2天', bg: '#2B7A96', text: '#FFFFFF' }
        : rain
          ? { label: `降水日 · 第${day.dayIndex}天`, bg: '#1E88E5', text: '#FFFFFF' }
          : isCooling
            ? { label: `降温日 · 第${day.dayIndex}天`, bg: '#7A6898', text: '#FFFFFF' }
            : { label: `第 ${day.dayIndex} 天`, bg: theme.badgeBg, text: theme.badgeText };

  return (
    <div
      className="relative overflow-hidden rounded-[22px] border px-3.5 py-3 shadow-[0_6px_18px_-12px_rgba(30,60,76,0.22)] transition-all duration-300"
      style={{
        background: theme.bg,
        borderColor: theme.border,
      }}
    >
      {/* 右上雅致气象氛围纹饰 */}
      <CardMotif motif={theme.motif} color={theme.motifColor} />

      {/* 顶部微彩装饰线 */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[3px] opacity-75"
        style={{
          background: isHist
            ? 'linear-gradient(90deg, #D5A85C 0%, #EBD3A2 65%, transparent 100%)'
            : rain
              ? 'linear-gradient(90deg, #1E88E5 0%, #6BB8F2 65%, transparent 100%)'
              : wmo.kind === 'sun'
                ? 'linear-gradient(90deg, #DE8A38 0%, #F2C478 65%, transparent 100%)'
                : 'linear-gradient(90deg, #2D7896 0%, #86BBD0 65%, transparent 100%)',
        }}
      />

      {/* 顶行：醒目衬线日期 + 星期徽章 + 右侧语义彩标（窄屏零挤压） */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
          <span
            className="font-serif-editorial text-[21px] leading-none font-bold tracking-tight tabular-nums"
            style={{ color: theme.dateColor }}
          >
            {parts.zhDate}
          </span>
          <span
            className="rounded-md px-1.5 py-0.5 text-[11px] leading-none font-semibold"
            style={{ background: theme.badgeBg, color: theme.badgeText }}
          >
            {parts.weekday}
          </span>
        </div>

        <span
          className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] leading-tight font-semibold shadow-2xs"
          style={{ background: statusBadge.bg, color: statusBadge.text }}
        >
          {statusBadge.label}
        </span>
      </div>

      {/* 主视觉行：左（柔光大图标 + 天气汉字 + 模型来源） / 右（暖红最高温 + 清蓝最低温 + 相对温条） */}
      <div className="relative z-10 mt-2.5 flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-2xl border border-white/85 shadow-[0_4px_12px_-6px_rgba(32,64,84,0.2)]"
            style={{ background: theme.iconHalo }}
          >
            <WeatherIcon code={code} size={34} />
          </div>

          <div className="min-w-0">
            <div className="truncate text-[17px] leading-tight font-bold" style={{ color: theme.dateColor }}>
              {wmo.text}
            </div>
            <div className="mt-1 truncate text-[11.5px] leading-none" style={{ color: theme.subColor }}>
              {isHist
                ? `参考去年 ${historical!.sourceDate}`
                : day.tier === 'deterministic'
                  ? '6模型融合精报'
                  : 'EC46 51成员集合'}
            </div>
          </div>
        </div>

        {/* 右侧：精致双温主视觉（最高温 + 最低温 + 40天相对温条） */}
        <div className="shrink-0 text-right">
          <div className="flex items-end justify-end gap-2 tabular-nums">
            <div className="flex flex-col items-end">
              <span className="text-[9.5px] leading-none font-medium opacity-75" style={{ color: theme.highColor }}>
                最高
              </span>
              <div className="mt-0.5 flex items-baseline gap-0.5">
                <ArrowUp className="h-3 w-3 shrink-0 self-center opacity-85" style={{ color: theme.highColor }} aria-hidden="true" />
                <span
                  className="font-serif-editorial text-[24px] leading-none font-bold"
                  style={{ color: theme.highColor }}
                >
                  {tmax}°
                </span>
              </div>
            </div>

            <span className="mb-0.5 text-[14px] opacity-25" style={{ color: theme.dateColor }}>
              /
            </span>

            <div className="flex flex-col items-end">
              <span className="text-[9.5px] leading-none font-medium opacity-75" style={{ color: theme.lowColor }}>
                最低
              </span>
              <div className="mt-0.5 flex items-baseline gap-0.5">
                <ArrowDown className="h-3 w-3 shrink-0 self-center opacity-85" style={{ color: theme.lowColor }} aria-hidden="true" />
                <span
                  className="font-serif-editorial text-[21px] leading-none font-semibold"
                  style={{ color: theme.lowColor }}
                >
                  {tmin}°
                </span>
              </div>
            </div>
          </div>

          {/* 均温芯片 + 40天全周期相对温标色带 */}
          <div className="mt-1.5 flex items-center justify-end gap-1.5">
            <span
              className="rounded-full px-1.5 py-0.5 text-[10.5px] leading-none font-semibold tabular-nums"
              style={{ background: theme.meanBg, color: theme.meanText }}
            >
              均 {tmean.toFixed(1)}°
            </span>
            <div
              className="relative h-[5px] w-[62px] overflow-hidden rounded-full bg-white/80 ring-1 ring-black/5"
              title={`当日 ${tmin}°~${tmax}° 在未来40天温域中的位置`}
            >
              <div
                className="absolute inset-y-0 rounded-full"
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  background: 'linear-gradient(90deg, #4AA0C8 0%, #D97A42 100%)',
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
