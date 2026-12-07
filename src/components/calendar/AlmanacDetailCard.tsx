import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Compass } from 'lucide-react';
import { useState } from 'react';
import { getWmoInfo } from '../../constants/weather';
import type { AlmanacDayDetail } from '../../services/calendarEngine';
import type { DailyForecast } from '../../types/weather';
import { WeatherIcon } from '../common/WeatherIcon';

interface AlmanacDetailCardProps {
  detail: AlmanacDayDetail;
  dayWeather?: DailyForecast | null;
  cityName?: string;
  isToday?: boolean;
  /** 单日模式顶部嵌入柔和雪景画意报头（公历大号日 + 年月周星座 + 节气 + 当日天气，零折行） */
  showSceneHeader?: boolean;
  onPrevDay?: () => void;
  onNextDay?: () => void;
  defaultExpandShichen?: boolean;
}

function getCurrentShichenIdx(): number {
  const h = new Date().getHours();
  if (h === 23 || h === 0) return 0;
  return Math.floor((h + 1) / 2);
}

export function AlmanacDetailCard({
  detail,
  dayWeather,
  isToday = false,
  showSceneHeader = false,
  onPrevDay,
  onNextDay,
  defaultExpandShichen = false,
}: AlmanacDetailCardProps) {
  const [showMore, setShowMore] = useState(defaultExpandShichen);
  const termLabel = detail.jieQi || detail.currentTerm;
  const dayPadded = String(detail.day).padStart(2, '0');
  const isHuangDao = detail.tianShenType === '黄道';
  const nowShichenIdx = isToday ? getCurrentShichenIdx() : -1;
  const weatherShort = dayWeather ? getWmoInfo(dayWeather.code).shortText : '';
  const YI_COLLAPSED_LIMIT = 12;
  const JI_COLLAPSED_LIMIT = 10;
  const visibleYi = showMore ? detail.yi : detail.yi.slice(0, YI_COLLAPSED_LIMIT);
  const hiddenYiCount = Math.max(0, detail.yi.length - visibleYi.length);
  const visibleJi = showMore ? detail.ji : detail.ji.slice(0, JI_COLLAPSED_LIMIT);
  const hiddenJiCount = Math.max(0, detail.ji.length - visibleJi.length);

  return (
    <section className="overflow-hidden rounded-[20px] border border-[#e6e0d4] bg-white shadow-[0_6px_20px_-12px_rgba(28,46,58,0.11)]">
      {showSceneHeader ? (
        /* ==================== 单日主视图 · 舒展大气公历雪景报头 ==================== */
        <div
          className="relative overflow-hidden border-b border-[#efe9dd] px-3.5 py-3"
          style={{ background: detail.theme.artFallbackGrad }}
        >
          <img
            src={detail.theme.artSrc}
            alt={detail.theme.artTitle}
            loading="eager"
            decoding="async"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-85"
          />
          {/* 左侧温润宣纸雾面稳稳托字，右侧留透节气画意 */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(255,253,248,0.96) 0%, rgba(255,253,248,0.92) 56%, rgba(255,253,248,0.42) 84%, rgba(255,253,248,0.22) 100%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between gap-2">
            {/* 左区：48px 大号公历日期 + 年月星期/周次星座（严格不折行） */}
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`font-serif-editorial shrink-0 text-[48px] leading-[0.88] font-bold tracking-tight tabular-nums ${
                  isToday ? 'text-[#c24230]' : 'text-[#1c2e3a]'
                }`}
              >
                {dayPadded}
              </span>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="text-[16px] leading-none font-bold text-[#1c2e3a] tabular-nums">
                    {detail.month}月 · {detail.weekdayFull}
                  </span>
                  {isToday && (
                    <span className="shrink-0 rounded-full bg-[#c24230] px-1.5 py-[2px] text-[10px] leading-none font-bold text-white">
                      今
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-1 whitespace-nowrap text-[12px] leading-none font-medium text-[#5c6e7a] tabular-nums">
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

            {/* 右区：上排「节气印签 + 左右翻日」，下排「当日天气」 */}
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <div className="flex items-center gap-1">
                <span
                  style={{ textShadow: '0 0 8px rgba(255,255,255,0.92)' }}
                  className="font-serif-editorial rounded-md border border-[#e3dac9]/90 bg-white/80 px-2 py-0.5 text-[13px] leading-tight font-bold tracking-[0.12em] text-[#1c2e3a] backdrop-blur-xs"
                >
                  {termLabel}
                </span>
                {onPrevDay && onNextDay && (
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
              </div>

              {dayWeather && (
                <div className="inline-flex items-center gap-1 rounded-full bg-white/88 px-2 py-0.5 text-[11.5px] font-semibold text-[#23576a] shadow-2xs ring-1 ring-[#e6dfd2]/80 backdrop-blur-xs">
                  <WeatherIcon code={dayWeather.code} className="h-3.5 w-3.5 shrink-0" />
                  <span>{weatherShort}</span>
                  <span className="tabular-nums">
                    {Math.round(dayWeather.tmin)}°~{Math.round(dayWeather.tmax)}°
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ==================== 月历下方视图 · 左对齐公历天气栏（右侧留白避开悬浮纳福气泡） ==================== */
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[#f0ebe1] bg-[#fcfaf5] py-2 pr-28 pl-3.5">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-[14px] font-bold text-[#1c2e3a] tabular-nums">
              {detail.month}月{detail.day}日 {detail.weekdayFull}
            </span>
            {isToday && (
              <span className="rounded-full bg-[#c24230] px-1.5 py-[1px] text-[10px] font-bold text-white">
                今
              </span>
            )}
            <span className="rounded-md bg-[#f0ebe0] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#5a6b77]">
              {termLabel}
            </span>
          </div>
          {dayWeather && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11.5px] font-semibold text-[#23576a] ring-1 ring-[#ece6da]">
              <WeatherIcon code={dayWeather.code} className="h-3 w-3 shrink-0" />
              <span>{weatherShort}</span>
              <span className="tabular-nums">
                {Math.round(dayWeather.tmin)}°~{Math.round(dayWeather.tmax)}°
              </span>
            </span>
          )}
        </div>
      )}

      {/* ==================== 经典万年历黄历主体（舒展易读，为主视觉核心） ==================== */}
      <div className="px-3.5 pt-3 pb-2.5">
        {/* 1. 农历大字 + 节日标 + 干支三柱 */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <div className="flex items-center gap-1.5">
            <span className="font-serif-editorial text-[22px] leading-none font-bold text-[#1c2e3a]">
              农历{detail.lunarFullText}
            </span>
            {detail.jieQi && (
              <span className="rounded-full bg-[#c24230] px-2 py-0.5 text-[10.5px] leading-none font-semibold text-white">
                {detail.jieQi}
              </span>
            )}
            {!detail.jieQi && detail.holiday && (
              <span className="rounded-full bg-[#faebe7] px-2 py-0.5 text-[10.5px] leading-none font-semibold text-[#c24230]">
                {detail.holiday.name}
              </span>
            )}
            {!detail.jieQi && !detail.holiday && detail.festivals[0] && (
              <span className="rounded-full bg-[#e6f0f3] px-2 py-0.5 text-[10.5px] leading-none font-semibold text-[#2a6478]">
                {detail.festivals[0]}
              </span>
            )}
          </div>

          <span className="text-[12.5px] font-medium text-[#667680]">
            {detail.ganZhiYear}({detail.zodiac}) · {detail.ganZhiMonth} · {detail.ganZhiDay}
          </span>
        </div>

        {/* 2. 黄道/黑道值神 · 冲煞 · 七十二候物候 */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px]">
          {detail.tianShen && (
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 font-semibold ${
                isHuangDao
                  ? 'bg-[#e6f3ee] text-[#1f6b50]'
                  : 'bg-[#f2efe8] text-[#6d6a62]'
              }`}
            >
              {detail.tianShenType} · {detail.tianShen}
              {detail.tianShenLuck ? `(${detail.tianShenLuck})` : ''}
            </span>
          )}
          {detail.chongSha && (
            <span className="rounded-md bg-[#faf6ee] px-2 py-0.5 font-medium text-[#7b6240]">
              {detail.chongSha}
            </span>
          )}
          {detail.wuHou && (
            <span className="rounded-md bg-[#f5f3ed] px-2 py-0.5 text-[#667580]">
              {detail.wuHou}
            </span>
          )}
        </div>

        {/* 3. 宜 / 忌（舒展 13.5px，默认展示核心 12 项，点 +N项 或展开看全量） */}
        <div className="mt-2.5 divide-y divide-[#f0ebe1] rounded-xl border border-[#efe9dc] bg-[#fcfaf5] px-3 py-1.5">
          <div className="flex items-start gap-2 py-1">
            <span className="mt-[2px] inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-[#1f6e53] text-[11px] font-bold text-white">
              宜
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[13.5px] leading-[1.55] font-medium text-[#1c2e3a]">
              {visibleYi.map((item) => (
                <span key={item}>{item}</span>
              ))}
              {hiddenYiCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMore(true)}
                  className="rounded-full bg-[#e6f2ed] px-2 py-[1px] text-[11px] font-semibold text-[#1f6e53]"
                >
                  +{hiddenYiCount}项
                </button>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2 py-1">
            <span className="mt-[2px] inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-[#b83a2c] text-[11px] font-bold text-white">
              忌
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[13.5px] leading-[1.55] text-[#5c6d78]">
              {visibleJi.map((item) => (
                <span key={item}>{item}</span>
              ))}
              {hiddenJiCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMore(true)}
                  className="rounded-full bg-[#f5e9e7] px-2 py-[1px] text-[11px] font-semibold text-[#b83a2c]"
                >
                  +{hiddenJiCount}项
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 4. 四列对称吉神方位栏（宽舒清晰） */}
        <div className="mt-2.5 grid grid-cols-4 divide-x divide-[#ebe5d9] rounded-xl bg-[#f8f5ed] py-2 text-center">
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[#788690]">建除</div>
            <div className="mt-0.5 text-[14px] font-bold text-[#1c2e3a]">{detail.zhiXing}日</div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[#788690]">财神</div>
            <div className="mt-0.5 inline-flex items-center justify-center gap-0.5 text-[14px] font-bold text-[#b87f24]">
              <Compass className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{detail.caiShen}</span>
            </div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[#788690]">喜神</div>
            <div className="mt-0.5 text-[14px] font-bold text-[#2a6478]">{detail.xiShen}</div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[#788690]">福神</div>
            <div className="mt-0.5 text-[14px] font-bold text-[#2a6478]">{detail.fuShen}</div>
          </div>
        </div>

        {/* 5. 可展开：全部宜忌 + 十二时辰吉凶 + 胎神占方 + 二十八星宿 + 彭祖百忌（左对齐留出右下角纳福气泡位） */}
        <div className="mt-2 border-t border-[#efeae0] pt-1.5">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className={`flex w-full items-center gap-2 py-0.5 text-[12px] font-medium text-[#50626e] active:opacity-70 ${
              showSceneHeader ? 'justify-start pr-28' : 'justify-between'
            }`}
          >
            <span className="text-left leading-snug">十二时辰吉凶 · 胎神 · 彭祖百忌</span>
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#eef5f7] px-2 py-0.5 text-[11px] font-semibold text-[#2a6478]">
              <span>{showMore ? '收起' : '展开'}</span>
              {showMore ? (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </span>
          </button>

          {showMore && (
            <div className="mt-2 space-y-2">
              <div className="grid grid-cols-6 gap-1">
                {detail.shichen.map((sc, idx) => {
                  const good = sc.luck === '吉';
                  const isNow = idx === nowShichenIdx;
                  return (
                    <div
                      key={sc.zhi}
                      className={`rounded-lg px-1 py-1 text-center ${
                        good
                          ? 'bg-[#e4f1ec]/85 text-[#1f5c47]'
                          : 'bg-[#f4f1ea] text-[#74828c]'
                      } ${isNow ? 'ring-1.5 ring-[#c24230]' : ''}`}
                    >
                      <div className="text-[12px] font-bold">
                        {sc.zhi}
                        <span className="ml-0.5 text-[10px] font-semibold">{sc.luck}</span>
                      </div>
                      <div className="text-[9.5px] tabular-nums opacity-80">{sc.range}</div>
                    </div>
                  );
                })}
              </div>

              {(detail.taiShen || detail.xingXiu || detail.pengZu) && (
                <div className="space-y-1 rounded-xl bg-[#faf8f3] px-2.5 py-2 text-[11.5px] leading-relaxed text-[#52636e]">
                  {detail.taiShen && (
                    <div className="flex gap-2">
                      <span className="shrink-0 font-semibold text-[#7d6948]">胎神占方</span>
                      <span className="text-[#1c2e3a]">{detail.taiShen}</span>
                    </div>
                  )}
                  {detail.xingXiu && (
                    <div className="flex gap-2">
                      <span className="shrink-0 font-semibold text-[#7d6948]">二十八宿</span>
                      <span className="text-[#1c2e3a]">{detail.xingXiu}</span>
                    </div>
                  )}
                  {detail.pengZu && (
                    <div className="flex gap-2">
                      <span className="shrink-0 font-semibold text-[#7d6948]">彭祖百忌</span>
                      <span className="text-[#1c2e3a]">{detail.pengZu}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
