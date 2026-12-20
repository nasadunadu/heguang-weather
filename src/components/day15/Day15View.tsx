import { ChevronRight, CloudRain, Droplets, Gauge, Sun, Sunrise, Thermometer, Wind } from 'lucide-react';
import { useState } from 'react';
import { getWeatherInfo } from '../../constants/weather';
import type { WeatherBundle } from '../../types/weather';
import {
  formatDateParts,
  getRelativeDayLabel,
  getTodayYmdInTz,
  uvLevelZh,
  windDirToZh,
  windSpeedToLevel,
} from '../../utils/format';
import { BrandHeader } from '../common/BrandHeader';
import { WeatherIcon } from '../common/WeatherIcon';
import { Day15MultiColumn, type Day15ChartMode } from './Day15MultiColumn';

interface Day15ViewProps {
  bundle: WeatherBundle;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  canGoBack: boolean;
  loading: boolean;
  onBack: () => void;
  onOpenCities: () => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
  onGoScenic: () => void;
}

function getLunarDateLabel(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    const fmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'long', day: 'numeric' });
    return `农历 ${fmt.format(dt)}`;
  } catch {
    return '';
  }
}

export function Day15View({
  bundle,
  selectedDate,
  onSelectDate,
  canGoBack,
  loading,
  onBack,
  onOpenCities,
  onOpenSettings,
  onRefresh,
  onGoScenic,
}: Day15ViewProps) {
  const { daily16, yesterday, current } = bundle;
  const [chartMode, setChartMode] = useState<Day15ChartMode>('line');

  const days15 = daily16.slice(0, 15);
  const selectedIdx = Math.max(
    0,
    days15.findIndex((d) => d.date === selectedDate)
  );
  const selDay = days15[selectedIdx] || days15[0];
  const todayYmd = getTodayYmdInTz(bundle.timezone);
  const isSelToday = selDay.date === todayYmd;
  const selDateParts = formatDateParts(selDay.date);
  const selWmo = getWeatherInfo(selDay.code, selDay.wxKey);
  const selNightWmo = getWeatherInfo(selDay.nightCode, selDay.nightWxKey);
  const condPhrase =
    selWmo.shortText === selNightWmo.shortText
      ? selWmo.text
      : `${selWmo.shortText}转${selNightWmo.shortText}`;
  const lunarText = getLunarDateLabel(selDay.date);
  const displayHumidity = isSelToday
    ? current.humidity
    : typeof selDay.humidity === 'number' && Number.isFinite(selDay.humidity)
      ? Math.round(selDay.humidity)
      : Math.round((current.humidity + 60) / 2);
  const displayAppMin = isSelToday ? Math.min(selDay.appMin, current.apparent) : selDay.appMin;
  const displayAppMax = isSelToday ? Math.max(selDay.appMax, current.apparent) : selDay.appMax;

  return (
    <div className="pb-content-safe">
      <BrandHeader
        bundle={bundle}
        mode="editorial"
        canGoBack={canGoBack}
        loading={loading}
        onBack={onBack}
        onOpenCities={onOpenCities}
        onOpenSettings={onOpenSettings}
        onRefresh={onRefresh}
        onSelectAlertDate={onSelectDate}
      />

      <div className="space-y-3.5 px-3.5 pt-3.5">
        {/* 主卡：15天预报（内置「折线 | 柱状」切换按钮，1:1 复刻墨迹核心交互） */}
        <section className="paper-card overflow-hidden rounded-[22px]">
          <div className="flex items-center justify-between px-4 pt-3.5 pb-1">
            <div className="flex items-center gap-2">
              <span className="h-4 w-1 rounded-full bg-[var(--accent-terracotta)]" aria-hidden="true" />
              <h1 className="text-[16px] font-semibold text-[var(--ink-primary)]">15天预报</h1>
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl bg-[var(--seg-track)] p-0.5 text-[12.5px]">
              <button
                type="button"
                onClick={() => setChartMode('line')}
                className={`rounded-lg px-3 py-1 font-medium transition ${
                  chartMode === 'line'
                    ? 'border border-[var(--accent-celadon)]/35 bg-[var(--seg-thumb)] text-[var(--accent-celadon)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                折线
              </button>
              <button
                type="button"
                onClick={() => setChartMode('bar')}
                className={`rounded-lg px-3 py-1 font-medium transition ${
                  chartMode === 'bar'
                    ? 'border border-[var(--accent-celadon)]/35 bg-[var(--seg-thumb)] text-[var(--accent-celadon)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                柱状
              </button>
            </div>
          </div>

          <Day15MultiColumn
            yesterday={yesterday}
            daily16={daily16}
            selectedDate={selDay.date}
            onSelectDate={(dt) => onSelectDate(dt)}
            timezone={bundle.timezone}
            mode={chartMode}
          />
        </section>

        {/* 选中日大气详情卡（融合参考图 2 的大温差主视 + 农历 + 湿度/紫外线/气压三栏 + 四格细节） */}
        <section className="paper-card overflow-hidden rounded-[22px]">
          {/* 上半柔青瓷大数字概览区（深色：夜官窑青釉 #1B2D37 → #151E25） */}
          <div className="bg-gradient-to-b from-[#e4eff2] to-[#f4f7f8] px-4 pt-4 pb-4 text-center dark:from-[#1B2D37] dark:to-[#151E25]">
            <div className="flex items-center justify-center gap-3">
              <WeatherIcon code={selDay.code} wxKey={selDay.wxKey} size={44} />
              <div className="font-serif-editorial text-[42px] leading-none font-normal tracking-tight text-[var(--ink-primary)]">
                {Math.round(selDay.tmax)}/{Math.round(selDay.tmin)}
                <span className="ml-0.5 font-sans text-[18px] align-top">°C</span>
              </div>
            </div>

            <div className="mt-2 text-[15.5px] font-medium text-[var(--ink-primary)]">
              {condPhrase}
              <span className="mx-2 opacity-35">|</span>
              降水概率 {selDay.prob}%{selDay.precip >= 0.5 ? `（${selDay.precip}mm）` : ''}
            </div>
            <div className="mt-1 text-[14px] text-[var(--ink-secondary)]">
              {windDirToZh(selDay.windDir)} {windSpeedToLevel(selDay.windMax)}级
              <span className="mx-2 opacity-35">·</span>
              {selDateParts.zhDate} {getRelativeDayLabel(selDay.date, bundle.timezone)}
              {lunarText ? ` ${lunarText}` : ''}
            </div>

            {/* 三列核心指标（今日：湿度 / 紫外线 / 气压；未来日：真实预报湿度 / 紫外线 / 当日降水量） */}
            <div className="mt-4 grid grid-cols-3 divide-x divide-[#d3e2e7] rounded-2xl bg-[#FFFFFF]/75 py-2.5 dark:divide-[var(--border-hairline)] dark:border dark:border-[rgba(190,214,226,0.05)] dark:bg-[var(--bg-card-soft)] dark:shadow-[var(--well-inset)]">
              <div className="flex flex-col items-center">
                <Droplets className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
                <div className="mt-1 text-[15px] font-semibold text-[var(--ink-primary)]">
                  {displayHumidity}%
                </div>
                <div className="text-[12px] text-[var(--ink-muted)]">湿度</div>
              </div>
              <div className="flex flex-col items-center">
                <Sun className="h-4 w-4 text-[var(--accent-ochre)]" aria-hidden="true" />
                <div className="mt-1 text-[15px] font-semibold text-[var(--ink-primary)]">
                  {uvLevelZh(selDay.uvMax)} {selDay.uvMax}
                </div>
                <div className="text-[12px] text-[var(--ink-muted)]">紫外线</div>
              </div>
              {isSelToday ? (
                <div className="flex flex-col items-center">
                  <Gauge className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
                  <div className="mt-1 text-[15px] font-semibold text-[var(--ink-primary)]">
                    {Math.round(current.pressure)}
                  </div>
                  <div className="text-[12px] text-[var(--ink-muted)]">气压 hPa</div>
                </div>
              ) : (
                <div className="flex flex-col items-center">
                  <CloudRain className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
                  <div className="mt-1 text-[15px] font-semibold text-[var(--ink-primary)]">
                    {selDay.precip.toFixed(1)} mm
                  </div>
                  <div className="text-[12px] text-[var(--ink-muted)]">降水量</div>
                </div>
              )}
            </div>
          </div>

          {/* 下半补充指标 + 6 模型共识入口 */}
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="paper-card-soft rounded-2xl p-2.5 text-center">
                <div className="inline-flex items-center gap-1 text-[12px] text-[var(--ink-muted)]">
                  <Thermometer className="h-3.5 w-3.5 text-[var(--accent-terracotta)]" aria-hidden="true" />
                  体感
                </div>
                <div className="mt-1 text-[14px] font-semibold text-[var(--ink-primary)]">
                  {Math.round(displayAppMin)}°~{Math.round(displayAppMax)}°
                </div>
              </div>
              <div className="paper-card-soft rounded-2xl p-2.5 text-center">
                <div className="inline-flex items-center gap-1 text-[12px] text-[var(--ink-muted)]">
                  <Wind className="h-3.5 w-3.5 text-[var(--accent-celadon)]" aria-hidden="true" />
                  风速
                </div>
                <div className="mt-1 text-[14px] font-semibold text-[var(--ink-primary)]">
                  {selDay.windMax} km/h
                </div>
              </div>
              <div className="paper-card-soft rounded-2xl p-2.5 text-center">
                <div className="inline-flex items-center gap-1 text-[12px] text-[var(--ink-muted)]">
                  <Sunrise className="h-3.5 w-3.5 text-[var(--accent-ochre)]" aria-hidden="true" />
                  日出落
                </div>
                <div className="mt-1 text-[13px] font-semibold text-[var(--ink-primary)]">
                  {selDay.sunrise}/{selDay.sunset}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onGoScenic}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#d9e5e8] bg-[var(--bg-card-tint)] px-3.5 py-2.5 text-left text-[13px] text-[var(--ink-secondary)] transition hover:opacity-90 dark:border-[var(--border-hairline)]"
            >
              <span className="leading-snug">
                朝霞晚霞 · 沿海潮汐观景预报
              </span>
              <span className="flex shrink-0 items-center gap-1 font-medium text-[var(--accent-celadon)]">
                <span>进入观景</span>
                <ChevronRight className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
