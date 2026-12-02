import {
  Cloud,
  Droplets,
  Eye,
  Flame,
  MapPin,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Waves,
  Wind,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { fetchCoastalTide } from '../../services/marineApi';
import { computeSunGlowForecast, type SunEventKind, type SunGlowTier } from '../../services/sunGlowEngine';
import type { CityLocation, CoastalTideData, WeatherBundle } from '../../types/weather';
import { BrandHeader } from '../common/BrandHeader';
import { CoastalTideCard } from '../home/CoastalTideCard';

interface ScenicViewProps {
  bundle: WeatherBundle;
  canGoBack: boolean;
  loading: boolean;
  onBack: () => void;
  onOpenCities: () => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
  onQuickAddCity: (city: CityLocation) => void;
}

const COASTAL_QUICK_PICKS: CityLocation[] = [
  { id: 'coast-zhoushan', name: '舟山 · 普陀', admin: '浙江省 · 舟山市', lat: 29.985, lon: 122.39 },
  { id: 'coast-qingdao', name: '青岛 · 栈桥', admin: '山东省 · 青岛市', lat: 36.06, lon: 120.32 },
  { id: 'coast-xiamen', name: '厦门 · 环岛路', admin: '福建省 · 厦门市', lat: 24.44, lon: 118.14 },
];

function heroSkyGradient(tier: SunGlowTier, kind: SunEventKind): string {
  if (tier === 'firecloud') {
    return 'linear-gradient(140deg, #331B36 0%, #9E342D 42%, #DF6A34 78%, #F3B05A 100%)';
  }
  if (tier === 'glow') {
    return kind === 'sunrise'
      ? 'linear-gradient(140deg, #273D59 0%, #8A5357 45%, #DC8548 82%, #F3C479 100%)'
      : 'linear-gradient(140deg, #2D2C4A 0%, #99493E 48%, #DE7E41 84%, #F2BE72 100%)';
  }
  if (tier === 'clear') {
    return 'linear-gradient(140deg, #244960 0%, #4E788E 48%, #C49B63 86%, #E8CFA0 100%)';
  }
  return 'linear-gradient(140deg, #2E424F 0%, #526A78 55%, #8DA0AA 100%)';
}

function tierChipCls(tier: SunGlowTier): string {
  switch (tier) {
    case 'firecloud':
      return 'bg-[#fae3dc] text-[#b93b1d]';
    case 'glow':
      return 'bg-[#f8eadf] text-[#b55522]';
    case 'clear':
      return 'bg-[#f4ebd8] text-[#8a6525]';
    case 'cloudy':
      return 'bg-[#eaeef0] text-[#5c6f7c]';
    default:
      return 'bg-[#eceae4] text-[#7c8992]';
  }
}

/**
 * 第 4 Tab「观景 · 专属气象志」：
 * - 融合「莉景天气」专业风光摄影指标与「和光天气」东方宣纸轻雅视觉
 * - 核心模块 1：日出日落 · 朝霞晚霞与火烧云预报（质量/鲜艳度双核、蓝调/黄金时刻轴、三层云量剖面、3 日速览）
 * - 核心模块 2：沿海专属潮汐曲线与赶海指南（靠海自动激活，内陆优雅折叠并提供海滨名城一键尝鲜）
 * - 可持续扩展承接未来所有专属场景气象（云海、观星、赏花等）
 */
export function ScenicView({
  bundle,
  canGoBack,
  loading,
  onBack,
  onOpenCities,
  onOpenSettings,
  onRefresh,
  onQuickAddCity,
}: ScenicViewProps) {
  const { daily16, hourly48, aqi, coastalTide: bundleTide, location } = bundle;

  const [liveTide, setLiveTide] = useState<CoastalTideData | null>(bundleTide ?? null);
  const [tideChecking, setTideChecking] = useState<boolean>(!bundleTide);

  // 独立直拉潮汐接口（不等待 40 天 EC46 慢通道，命中缓存 0ms、海滨城市 ~0.8s 秒出曲线）
  useEffect(() => {
    let alive = true;
    if (bundleTide) {
      setLiveTide(bundleTide);
      setTideChecking(false);
      return;
    }
    setLiveTide(null);
    setTideChecking(true);
    fetchCoastalTide(location.lat, location.lon, daily16, false)
      .then((res) => {
        if (!alive) return;
        setLiveTide(res);
        setTideChecking(false);
      })
      .catch(() => {
        if (!alive) return;
        setTideChecking(false);
      });
    return () => {
      alive = false;
    };
  }, [bundleTide, daily16, location.id, location.lat, location.lon]);

  const coastalTide = bundleTide ?? liveTide;

  const sunGlow = useMemo(
    () => computeSunGlowForecast(daily16, hourly48, aqi),
    [daily16, hourly48, aqi]
  );

  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(
    sunGlow.defaultFocus?.dayIndex ?? 0
  );
  const [selectedKind, setSelectedKind] = useState<SunEventKind>(
    sunGlow.defaultFocus?.kind ?? 'sunset'
  );

  // 切换城市时自动重置到当前最临近的一场朝/晚霞
  useEffect(() => {
    if (sunGlow.defaultFocus) {
      setSelectedDayIdx(sunGlow.defaultFocus.dayIndex);
      setSelectedKind(sunGlow.defaultFocus.kind);
    }
  }, [location.id]);

  const activeDay = sunGlow.days3[selectedDayIdx] || sunGlow.days3[0];
  const activeEvent = activeDay
    ? selectedKind === 'sunrise'
      ? activeDay.sunrise
      : activeDay.sunset
    : null;

  const cloudLayers = activeEvent
    ? [
        {
          name: '高云',
          alt: '6–12km',
          val: activeEvent.cloudHigh,
          role: '火烧云画布',
          barColor: '#D96F32',
          ideal: activeEvent.cloudHigh >= 25 && activeEvent.cloudHigh <= 75,
        },
        {
          name: '中云',
          alt: '2–6km',
          val: activeEvent.cloudMid,
          role: '红霞主承载体',
          barColor: '#C69648',
          ideal: activeEvent.cloudMid >= 25 && activeEvent.cloudMid <= 72,
        },
        {
          name: '低云',
          alt: '<2km',
          val: activeEvent.cloudLow,
          role: activeEvent.cloudLow > 55 ? '遮挡地平光线' : '地平通透良好',
          barColor: activeEvent.cloudLow > 55 ? '#B54938' : '#2A6478',
          ideal: activeEvent.cloudLow <= 30,
        },
      ]
    : [];

  return (
    <div className="min-h-full bg-[var(--bg-canvas)] pb-content-safe">
      <BrandHeader
        bundle={bundle}
        mode="compact"
        pageTag="观景志"
        canGoBack={canGoBack}
        loading={loading}
        onBack={onBack}
        onOpenCities={onOpenCities}
        onOpenSettings={onOpenSettings}
        onRefresh={onRefresh}
      />

      <div className="space-y-3.5 px-3.5 pt-3">
        {/* ==================== 模块 1：莉景灵感 × 和光风格「朝霞 · 晚霞 · 火烧云」大卡 ==================== */}
        {activeEvent && (
          <section className="paper-card overflow-hidden rounded-[24px]">
            {/* 顶部日期 + 朝霞/晚霞切换栏 */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-card)] px-3.5 py-2.5">
              <div className="inline-flex rounded-xl bg-[var(--bg-card-soft)] p-0.5 text-[12px]">
                {sunGlow.days3.map((d) => (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => setSelectedDayIdx(d.dayIndex)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      selectedDayIdx === d.dayIndex
                        ? 'bg-white text-[var(--ink-primary)] shadow-xs'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {d.dayLabel}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-xl bg-[var(--bg-card-soft)] p-0.5 text-[12px]">
                <button
                  type="button"
                  onClick={() => setSelectedKind('sunrise')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                    selectedKind === 'sunrise'
                      ? 'bg-white text-[#B5691D] shadow-xs'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  <Sunrise className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>朝霞</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKind('sunset')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                    selectedKind === 'sunset'
                      ? 'bg-white text-[#C4552B] shadow-xs'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  <Sunset className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>晚霞</span>
                </button>
              </div>
            </div>

            {/* 东方落霞情绪天幕头卡（双核：质量分 + 鲜艳度 + 精准时刻） */}
            <div
              className="relative overflow-hidden px-4 pt-4 pb-5 text-[#FFF9F2]"
              style={{ background: heroSkyGradient(activeEvent.tier, activeEvent.kind) }}
            >
              {/* 远山剪影水墨氛围底纹 */}
              <svg
                viewBox="0 0 360 72"
                preserveAspectRatio="none"
                className="pointer-events-none absolute right-0 bottom-0 left-0 h-14 w-full opacity-25"
                aria-hidden="true"
              >
                <path
                  d="M0 54 Q65 22 130 42 T260 28 T360 44 L360 72 L0 72 Z"
                  fill="#131B24"
                />
              </svg>

              <div className="relative z-10 flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-[12px] font-medium text-white/85">
                    {activeEvent.tier === 'firecloud' ? (
                      <Flame className="h-3.5 w-3.5 text-[#FFD27D]" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-[#FFE0A3]" aria-hidden="true" />
                    )}
                    <span>
                      {activeEvent.title} · {location.name}
                    </span>
                  </div>

                  {/* 莉景核心大号质量评分 */}
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="font-serif-editorial text-[52px] leading-none font-normal tracking-tight tabular-nums">
                      {activeEvent.score}
                    </span>
                    <div className="flex flex-col">
                      <span className="inline-flex w-fit items-center rounded-full bg-white/20 px-2.5 py-0.5 text-[11.5px] font-semibold backdrop-blur-xs">
                        {activeEvent.tierLabel}
                      </span>
                      <span className="mt-1 text-[11px] text-white/75">霞光综合质量 / 100</span>
                    </div>
                  </div>
                </div>

                {/* 右侧精确日出/日落时刻 */}
                <div className="rounded-2xl border border-white/20 bg-black/18 px-3 py-2 text-right backdrop-blur-xs">
                  <div className="text-[11px] text-white/75">
                    {activeEvent.kind === 'sunrise' ? '精确日出' : '精确日落'}
                  </div>
                  <div className="mt-0.5 text-[22px] leading-none font-bold tabular-nums">
                    {activeEvent.clock}
                  </div>
                </div>
              </div>

              {/* 鲜艳度色彩渐变进度条（莉景标志视觉） */}
              <div className="relative z-10 mt-3.5 rounded-xl bg-black/20 px-3 py-2 backdrop-blur-xs">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-white/85">晚霞 / 朝霞色彩鲜艳度</span>
                  <strong className="tabular-nums text-[#FFE5B8]">{activeEvent.vividness}%</strong>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/20">
                  <motion.div
                    key={`${activeEvent.id}-vivid`}
                    initial={{ width: 0 }}
                    animate={{ width: `${activeEvent.vividness}%` }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    className="h-full rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, #F6C58F 0%, #F08D49 48%, #E14D32 82%, #C9334B 100%)',
                    }}
                  />
                </div>
                <p className="mt-1.5 text-[11.5px] leading-snug text-white/90">{activeEvent.reason}</p>
              </div>
            </div>

            {/* 卡片下半部：光影时间轴 + 三层云量高度剖面 + 3日矩阵 */}
            <div className="space-y-4 p-4">
              {/* A. 光影摄影时间轴（黄金时刻 / 最佳霞光 / 蓝调时刻） */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                    <Sun className="h-3.5 w-3.5 text-[var(--accent-ochre)]" aria-hidden="true" />
                    光影摄影时间轴
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">精准到分钟</span>
                </div>

                {/* 渐变光影色带 */}
                <div
                  className="mb-2.5 h-2 w-full rounded-full"
                  style={{
                    background:
                      activeEvent.kind === 'sunrise'
                        ? 'linear-gradient(90deg, #2E5278 0%, #7C5C87 28%, #E06B38 56%, #F0B654 100%)'
                        : 'linear-gradient(90deg, #F0B654 0%, #E06B38 44%, #7C5C87 74%, #2E5278 100%)',
                  }}
                />

                <div className="grid grid-cols-3 gap-2">
                  {activeEvent.kind === 'sunrise' ? (
                    <>
                      <div className="rounded-xl bg-[#ebf0f6] px-2.5 py-2 text-center">
                        <div className="text-[10.5px] font-medium text-[#355980]">蓝调时刻</div>
                        <div className="mt-0.5 text-[12px] font-bold tabular-nums text-[var(--ink-primary)]">
                          {activeEvent.blueHour}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#f9ece4] px-2.5 py-2 text-center ring-1 ring-[#e8c4ae]">
                        <div className="text-[10.5px] font-semibold text-[#b84c23]">最佳朝霞</div>
                        <div className="mt-0.5 text-[12px] font-bold tabular-nums text-[var(--ink-primary)]">
                          {activeEvent.windowLabel}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#f7f0df] px-2.5 py-2 text-center">
                        <div className="text-[10.5px] font-medium text-[#966a22]">黄金时刻</div>
                        <div className="mt-0.5 text-[12px] font-bold tabular-nums text-[var(--ink-primary)]">
                          {activeEvent.goldenHour}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="rounded-xl bg-[#f7f0df] px-2.5 py-2 text-center">
                        <div className="text-[10.5px] font-medium text-[#966a22]">黄金时刻</div>
                        <div className="mt-0.5 text-[12px] font-bold tabular-nums text-[var(--ink-primary)]">
                          {activeEvent.goldenHour}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#f9ece4] px-2.5 py-2 text-center ring-1 ring-[#e8c4ae]">
                        <div className="text-[10.5px] font-semibold text-[#b84c23]">最佳晚霞</div>
                        <div className="mt-0.5 text-[12px] font-bold tabular-nums text-[var(--ink-primary)]">
                          {activeEvent.windowLabel}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#ebf0f6] px-2.5 py-2 text-center">
                        <div className="text-[10.5px] font-medium text-[#355980]">蓝调时刻</div>
                        <div className="mt-0.5 text-[12px] font-bold tabular-nums text-[var(--ink-primary)]">
                          {activeEvent.blueHour}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* B. 三层云量高度剖面（高云 / 中云 / 低云） */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                    <Cloud className="h-3.5 w-3.5 text-[var(--accent-celadon)]" aria-hidden="true" />
                    三层云量剖面
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">高中云作画布 · 低云忌遮挡</span>
                </div>

                <div className="space-y-2 rounded-2xl bg-[var(--bg-card-soft)] p-3">
                  {cloudLayers.map((layer) => (
                    <div key={layer.name} className="space-y-1">
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="flex items-center gap-1.5">
                          <strong className="text-[var(--ink-primary)]">{layer.name}</strong>
                          <span className="text-[10.5px] text-[var(--ink-muted)]">{layer.alt}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="text-[10.5px] text-[var(--ink-secondary)]">{layer.role}</span>
                          <strong className="w-8 text-right tabular-nums text-[var(--ink-primary)]">
                            {layer.val}%
                          </strong>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e4ddd0]">
                        <div
                          className="h-full rounded-full transition-all duration-400"
                          style={{ width: `${Math.max(3, layer.val)}%`, backgroundColor: layer.barColor }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* 大气通透支撑 3 指标 */}
                <div className="mt-2.5 grid grid-cols-3 gap-2 text-center text-[11.5px]">
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-white px-2 py-2">
                    <div className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
                      <Eye className="h-3 w-3" aria-hidden="true" />
                      <span>能见度</span>
                    </div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--ink-primary)]">
                      {activeEvent.visibilityKm.toFixed(0)} km
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-white px-2 py-2">
                    <div className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
                      <Droplets className="h-3 w-3" aria-hidden="true" />
                      <span>相对湿度</span>
                    </div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--ink-primary)]">
                      {activeEvent.humidity}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-white px-2 py-2">
                    <div className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
                      <Wind className="h-3 w-3" aria-hidden="true" />
                      <span>PM2.5</span>
                    </div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--ink-primary)]">
                      {activeEvent.pm25} µg
                    </div>
                  </div>
                </div>
              </div>

              {/* C. 未来 3 天日出/日落速览矩阵（点击可切上方详情） */}
              <div className="divide-y divide-[var(--border-hairline)] rounded-2xl border border-[var(--border-hairline)] bg-white px-3">
                {sunGlow.days3.map((d) => (
                  <div
                    key={d.date}
                    className="flex items-center justify-between py-2 text-[12px]"
                  >
                    <span className="w-10 shrink-0 font-semibold text-[var(--ink-primary)]">{d.dayLabel}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDayIdx(d.dayIndex);
                        setSelectedKind('sunrise');
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 tabular-nums transition ${
                        selectedDayIdx === d.dayIndex && selectedKind === 'sunrise'
                          ? 'bg-[var(--bg-card-soft)] font-semibold text-[var(--ink-primary)]'
                          : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      <Sunrise className="h-3.5 w-3.5 text-[var(--accent-ochre)]" aria-hidden="true" />
                      <span>{d.sunrise.clock}</span>
                      <span className={`rounded-full px-1.5 py-[1px] text-[10.5px] font-semibold ${tierChipCls(d.sunrise.tier)}`}>
                        {d.sunrise.score}%
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDayIdx(d.dayIndex);
                        setSelectedKind('sunset');
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 tabular-nums transition ${
                        selectedDayIdx === d.dayIndex && selectedKind === 'sunset'
                          ? 'bg-[var(--bg-card-soft)] font-semibold text-[var(--ink-primary)]'
                          : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      <Sunset className="h-3.5 w-3.5 text-[var(--accent-terracotta)]" aria-hidden="true" />
                      <span>{d.sunset.clock}</span>
                      <span className={`rounded-full px-1.5 py-[1px] text-[10.5px] font-semibold ${tierChipCls(d.sunset.tier)}`}>
                        {d.sunset.score}%
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ==================== 模块 2：沿海专属「潮汐曲线 · 赶海指南」（靠海自动展示） ==================== */}
        {coastalTide ? (
          <CoastalTideCard tide={coastalTide} />
        ) : tideChecking ? (
          <section className="paper-card rounded-[22px] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Waves className="h-4 w-4 animate-pulse text-[var(--accent-celadon)]" aria-hidden="true" />
                <h2 className="text-[14px] font-semibold text-[var(--ink-primary)]">沿海潮汐 · 赶海指南</h2>
              </div>
              <span className="rounded-full bg-[var(--bg-card-tint)] px-2.5 py-0.5 text-[11px] text-[var(--accent-celadon)]">
                正在探测海域...
              </span>
            </div>
            <p className="mt-1.5 text-[12px] text-[var(--ink-muted)]">
              正在获取 {location.name} 附近海域 3 日实时潮位与浪高数据…
            </p>
          </section>
        ) : (
          <section className="paper-card rounded-[22px] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Waves className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
                <h2 className="text-[14px] font-semibold text-[var(--ink-primary)]">沿海潮汐 · 赶海指南</h2>
              </div>
              <span className="rounded-full bg-[var(--bg-card-soft)] px-2.5 py-0.5 text-[11px] text-[var(--ink-muted)]">
                靠近海边自动开启
              </span>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
              当前位于内陆（{location.name}），到达沿海地区或切到海滨城市时自动展示 3 日实时潮汐曲线、满干潮时刻、浪高水温与最佳赶海窗口。
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="text-[11.5px] text-[var(--ink-muted)]">一键体验海滨潮汐：</span>
              {COASTAL_QUICK_PICKS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onQuickAddCity(c)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#cde0e6] bg-[var(--bg-card-tint)] px-2.5 py-1 text-[12px] font-medium text-[var(--accent-celadon-deep)] transition active:scale-95"
                >
                  <MapPin className="h-3 w-3" aria-hidden="true" />
                  <span>{c.name.split(' · ')[0]}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ==================== 模块 3：专属气象服务扩展位 ==================== */}
        <p className="px-2 pt-1 text-center text-[11.5px] text-[var(--ink-muted)]">
          和光观景志 · 后续将按需扩展云海、观星、赏花等场景气象服务
        </p>
      </div>
    </div>
  );
}
