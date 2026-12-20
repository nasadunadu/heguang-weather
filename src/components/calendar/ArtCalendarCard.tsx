import { Download, Maximize2, Sparkles } from 'lucide-react';
import { getWmoInfo } from '../../constants/weather';
import { TALISMAN_PALETTES, type TalismanColor } from '../../data/dailyCalendarCatalog';
import type { AlmanacDayDetail } from '../../services/calendarEngine';
import type { DailyForecast } from '../../types/weather';
import { WeatherIcon } from '../common/WeatherIcon';

interface DailyHeroCardProps {
  detail: AlmanacDayDetail;
  dayWeather?: DailyForecast | null;
  cityName?: string;
  isToday: boolean;
}

interface TalismanBlessingCardProps {
  detail: AlmanacDayDetail;
  isToday: boolean;
  isTodayBlessed: boolean;
  isSelectedBlessed: boolean;
  streakDays: number;
  animRunning: boolean;
  onTriggerBlessing: () => void;
  onPreviewTalisman: () => void;
  onJumpToday: () => void;
}

const STAGE_BG_BY_COLOR: Record<TalismanColor, string> = {
  yellow:
    'radial-gradient(circle at 50% 45%, rgba(242,183,29,0.28) 0%, rgba(114,76,12,0.92) 72%, rgba(74,47,7,0.98) 100%)',
  purple:
    'radial-gradient(circle at 50% 45%, rgba(128,58,176,0.34) 0%, rgba(54,19,79,0.94) 72%, rgba(28,9,44,0.98) 100%)',
  green:
    'radial-gradient(circle at 50% 45%, rgba(40,136,102,0.34) 0%, rgba(21,74,56,0.94) 72%, rgba(10,41,31,0.98) 100%)',
  red:
    'radial-gradient(circle at 50% 45%, rgba(202,48,38,0.34) 0%, rgba(120,22,18,0.94) 72%, rgba(72,10,8,0.98) 100%)',
};

/**
 * 单日精巧小景画卷 + 极简公历天气头：
 * - 画卷克制高度（148px），仅保留右上角竖排节气（如「小雪」），不叠农历/干支/方位等冗余信息，
 *   让紧随其后的黄历卡片在第 1 屏即可完整呈现。
 */
export function DailyHeroCard({
  detail,
  dayWeather,
  cityName,
  isToday,
}: DailyHeroCardProps) {
  const { theme } = detail;
  const dayPadded = String(detail.day).padStart(2, '0');
  const termLabel = detail.jieQi || detail.currentTerm;

  return (
    <section className="paper-card overflow-hidden rounded-[20px]">
      {/* 精巧横幅景图：只留清雅竖排节气（如「小雪」） */}
      <div
        className="relative h-[148px] overflow-hidden"
        style={{ background: theme.artFallbackGrad }}
      >
        <img
          src={theme.artSrc}
          alt={theme.artTitle}
          loading="eager"
          decoding="async"
          className="block h-full w-full object-cover"
        />

        <div
          style={{
            writingMode: 'vertical-rl',
            textOrientation: 'upright',
            textShadow: '0 0 12px rgba(255,255,255,0.94)',
          }}
          className="font-serif-editorial absolute top-3.5 right-3.5 text-[22px] font-semibold tracking-[0.18em] text-[#1c2e3a]"
        >
          {termLabel}
        </div>
      </div>

      {/* 极简公历日期 + 当日天气（不重复展示农历/干支/建除，交给下方黄历卡片统一呈现） */}
      <div className="flex items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="font-serif-editorial text-[36px] leading-none font-bold tabular-nums text-[#1c2e3a]">
            {dayPadded}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[14.5px] font-bold text-[#1c2e3a]">
              <span className="tabular-nums">
                {detail.year}年{detail.month}月 · {detail.weekdayLabel}
              </span>
              {isToday && (
                <span className="rounded-full bg-[#faebe7] px-2 py-0.5 text-[11px] font-bold text-[#c24230]">
                  今日
                </span>
              )}
              {detail.holiday && (
                <span className="rounded-full bg-[#c24230] px-2 py-0.5 text-[11px] font-semibold text-white">
                  {detail.holiday.name}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[12px] text-[#788690]">
              {termLabel}时节{cityName ? ` · ${cityName}` : ''}
            </div>
          </div>
        </div>

        {dayWeather && (
          <div className="flex shrink-0 items-center gap-1.5 rounded-2xl bg-[#faf8f3] px-2.5 py-1.5 ring-1 ring-[#ede7db]">
            <WeatherIcon code={dayWeather.code} wxKey={dayWeather.wxKey} className="h-4 w-4" />
            <div className="text-right leading-tight">
              <div className="text-[12.5px] font-bold text-[#1c2e3a]">
                {getWmoInfo(dayWeather.code, dayWeather.wxKey).shortText}
              </div>
              <div className="text-[11.5px] font-semibold tabular-nums text-[#2a6478]">
                {Math.round(dayWeather.tmin)}°~{Math.round(dayWeather.tmax)}°
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * 祈福灵符大画幅精装展台（位于黄历内容下方，支持签到纳福与一键存相册当手机壁纸）
 */
export function TalismanBlessingCard({
  detail,
  isToday,
  isTodayBlessed,
  isSelectedBlessed,
  streakDays,
  animRunning,
  onTriggerBlessing,
  onPreviewTalisman,
  onJumpToday,
}: TalismanBlessingCardProps) {
  const { theme } = detail;
  const palette = TALISMAN_PALETTES[theme.color];
  const blessedVisual = isToday ? isTodayBlessed : isSelectedBlessed;

  return (
    <section className="paper-card overflow-hidden rounded-[22px]">
      {/* 顶栏标题 + 状态胶囊 */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <div className="flex items-center gap-1.5 text-[15px] font-bold text-[var(--ink-primary)]">
          <Sparkles className="h-4 w-4 text-[var(--accent-seal)]" aria-hidden="true" />
          <span>{isToday ? '今日祈福灵符' : `${detail.month}月${detail.day}日灵符`}</span>
        </div>

        <span
          className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
            isToday
              ? isTodayBlessed
                ? 'bg-[var(--accent-celadon-soft)] text-[var(--accent-celadon)]'
                : 'bg-[#faebe7] text-[#c24230] dark:bg-[#3D2F33] dark:text-[#F0806E]'
              : isSelectedBlessed
                ? 'bg-[var(--accent-celadon-soft)] text-[var(--accent-celadon)]'
                : 'bg-[var(--bg-card-soft)] text-[var(--ink-muted)]'
          }`}
        >
          {isToday
            ? isTodayBlessed
              ? `已纳福 · 连签 ${Math.max(1, streakDays)} 天`
              : '待签到纳福'
            : isSelectedBlessed
              ? '当日已落福印'
              : '仅限当日签到'}
        </span>
      </div>

      {/* 大画幅深邃同色精装展台：居中呈现 2:3 高清大灵符，点图即进全屏壁纸鉴赏下载 */}
      <div
        style={{ background: STAGE_BG_BY_COLOR[theme.color] }}
        className="relative mx-3.5 flex flex-col items-center justify-center overflow-hidden rounded-[18px] px-4 py-5"
      >
        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-1.5">
          <span
            style={{ backgroundColor: palette.badgeBg }}
            className="rounded-full border border-white/25 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-xs"
          >
            {palette.label}
          </span>
        </div>

        <button
          type="button"
          onClick={onPreviewTalisman}
          aria-label="全屏鉴赏并下载灵符手机壁纸"
          className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full border border-[#f5d580]/40 bg-black/45 px-2.5 py-1 text-[11.5px] font-medium text-[#ffefc2] backdrop-blur-xs transition active:scale-95"
        >
          <Maximize2 className="h-3 w-3" aria-hidden="true" />
          <span>大图 · 壁纸</span>
        </button>

        <button
          type="button"
          onClick={onPreviewTalisman}
          aria-label={`查看 ${theme.words[0]} 灵符大图并下载壁纸`}
          className="group relative mt-3 w-[222px] max-w-[68%] overflow-hidden rounded-[16px] border border-[#f5d580]/55 bg-[#1a140c] shadow-[0_18px_42px_rgba(0,0,0,0.55)] transition active:scale-[0.985]"
        >
          <img
            src={theme.talismanSrc}
            alt={`${theme.words[0]} · ${theme.motif}`}
            className="block aspect-[2/3] w-full object-cover"
          />
          {blessedVisual && (
            <span className="pointer-events-none absolute right-2.5 bottom-2.5 rounded-md border border-[#ffe096]/85 bg-[#c22e1e]/92 px-2 py-0.5 font-serif-editorial text-[11.5px] font-bold tracking-wider text-[#fff5dd] shadow-md">
              已纳福
            </span>
          )}
        </button>

        <div className="mt-3.5 text-center">
          <div className="font-serif-editorial text-[19px] font-bold tracking-wide text-[#fff3d1]">
            {theme.words[0]} · {theme.motif}
          </div>
          <p className="mt-0.5 text-[12.5px] text-[#f5e3b6]/82">
            {palette.elementTag} · {theme.blessingLine}
          </p>
        </div>
      </div>

      {/* 底部双动线操作栏：祈福签到 + 下载手机壁纸 */}
      <div className="flex items-center gap-2.5 px-4 pt-3 pb-3.5">
        {isToday ? (
          <button
            type="button"
            disabled={animRunning}
            onClick={onTriggerBlessing}
            className={`flex-1 rounded-full px-4 py-2.5 text-[14.5px] font-semibold transition active:scale-[0.97] disabled:opacity-60 ${
              isTodayBlessed
                ? 'bg-[var(--accent-celadon-soft)] text-[var(--accent-celadon)]'
                : 'bg-gradient-to-br from-[#c94c38] to-[#a93221] text-[#FFF1E6] shadow-[0_6px_16px_-6px_rgba(178,56,38,0.55)]'
            }`}
          >
            {isTodayBlessed ? '已纳福 · 再看动画' : '点击祈福签到'}
          </button>
        ) : (
          <button
            type="button"
            onClick={onJumpToday}
            className="flex-1 rounded-full bg-[var(--accent-celadon-soft)] px-4 py-2.5 text-[14px] font-semibold text-[var(--accent-celadon)] transition active:scale-[0.97]"
          >
            回到今日祈福
          </button>
        )}

        <button
          type="button"
          onClick={onPreviewTalisman}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#dfd4bc] bg-[#faf6ec] px-4 py-2.5 text-[14px] font-semibold text-[#7a5410] shadow-xs transition active:scale-[0.97] dark:border-[var(--term-gold-border)] dark:bg-[var(--bg-card-soft)] dark:text-[var(--accent-ochre)] dark:shadow-[var(--well-inset)]"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>存壁纸</span>
        </button>
      </div>
    </section>
  );
}
