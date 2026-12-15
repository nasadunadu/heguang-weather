import { ChevronDown, ChevronUp, Compass } from 'lucide-react';
import { useState } from 'react';
import type { AlmanacDayDetail } from '../../services/calendarEngine';
import type { DailyForecast } from '../../types/weather';
import { SolarTermHeroHeader } from './SolarTermHeroHeader';

interface AlmanacDetailCardProps {
  detail: AlmanacDayDetail;
  dayWeather?: DailyForecast | null;
  cityName?: string;
  isToday?: boolean;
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
  showSceneHeader = false,
  onPrevDay,
  onNextDay,
  defaultExpandShichen = false,
}: AlmanacDetailCardProps) {
  const [showMore, setShowMore] = useState(defaultExpandShichen);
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
      className="overflow-hidden rounded-[20px] border border-[#e6e0d4] bg-white shadow-[0_6px_20px_-12px_rgba(28,46,58,0.11)]"
    >
      {/* 1. 统一 178px 恒定等高头部（节气正日华彩宋画海报 ↔ 普通日素雅宣纸，0px 跳动） */}
      <SolarTermHeroHeader
        detail={detail}
        solarTerm={solarTerm}
        dayWeather={dayWeather}
        isToday={isToday}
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
                  ? 'bg-[#e6f3ee] text-[#1f6b50]'
                  : 'bg-[#f2efe8] text-[#6d6a62]'
              }`}
            >
              {detail.tianShenType} · {detail.tianShen}
              {detail.tianShenLuck ? `(${detail.tianShenLuck})` : ''}
            </span>
          )}
          {detail.chongSha && (
            <span className="shrink-0 rounded-md bg-[#faf6ee] px-2 py-0.5 font-medium text-[#7b6240]">
              {detail.chongSha}
            </span>
          )}
          {solarTerm ? (
            <span
              className="shrink-0 rounded-md border px-2 py-0.5 font-semibold"
              style={{
                backgroundColor: '#faf6ed',
                borderColor: solarTerm.goldBorderColor,
                color: solarTerm.accentColor,
              }}
            >
              {solarTerm.alias}
            </span>
          ) : (
            detail.wuHou && (
              <span className="truncate rounded-md bg-[#f5f3ed] px-2 py-0.5 text-[#667580]">
                {detail.wuHou}
              </span>
            )
          )}
          {solarTerm && detail.holiday && (
            <span className="shrink-0 rounded-md bg-[#faebe7] px-2 py-0.5 font-semibold text-[#c24230]">
              {detail.holiday.name}
            </span>
          )}
        </div>

        {/* 3. 宜 / 忌（折叠态严格锁死 宜=44px(2行) + 忌=24px(1行)，零塌陷零撑高；展开后显示全量） */}
        <div className="mt-2.5 divide-y divide-[#f0ebe1] rounded-xl border border-[#efe9dc] bg-[#fcfaf5] px-3 py-1.5">
          <div
            className={`flex gap-2 py-1 ${
              showMore ? 'items-start' : 'h-[48px] items-center overflow-hidden'
            }`}
          >
            <span className="inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-[#1f6e53] text-[11px] font-bold text-white">
              宜
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] leading-[1.45] font-medium text-[#1c2e3a]">
              {visibleYi.map((item) => (
                <span key={item} className="whitespace-nowrap">
                  {item}
                </span>
              ))}
              {hiddenYiCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMore(true)}
                  className="shrink-0 rounded-full bg-[#e6f2ed] px-2 py-[1px] text-[11px] font-semibold text-[#1f6e53]"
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
            <span className="inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-[#b83a2c] text-[11px] font-bold text-white">
              忌
            </span>
            <div
              className={`flex min-w-0 flex-1 items-center gap-x-2.5 gap-y-0.5 text-[13px] leading-[1.45] text-[#5c6d78] ${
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
                  className="shrink-0 rounded-full bg-[#f5e9e7] px-2 py-[1px] text-[11px] font-semibold text-[#b83a2c]"
                >
                  +{hiddenJiCount}项
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 4. 四列对称吉神方位栏（严格锁高 h-[54px]） */}
        <div className="mt-2.5 grid h-[54px] grid-cols-4 items-center divide-x divide-[#ebe5d9] rounded-xl bg-[#f8f5ed] text-center">
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[#788690]">建除</div>
            <div className="mt-0.5 text-[14px] leading-tight font-bold text-[#1c2e3a]">
              {detail.zhiXing}日
            </div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[#788690]">财神</div>
            <div className="mt-0.5 inline-flex items-center justify-center gap-0.5 text-[14px] leading-tight font-bold text-[#b87f24]">
              <Compass className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{detail.caiShen}</span>
            </div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[#788690]">喜神</div>
            <div className="mt-0.5 text-[14px] leading-tight font-bold text-[#2a6478]">
              {detail.xiShen}
            </div>
          </div>
          <div className="px-1">
            <div className="text-[11px] leading-tight text-[#788690]">福神</div>
            <div className="mt-0.5 text-[14px] leading-tight font-bold text-[#2a6478]">
              {detail.fuShen}
            </div>
          </div>
        </div>

        {/* 5. 可展开：全部宜忌 + 十二时辰吉凶 + 胎神占方 + 二十八星宿 + 彭祖百忌（折叠态严格单行 h-[28px] 锁高） */}
        <div className="mt-2 border-t border-[#efeae0] pt-1.5">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="flex h-[28px] w-full items-center justify-between gap-2 whitespace-nowrap text-[12px] font-medium text-[#50626e] active:opacity-70"
          >
            <span className="truncate text-left leading-none">十二时辰吉凶 · 胎神 · 彭祖百忌</span>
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
