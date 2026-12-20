import { CloudRain, Snowflake, Wind } from 'lucide-react';
import { useState } from 'react';
import { getWeatherInfo } from '../../constants/weather';
import { getHourlyPrecipTag } from '../../services/weatherEvents';
import type { AirQuality, WeatherBundle } from '../../types/weather';
import { windDirToZh, windSpeedToLevel } from '../../utils/format';
import { ModalSheet } from '../common/ModalSheet';
import { WeatherIcon } from '../common/WeatherIcon';

interface HourlyDetailModalProps {
  open: boolean;
  bundle: WeatherBundle;
  onClose: () => void;
}

type HourlyTab = 'temp' | 'hum_wind';

function aqiBadgeClass(colorKey: AirQuality['colorKey']): string {
  if (colorKey === 'jade') {
    return 'bg-[#dceee5] text-[#2f6b55] dark:bg-[#243B3A] dark:text-[#75D2A8] dark:border dark:border-[#365B52]';
  }
  if (colorKey === 'ochre') {
    return 'bg-[#efe2c4] text-[#8a6423] dark:bg-[#363830] dark:text-[#E4C068] dark:border dark:border-[#5B553C]';
  }
  if (colorKey === 'amber') {
    return 'bg-[#f4d7cb] text-[#9b492c] dark:bg-[#38322F] dark:text-[#EF9D63] dark:border dark:border-[#5F493A]';
  }
  if (colorKey === 'rose') {
    return 'bg-[#f6d0ce] text-[#a13630] dark:bg-[#382D31] dark:text-[#EF7A6E] dark:border dark:border-[#5F3D3E]';
  }
  if (colorKey === 'purple') {
    return 'bg-[#ebe0f2] text-[#6d3d80] dark:bg-[#333142] dark:text-[#CE93DC] dark:border dark:border-[#544663]';
  }
  return 'bg-[#efd6dc] text-[#7a2e3e] dark:bg-[#4B222F] dark:text-[#EA95A1] dark:border dark:border-[#5D464F]';
}

export function HourlyDetailModal({ open, bundle, onClose }: HourlyDetailModalProps) {
  const [tab, setTab] = useState<HourlyTab>('temp');
  const { hourly48, aqi, location } = bundle;
  const rows = hourly48.slice(0, 24);

  return (
    <ModalSheet
      open={open}
      title="24小时逐时详情"
      subtitle={`${location.name} · 实时空气质量与逐时演变`}
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* 国标空气质量实况细项卡（单条真实实测，不伪造 24 行静态重复逐时 AQI） */}
        <section className="paper-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] text-[var(--ink-muted)]">
                实时空气质量（{aqi.source === 'qweather' ? '和风国控站' : 'CAMS → 国标 HJ 633-2012'}）
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-serif-editorial text-[32px] font-semibold text-[var(--ink-primary)]">
                  {aqi.cnAqi}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${aqiBadgeClass(aqi.colorKey)}`}>
                  {aqi.level}
                </span>
              </div>
            </div>
            <p className="max-w-[168px] text-right text-[13px] leading-snug text-[var(--ink-secondary)]">
              {aqi.desc}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            {[
              ['PM2.5', `${aqi.pm25}`],
              ['PM10', `${aqi.pm10}`],
              ['臭氧 O₃', `${aqi.ozone}`],
              ['NO₂', `${aqi.no2}`],
            ].map(([k, v]) => (
              <div key={k} className="paper-card-soft rounded-xl py-2.5">
                <div className="text-[12.5px] font-medium text-[var(--ink-muted)]">{k}</div>
                <div className="mt-0.5 text-[16px] font-bold tabular-nums text-[var(--ink-primary)]">{v}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 指标切换条 */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[var(--seg-track)] p-1 text-[12px]">
          {(
            [
              ['temp', '气温 & 降水'],
              ['hum_wind', '湿度 & 风力'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded-xl py-1.5 font-medium transition ${
                tab === k ? 'bg-[var(--seg-thumb)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 24 小时逐时精细清单 */}
        <div className="paper-card divide-y divide-[var(--border-hairline)] overflow-hidden rounded-2xl">
          {rows.map((h, i) => {
            const wmo = getWeatherInfo(h.code, h.wxKey);
            const precipTag = getHourlyPrecipTag(h);

            return (
              <div key={h.time} className="flex items-center gap-3 px-4 py-3 text-[14px]">
                {/* 左：固定宽时间 */}
                <span
                  className={`w-14 shrink-0 text-[15px] font-semibold tabular-nums ${
                    i === 0 ? 'text-[var(--accent-celadon)]' : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {h.hourLabel}
                </span>

                {/* 中：图标 + 天象状态 + 相态降水提醒 */}
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <WeatherIcon code={h.code} wxKey={h.wxKey} isNight={!h.isDay} size={24} />
                  <span className="truncate text-[14.5px] font-medium text-[var(--ink-primary)]">
                    {wmo.shortText}
                  </span>
                  {tab === 'temp' && precipTag.show && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#e2f2fc] px-2 py-0.5 text-[11.5px] font-semibold text-[#1565B0] dark:bg-[var(--precip-soft)] dark:text-[var(--precip-heavy)]">
                      {precipTag.isSnowLike ? (
                        <Snowflake className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <CloudRain className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{h.precip >= 0.3 ? `${h.precip.toFixed(1)}mm` : precipTag.label}</span>
                    </span>
                  )}
                </div>

                {/* 右：突出主气温 + 体感（单行舒展绝不折行） */}
                {tab === 'temp' && (
                  <div className="flex shrink-0 items-baseline gap-2 whitespace-nowrap tabular-nums">
                    <span className="text-[17px] font-bold text-[var(--ink-primary)]">
                      {h.temp}°
                    </span>
                    <span className="text-[12.5px] text-[var(--ink-muted)]">
                      体感 {Math.round(h.apparent)}°
                    </span>
                  </div>
                )}

                {tab === 'hum_wind' && (
                  <div className="flex shrink-0 items-center gap-3 whitespace-nowrap text-[13px] tabular-nums">
                    <span className="text-[var(--accent-celadon)]">湿 {h.humidity}%</span>
                    <span className="inline-flex items-center gap-1 text-[var(--ink-primary)]">
                      <Wind className="h-3.5 w-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                      {windDirToZh(h.windDir)} {windSpeedToLevel(h.wind)}级
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </ModalSheet>
  );
}
