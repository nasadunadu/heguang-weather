import { ChevronDown, ChevronUp, Compass } from 'lucide-react';
import { useState } from 'react';
import type { AlmanacDayDetail } from '../../services/calendarEngine';
import type { DailyForecast, ResolvedTheme } from '../../types/weather';
import { SolarTermHeroHeader } from './SolarTermHeroHeader';

interface AlmanacDetailCardProps {
  detail: AlmanacDayDetail;
  dayWeather?: DailyForecast | null;
  cityName?: string;
  isToday?: boolean;
  resolvedTheme?: ResolvedTheme;
  /** 单日模式显示左右翻日按钮；单日与月历均呈现统一 178px 等高头部 */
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

/**
 * 按视觉字符宽度预算截取折叠态宜/忌条目（防止 4 字古词或超多条目撑破固定行高，同时绝不裁掉 +N项 按钮）
 */
function pickByCharBudget(items: string[], maxChars: number, maxCount: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (const item of items) {
    const cost = item.length + (out.length > 0 ? 1 : 0);
    if (out.length > 0 && (out.length >= maxCount || used + cost > maxChars)) {
      break;
    }
    out.push(item);
    used += cost;
  }
  return out;
}

export function AlmanacDetailCard({
  detail,
  dayWeather,
  isToday = false,
  resolvedTheme = 'light',
  showSceneHeader = false,
  onPrevDay,
  onNextDay,
  defaultExpandShichen = false,
}: AlmanacDetailCardProps) {
  const [showMore, setShowMore] = useState(defaultExpandShichen);
  const isDark = resolvedTheme === 'dark';
  const solarTerm = detail.solarTerm;
  const isHuangDao = detail.tianShenType === '黄道';
  const nowShichenIdx = isToday ? getCurrentShichenIdx() : -1;

  // 折叠态严格按字符预算控制行数：宜 <= 2 行（固定 h-[44px]）、忌 <= 1 行（固定 h-[24px]）
  // 展开态解锁完整展示全部宜忌
  const visibleYi = showMore ? detail.yi : pickByCharBudget(detail.yi, 20, 8);
  const hiddenYiCount = Math.max(0, detail.yi.length - visibleYi.length);
  const visibleJi = showMore ? detail.ji : pickByCharBudget(detail.ji, 9, 4);
  const hiddenJiCount = Math.max(0, detail.ji.length - visibleJi.length);

  return (
    <section
      data-almanac-card="true"
      className="paper-card overflow-hidden rounded-[20px]"
    >
      {/* 1. 统一 178px 恒定等高头部（节气正日华彩宋画海报 ↔ 普通日素雅宣纸，0px 跳动） */}
      <SolarTermHeroHeader
        detail={detail}
        solarTerm={solarTerm}
        dayWeather={dayWeather}
        isToday={isToday}
        resolvedTheme={resolvedTheme}
        onPrevDay={showSceneHeader ? onPrevDay : undefined}
        onNextDay={showSceneHeader ? onNextDay : undefined}
      />

      {/* 经典万年历黄历主体（折叠态全部模块严格锁高，365 天任意切换整卡 0px 上下跳动） */}
      <div className="px-3.5 pt-2.5 pb-2.5">
        {/* 2. 黄道/黑道值神 · 冲煞 · 节气雅称/七十二候物候（严格单行 h-[24px] 锁高） */}
        <div className="mt-0.5 flex h-[24px] items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11.5px]">
          {detail.tianShen && (
            <span
              className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 font-semibold ${
                isHuangDao
                  ? 'bg-[#e6f3ee] text-[#1f6b50] dark:bg-[var(--accent-jade-soft)] dark:text-[var(--accent-jade)]'
                  : 'bg-[#f2efe8] text-[#6d6a62] dark:bg-[var(--bg-card-soft)] dark:text-[var(--ink-muted)]'
              }`}
            >
              {detail.tianShenType} · {detail.tianShen}
              {detail.tianShenLuck ? `(${detail.tianShenLuck})` : ''}
            </span>
          )}
          {detail.chongSha && (
            <span className="shrink-0 rounded-md bg-[#faf6ee] px-2 py-0.5 font-medium text-[#7b6240] dark:bg-[var(--accent-ochre-soft)] dark:text-[var(--accent-ochre)]">
              {detail.chongSha}
            </span>
          )}
          {solarTerm ? (
            <span
              className="shrink-0 rounded-md border px-2 py-0.5 font-semibold"
              style={{
                backgroundColor: isDark ? '#10181E' : '#faf6ed',
                borderColor: isDark ? solarTerm.darkGoldBorderColor : solarTerm.goldBorderColor,
                color: isDark ? solarTerm.darkAccentColor : solarTerm.accentColor,
              }}
            >
              {solarTerm.alias}
            </span>
          ) : (
            detail.wuHou && (
              <span className="truncate rounded-md bg-[var(--bg-card-soft)] px-2 py-0.5 text-[var(--ink-secondary)]">
                {detail.wuHou}
              </span>
            )
          )}
          {solarTerm && detail.holiday && (
            <span className="shrink-0 rounded-md bg-[#faebe7] px-2 py-0.5 font-semibold text-[#c24230] dark:bg-[#3D2F33] dark:text-[#F0806E]">
              {detail.holiday.name}
            </span>
          )}
        </div>

        {/* 3. 宜 / 忌（深色走 E-1 砚池内凹沉槽 + 亮底深字圆章） */}
        <div className="paper-card-soft mt-2.5 divide-y divide-[var(--border-hairline)] rounded-xl px-3 py-1.5">
          <div
            className={`flex gap-2 py-1 ${
              showMore ? 'items-start' : 'h-[48px] items-center overflow-hidden'
            }`}
          >
            <span className="inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-[#1f6e53] text-[11px] font-bold text-white dark:bg-[var(--yi-stamp)] dark:text-[#0F1A15]">
              宜
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] leading-[1.45] font-medium text-[var(--ink-primary)]">
              {visibleYi.map((item) => (
                <span key={item} className="whitespace-nowrap">
                  {item}
                </span>
              ))}
              {hiddenYiCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMore(true)}
                  className="shrink-0 rounded-full bg-[#e6f2ed] px-2 py-[1px] text-[11px] font-semibold text-[#1f6e53] dark:bg-[var(--accent-jade-soft)] dark:text-[var(--accent-jade)]"
                >
                  +{hiddenYiCount}项
                </button>
              )}
            </div>
          </div>

          <div
            className={`flex gap-2 py-1 ${
              showMore ? 'items-start' : 'h-[28px] items-center overflow-hidden'
            }`}
          >
            <span className="inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-[#b83a2c] text-[11px] font-bold text-white dark:bg-[var(--ji-stamp)] dark:text-[#1A0F0D]">
              忌
            </span>
            <div
              className={`flex min-w-0 flex-1 items-center gap-x-2.5 gap-y-0.5 text-[13px] leading-[1.45] text-[var(--ink-secondary)] ${
                showMore ? 'flex-wrap' : 'flex-nowrap overflow-hidden whitespace-nowrap'
              }`}
            >
              {visibleJi.map((item) => (
                <span key={item} className="shrink-0 whitespace-nowrap">
                  {item}
                </span>
              ))}
              {hiddenJiCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMore(true)}
                  className="shrink-0 rounded-full bg-[#f5e9e7] px-2 py-[1px] text-[11px] font-semibold text-[#b83a2c] dark:bg-[#3D2F33] dark:text-[#F0806E]"
                >
                  +{hiddenJiCount}项
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 4. 四列对称吉神方位栏（深色走 E-1 砚池，严格锁高 h-[54px]） */}
        <div className="paper-card-soft mt-2.5 grid h-[54px] grid-cols-4 items-center divide-x divide-[var(--border-hairline)] rounded-xl text-center">
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[var(--ink-muted)]">建除</div>
            <div className="mt-0.5 text-[14px] leading-tight font-bold text-[var(--ink-primary)]">
              {detail.zhiXing}日
            </div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[var(--ink-muted)]">财神</div>
            <div className="mt-0.5 inline-flex items-center justify-center gap-0.5 text-[14px] leading-tight font-bold text-[var(--accent-ochre)]">
              <Compass className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{detail.caiShen}</span>
            </div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[var(--ink-muted)]">喜神</div>
            <div className="mt-0.5 text-[14px] leading-tight font-bold text-[var(--accent-celadon)]">
              {detail.xiShen}
            </div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[var(--ink-muted)]">福神</div>
            <div className="mt-0.5 text-[14px] leading-tight font-bold text-[var(--accent-celadon)]">
              {detail.fuShen}
            </div>
          </div>
        </div>

        {/* 5. 可展开：全部宜忌 + 十二时辰吉凶 + 胎神占方 + 二十八星宿 + 彭祖百忌（折叠态严格单行 h-[28px] 锁高） */}
        <div className="mt-2 border-t border-[var(--border-hairline)] pt-1.5">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="flex h-[28px] w-full items-center justify-between gap-2 whitespace-nowrap text-[12px] font-medium text-[var(--ink-secondary)] active:opacity-70"
          >
            <span className="truncate text-left leading-none">十二时辰吉凶 · 胎神 · 彭祖百忌</span>
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--accent-celadon-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-celadon)]">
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
                          ? 'bg-[#e4f1ec]/85 text-[#1f5c47] dark:bg-[var(--accent-jade-soft)] dark:text-[var(--accent-jade)]'
                          : 'bg-[var(--bg-card-soft)] text-[var(--ink-muted)]'
                      } ${isNow ? 'ring-1.5 ring-[var(--term-today-red)]' : ''}`}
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
                <div className="paper-card-soft space-y-1 rounded-xl px-2.5 py-2 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                  {detail.taiShen && (
                    <div className="flex gap-2">
                      <span className="shrink-0 font-semibold text-[var(--accent-ochre)]">胎神占方</span>
                      <span className="text-[var(--ink-primary)]">{detail.taiShen}</span>
                    </div>
                  )}
                  {detail.xingXiu && (
                    <div className="flex gap-2">
                      <span className="shrink-0 font-semibold text-[var(--accent-ochre)]">二十八宿</span>
                      <span className="text-[var(--ink-primary)]">{detail.xingXiu}</span>
                    </div>
                  )}
                  {detail.pengZu && (
                    <div className="flex gap-2">
                      <span className="shrink-0 font-semibold text-[var(--accent-ochre)]">彭祖百忌</span>
                      <span className="text-[var(--ink-primary)]">{detail.pengZu}</span>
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
