import { Activity, Database, Layers, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { MODEL_LIST } from '../../constants/weather';
import type { ModelKey, WeatherBundle } from '../../types/weather';
import { formatDateParts } from '../../utils/format';
import { resolve40dPrecipSummary } from '../../utils/presentationLogic';
import { BrandHeader } from '../common/BrandHeader';

interface MultiSourceViewProps {
  bundle: WeatherBundle;
  canGoBack: boolean;
  loading: boolean;
  onBack: () => void;
  onOpenCities: () => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
}

type MetricKey = 'tmax' | 'tmin' | 'precip';

export function MultiSourceView({
  bundle,
  canGoBack,
  loading,
  onBack,
  onOpenCities,
  onOpenSettings,
  onRefresh,
}: MultiSourceViewProps) {
  const { models, calibration, consensus, daily16, daily40, stats40, sourceHealth } = bundle;
  const [metric, setMetric] = useState<MetricKey>('tmax');
  const [enabled, setEnabled] = useState<Record<ModelKey, boolean>>({
    ecmwf: true,
    aifs: true,
    icon: true,
    jma: true,
    cma: true,
    gfs: true,
  });

  const baseDates = daily16.slice(0, 15).map((d) => d.date);
  const activeModels = MODEL_LIST.filter((m) => enabled[m.key] && models[m.key]?.available);
  const precip40Summary = resolve40dPrecipSummary(daily40, stats40);

  // 构建 6 模型同屏 SVG 对比图
  const W = 344;
  const H = 176;
  const padL = 30;
  const padR = 10;
  const padT = 16;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals: number[] = [];
  activeModels.forEach((m) => {
    const arr = models[m.key][metric];
    arr.slice(0, 15).forEach((v) => {
      if (typeof v === 'number' && Number.isFinite(v)) allVals.push(v);
    });
  });
  // 同时加入融合基准曲线值
  daily16.slice(0, 15).forEach((d) => {
    allVals.push(metric === 'tmax' ? d.tmax : metric === 'tmin' ? d.tmin : d.precip);
  });

  const maxV = metric === 'precip' ? Math.max(10, Math.ceil(Math.max(...allVals, 1) / 5) * 5) : Math.ceil(Math.max(...allVals, 10) / 2) * 2;
  const minV = metric === 'precip' ? 0 : Math.floor(Math.min(...allVals, 0) / 2) * 2;
  const spanV = Math.max(4, maxV - minV);

  const xOf = (idx: number) => padL + (idx / Math.max(1, baseDates.length - 1)) * plotW;
  const yOf = (v: number) => padT + ((maxV - v) / spanV) * plotH;

  const fusedPath = daily16
    .slice(0, 15)
    .map((d, i) => {
      const val = metric === 'tmax' ? d.tmax : metric === 'tmin' ? d.tmin : d.precip;
      return `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(val).toFixed(1)}`;
    })
    .join(' ');

  // 未来 6 周阶段冷暖与降水聚合
  const weeks = Array.from({ length: 6 }, (_, w) => {
    const chunk = daily40.slice(w * 7, Math.min(40, (w + 1) * 7));
    if (!chunk.length) return null;
    const avgMax = +(chunk.reduce((s, d) => s + d.tmax, 0) / chunk.length).toFixed(1);
    const avgMin = +(chunk.reduce((s, d) => s + d.tmin, 0) / chunk.length).toFixed(1);
    const rainSum = +chunk.reduce((s, d) => s + d.precip, 0).toFixed(1);
    return {
      idx: w + 1,
      range: `${formatDateParts(chunk[0].date).md}–${formatDateParts(chunk[chunk.length - 1].date).md}`,
      avgMax,
      avgMin,
      rainSum,
    };
  }).filter(Boolean) as { idx: number; range: string; avgMax: number; avgMin: number; rainSum: number }[];

  return (
    <div className="pb-content-safe">
      <BrandHeader
        bundle={bundle}
        mode="compact"
        pageTag="多源融合"
        canGoBack={canGoBack}
        loading={loading}
        onBack={onBack}
        onOpenCities={onOpenCities}
        onOpenSettings={onOpenSettings}
        onRefresh={onRefresh}
      />

      <div className="space-y-3.5 px-3.5 pt-3.5">
        {/* 1. 共识结论与自动窗口识别 */}
        <section className="paper-card rounded-[22px] p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="flex items-center gap-1.5 text-[15.5px] font-semibold text-[var(--ink-primary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
                <span>六大物理 + AI 模型联合校准</span>
              </h1>
              <p className="mt-1 text-[12px] text-[var(--ink-secondary)]">{consensus.summary}</p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${
                consensus.level === '高'
                  ? 'bg-[#dceee5] text-[#2e6b54]'
                  : consensus.level === '中'
                    ? 'bg-[#efe2c4] text-[#8a6423]'
                    : 'bg-[#f4d7cb] text-[#9b492c]'
              }`}
            >
              共识 {consensus.level}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 text-[12.5px]">
            <div className="rounded-xl bg-[var(--bg-card-soft)] p-2.5">
              <div className="text-[var(--ink-muted)]">最大降温</div>
              <div className="mt-1 font-semibold text-[var(--accent-plum)]">
                {stats40.coolingEvents[0] ? `降 ${stats40.coolingEvents[0].drop}°C` : '暂无强降温'}
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                {stats40.coolingEvents[0]
                  ? `${formatDateParts(stats40.coolingEvents[0].startDate).md}→${formatDateParts(stats40.coolingEvents[0].endDate).md}`
                  : '未来40天平稳'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-card-soft)] p-2.5">
              <div className="text-[var(--ink-muted)]">主要降水期</div>
              <div className="mt-1 font-semibold text-[var(--accent-celadon)]">
                {precip40Summary.streakShortLabel}
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                {stats40.longestRain
                  ? `${formatDateParts(stats40.longestRain.startDate).md}起 · ${stats40.longestRain.totalMm}mm`
                  : '无明显持续雨雪'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-card-soft)] p-2.5">
              <div className="text-[var(--ink-muted)]">最佳晾晒</div>
              <div className="mt-1 font-semibold text-[var(--accent-jade)]">
                {stats40.longestDry ? `连晴 ${stats40.longestDry.length} 天` : '雨雪频繁交替'}
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                {stats40.longestDry ? `${formatDateParts(stats40.longestDry.startDate).md}起干爽` : '注意出行防护'}
              </div>
            </div>
          </div>
        </section>

        {/* 2. 六大模型 15 天同屏曲线对比 */}
        <section className="paper-card rounded-[22px] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-[var(--ink-primary)]">
              <Layers className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
              <span>15天多模型同屏对比</span>
            </h2>
            <div className="inline-flex rounded-xl bg-[var(--bg-card-soft)] p-0.5 text-[12.5px]">
              {(
                [
                  ['tmax', '最高温'],
                  ['tmin', '最低温'],
                  ['precip', '降水量'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setMetric(k)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    metric === k
                      ? 'bg-white text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* 模型开关胶囊 */}
          <div className="mb-3 flex flex-wrap gap-1.5">
            {MODEL_LIST.map((m) => {
              const avail = models[m.key]?.available;
              const on = enabled[m.key] && avail;
              return (
                <button
                  key={m.key}
                  type="button"
                  disabled={!avail}
                  onClick={() => setEnabled((prev) => ({ ...prev, [m.key]: !prev[m.key] }))}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-medium transition ${
                    on
                      ? 'border-[var(--border-strong)] bg-white text-[var(--ink-primary)]'
                      : 'border-transparent bg-[var(--bg-card-soft)] text-[var(--ink-muted)] opacity-60'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: m.color }} />
                  <span>{m.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* 对比 SVG 图 */}
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" role="img" aria-label="六大气象模型15天走势对比图">
            {[maxV, Math.round((maxV + minV) / 2), minV].map((v) => {
              const y = yOf(v);
              return (
                <g key={v}>
                  <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#ECE6DA" strokeWidth="0.9" />
                  <text x={padL - 5} y={y + 3.5} textAnchor="end" fontSize="9.5" fill="#8A97A0">
                    {v}
                    {metric === 'precip' ? '' : '°'}
                  </text>
                </g>
              );
            })}

            {activeModels.map((m) => {
              const arr = models[m.key][metric].slice(0, 15);
              let path = '';
              arr.forEach((v, i) => {
                if (typeof v !== 'number' || !Number.isFinite(v)) return;
                path += `${path ? ' L ' : 'M '}${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`;
              });
              return (
                <path
                  key={m.key}
                  d={path}
                  fill="none"
                  stroke={m.color}
                  strokeWidth="1.5"
                  strokeOpacity="0.8"
                  strokeLinejoin="round"
                />
              );
            })}

            {/* 融合订正最终曲线（粗墨青虚线叠加参考） */}
            <path
              d={fusedPath}
              fill="none"
              stroke="#1C2E3A"
              strokeWidth="2.4"
              strokeDasharray="4 2"
              strokeLinejoin="round"
            />

            {[0, 4, 9, 14].map((i) =>
              baseDates[i] ? (
                <text
                  key={i}
                  x={xOf(i)}
                  y={H - 5}
                  textAnchor={i === 0 ? 'start' : i === 14 ? 'end' : 'middle'}
                  fontSize="9.5"
                  fill="#7E8D96"
                >
                  {formatDateParts(baseDates[i]).md}
                </text>
              ) : null
            )}
          </svg>
          <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
            注：深色加粗虚线为经「离群过滤 + 递减平均偏差订正 + 动态加权」后的最终融合曲线。
          </p>
        </section>

        {/* 3. 近 5 天回测误差与动态权重透明账单 */}
        <section className="paper-card rounded-[22px] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-[var(--ink-primary)]">
              <SlidersHorizontal className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
              <span>近 5 天实时误差校准与动态权重</span>
            </h2>
          </div>

          <div className="space-y-2.5">
            {calibration.map((c) => (
              <div key={c.key} className="rounded-2xl bg-[var(--bg-card-soft)] p-3 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                    <span>{c.shortLabel}</span>
                    {c.outlierDays > 0 && (
                      <span className="rounded-full bg-[#f4d7cb] px-1.5 py-0.5 text-[9.5px] text-[#9b492c]">
                        离群降权 {c.outlierDays}日
                      </span>
                    )}
                  </div>
                  <span className="font-semibold text-[var(--accent-celadon)]">
                    权重 {Math.round(c.dynamicWeight * 100)}%
                  </span>
                </div>

                {/* 权重进度条 */}
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e5dfd3]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.round(c.dynamicWeight * 240))}%`,
                      backgroundColor: c.color,
                    }}
                  />
                </div>

                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--ink-muted)]">
                  <span>
                    {c.calibrated
                      ? `近5天偏差 ${c.bias > 0 ? `+${c.bias}` : c.bias}°C（${
                          Math.abs(c.bias) < 0.25 ? '极准' : c.bias > 0 ? '偏热已扣减' : '偏冷已补正'
                        }）`
                      : '采用东亚先验权重（未命中回测样本）'}
                  </span>
                  {c.calibrated && <span>MAE {c.mae}°C</span>}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. 未来 6 周冷暖与干湿阶段拆解 */}
        <section className="paper-card rounded-[22px] p-4">
          <h2 className="mb-3 flex items-center gap-1.5 text-[15px] font-semibold text-[var(--ink-primary)]">
            <Activity className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
            <span>未来 6 周冷暖阶梯</span>
          </h2>
          <div className="space-y-2">
            {weeks.map((w, i) => {
              const prev = i > 0 ? weeks[i - 1] : null;
              const diff = prev ? +(w.avgMax - prev.avgMax).toFixed(1) : 0;
              const tag = !prev
                ? '基准周'
                : diff <= -2.5
                  ? `转冷 ${diff}°`
                  : diff >= 2.5
                    ? `回暖 +${diff}°`
                    : '平稳';
              const tagCls =
                diff <= -2.5
                  ? 'bg-[#ece6f5] text-[#5e4c7a]'
                  : diff >= 2.5
                    ? 'bg-[#f6e8df] text-[#a55432]'
                    : 'bg-[#ebe6db] text-[#5b6973]';

              return (
                <div
                  key={w.idx}
                  className="flex items-center justify-between rounded-xl bg-[var(--bg-card-soft)] px-3 py-2.5 text-[12px]"
                >
                  <div>
                    <div className="font-semibold text-[var(--ink-primary)]">
                      第 {w.idx} 周 <span className="ml-1 font-normal text-[var(--ink-muted)]">{w.range}</span>
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--ink-secondary)]">
                      均温 {w.avgMin}° ~ {w.avgMax}° · 累计降水 {w.rainSum} mm
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[12.5px] font-medium ${tagCls}`}>{tag}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5. 数据源实时连通状态 */}
        <section className="paper-card rounded-[22px] p-4">
          <h2 className="mb-3 flex items-center gap-1.5 text-[15px] font-semibold text-[var(--ink-primary)]">
            <Database className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
            <span>数据源实时健康状态</span>
          </h2>
          <div className="space-y-2">
            {sourceHealth.map((s) => (
              <div
                key={s.id}
                className="flex items-start justify-between gap-2 rounded-xl bg-[var(--bg-card-soft)] px-3 py-2.5 text-[13px]"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--ink-primary)]">{s.name}</div>
                  <div className="mt-0.5 text-[12px] text-[var(--ink-muted)]">{s.org}</div>
                  <div className="mt-1 text-[12.5px] text-[var(--ink-secondary)]">{s.note}</div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                    s.status === 'ok'
                      ? 'bg-[#dceee5] text-[#2f6b55]'
                      : s.status === 'idle'
                        ? 'bg-[#eae5da] text-[#6d7a84]'
                        : 'bg-[#f4e5c8] text-[#8a6423]'
                  }`}
                >
                  {s.status === 'ok' ? (s.ms ? `${s.ms}ms` : '缓存') : s.status === 'idle' ? '可选槽' : '降级'}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
