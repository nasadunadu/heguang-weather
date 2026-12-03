import { CloudRain, Wind } from 'lucide-react';
import { useState } from 'react';
import { getWmoInfo } from '../../constants/weather';
import type { WeatherBundle } from '../../types/weather';
import { windDirToZh, windSpeedToLevel } from '../../utils/format';
import { ModalSheet } from '../common/ModalSheet';
import { WeatherIcon } from '../common/WeatherIcon';

interface HourlyDetailModalProps {
  open: boolean;
  bundle: WeatherBundle;
  onClose: () => void;
}

type HourlyTab = 'temp' | 'hum_wind' | 'aqi';

export function HourlyDetailModal({ open, bundle, onClose }: HourlyDetailModalProps) {
  const [tab, setTab] = useState<HourlyTab>('temp');
  const { hourly48, aqi, location } = bundle;
  const rows = hourly48.slice(0, 24);

  return (
    <ModalSheet
      open={open}
      title="24–48小时逐时详情"
      subtitle={`${location.name} · 实时空气质量与逐时演变`}
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* 国标空气质量细项卡 */}
        <section className="paper-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] text-[var(--ink-muted)]">
                空气质量（{aqi.source === 'qweather' ? '和风国控站' : 'CAMS → 国标 HJ 633-2012'}）
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-serif-editorial text-[32px] font-semibold text-[var(--ink-primary)]">
                  {aqi.cnAqi}
                </span>
                <span className="rounded-full bg-[var(--accent-jade-soft)] px-2.5 py-0.5 text-[13px] font-semibold text-[var(--accent-jade)]">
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
              <div key={k} className="rounded-xl bg-[var(--bg-card-soft)] py-2.5">
                <div className="text-[12.5px] font-medium text-[var(--ink-muted)]">{k}</div>
                <div className="mt-0.5 text-[16px] font-bold tabular-nums text-[var(--ink-primary)]">{v}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 指标切换条 */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#ebe6dc] p-1 text-[12px]">
          {(
            [
              ['temp', '气温 & 降水'],
              ['hum_wind', '湿度 & 风力'],
              ['aqi', '小时 AQI'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded-xl py-1.5 font-medium transition ${
                tab === k ? 'bg-white text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 24 小时逐时精细清单 */}
        <div className="paper-card divide-y divide-[var(--border-hairline)] overflow-hidden rounded-2xl">
          {rows.map((h, i) => {
            const wmo = getWmoInfo(h.code);
            const isRain =
              wmo.kind === 'drizzle' ||
              wmo.kind === 'rain' ||
              wmo.kind === 'heavy-rain' ||
              wmo.kind === 'thunder' ||
              h.precip >= 0.25 ||
              h.prob >= 45;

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

                {/* 中：图标 + 天象状态 + 仅下雨时提醒 */}
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <WeatherIcon code={h.code} isNight={!h.isDay} size={24} />
                  <span className="truncate text-[14.5px] font-medium text-[var(--ink-primary)]">
                    {wmo.shortText}
                  </span>
                  {tab === 'temp' && isRain && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#e2f2fc] px-2 py-0.5 text-[11.5px] font-semibold text-[#1565B0]">
                      <CloudRain className="h-3 w-3" aria-hidden="true" />
                      <span>{h.precip >= 0.3 ? `${h.precip.toFixed(1)}mm` : '有雨'}</span>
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

                {tab === 'aqi' && (
                  <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                    <span className="text-[12px] text-[var(--ink-muted)]">国标 AQI</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                        h.aqi <= 50
                          ? 'bg-[#dceee5] text-[#336b55]'
                          : h.aqi <= 100
                            ? 'bg-[#efe2c4] text-[#8a6423]'
                            : 'bg-[#f4d7cb] text-[#9b492c]'
                      }`}
                    >
                      {h.aqi}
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
