import { AlertTriangle, ChevronRight, Clock, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { WeatherAlert } from '../../types/weather';
import { ModalSheet } from '../common/ModalSheet';

interface WeatherAlertBannerProps {
  alerts: WeatherAlert[];
  locationName: string;
}

interface AlertVisualTone {
  badgeText: string;
  borderLeft: string;
  cardBorder: string;
  cardBg: string;
  iconColor: string;
  badgeBg: string;
  badgeColor: string;
  pillBg: string;
  pillColor: string;
}

function resolveAlertTone(alert: WeatherAlert): AlertVisualTone {
  const raw = `${alert.level} ${alert.title}`.toLowerCase();
  if (raw.includes('red') || raw.includes('红') || raw.includes('extreme')) {
    return {
      badgeText: '红色预警',
      borderLeft: 'border-l-[#C9362B] dark:border-l-[#F27E74]',
      cardBorder: 'border-[#F0BDB8] dark:border-[#F27E74]/34',
      cardBg: 'bg-[#FDF4F3] dark:bg-[#2B282D]',
      iconColor: 'text-[#C9362B] dark:text-[#F27E74]',
      badgeBg: 'bg-[#C9362B] dark:bg-[#C2382C]',
      badgeColor: 'text-[#FFF2EE]',
      pillBg: 'bg-[#FCE5E3] dark:bg-[#3D2F33]',
      pillColor: 'text-[#A6251C] dark:text-[#F27E74]',
    };
  }
  if (raw.includes('orange') || raw.includes('橙') || raw.includes('severe')) {
    return {
      badgeText: '橙色预警',
      borderLeft: 'border-l-[#D96A1F] dark:border-l-[#F59F60]',
      cardBorder: 'border-[#F2CBB0] dark:border-[#F59F60]/34',
      cardBg: 'bg-[#FEF7F1] dark:bg-[#2B2B2B]',
      iconColor: 'text-[#D96A1F] dark:text-[#F59F60]',
      badgeBg: 'bg-[#D96A1F] dark:bg-[#A8501A]',
      badgeColor: 'text-[#FFF4EA]',
      pillBg: 'bg-[#FDEBD9] dark:bg-[#3D3530]',
      pillColor: 'text-[#A64C10] dark:text-[#F59F60]',
    };
  }
  if (raw.includes('yellow') || raw.includes('黄') || raw.includes('moderate')) {
    return {
      badgeText: '黄色预警',
      borderLeft: 'border-l-[#C98A14] dark:border-l-[#ECC35A]',
      cardBorder: 'border-[#EDD89E] dark:border-[#ECC35A]/34',
      cardBg: 'bg-[#FEFBF0] dark:bg-[#2B2F2A]',
      iconColor: 'text-[#C2810D] dark:text-[#ECC35A]',
      badgeBg: 'bg-[#C98A14] dark:bg-[#E0B23E]',
      badgeColor: 'text-white dark:text-[#1C1505]',
      pillBg: 'bg-[#FBF0CF] dark:bg-[#3C3C2F]',
      pillColor: 'text-[#8C5A05] dark:text-[#ECC35A]',
    };
  }
  if (raw.includes('blue') || raw.includes('蓝') || raw.includes('minor')) {
    return {
      badgeText: '蓝色预警',
      borderLeft: 'border-l-[#1D74B8] dark:border-l-[#70B9ED]',
      cardBorder: 'border-[#BBD9EE] dark:border-[#70B9ED]/34',
      cardBg: 'bg-[#F3F9FD] dark:bg-[#1E2E39]',
      iconColor: 'text-[#1D74B8] dark:text-[#70B9ED]',
      badgeBg: 'bg-[#1D74B8] dark:bg-[#2A6FB0]',
      badgeColor: 'text-[#F2F8FF]',
      pillBg: 'bg-[#E1F0FB] dark:bg-[#253A49]',
      pillColor: 'text-[#13558A] dark:text-[#70B9ED]',
    };
  }
  return {
    badgeText: '气象预警',
    borderLeft: 'border-l-[var(--accent-terracotta)]',
    cardBorder: 'border-[#E8D0C5] dark:border-[#E4976E]/34',
    cardBg: 'bg-[#FBF6F3] dark:bg-[#2B2929]',
    iconColor: 'text-[var(--accent-terracotta)]',
    badgeBg: 'bg-[var(--accent-terracotta)] dark:bg-[#A8501A]',
    badgeColor: 'text-[#FFF4EA]',
    pillBg: 'bg-[#F6E6DE] dark:bg-[#363131]',
    pillColor: 'text-[#8F4324] dark:text-[#E4976E]',
  };
}

function formatAlertPubTime(pubTime: string): string {
  if (!pubTime) return '';
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(pubTime.trim())) {
    const ms = Date.parse(pubTime.trim());
    if (Number.isFinite(ms)) {
      const bj = new Date(ms + 8 * 3600 * 1000).toISOString();
      return `${Number(bj.slice(5, 7))}月${Number(bj.slice(8, 10))}日 ${bj.slice(11, 16)} 发布`;
    }
  }
  const m = pubTime.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
  if (!m) return pubTime.trim();
  return `${Number(m[2])}月${Number(m[3])}日 ${m[4]}:${m[5]} 发布`;
}

function splitAlertBody(text: string): { main: string; guidance: string | null } {
  const cleaned = text.trim();
  if (!cleaned) return { main: '请密切关注当地气象台最新发布的预警动态与防范提示。', guidance: null };
  const idx = cleaned.search(/(?:防御指南|防御措施|防范建议|防风指南)[：:]/);
  if (idx > 0) {
    return {
      main: cleaned.slice(0, idx).trim(),
      guidance: cleaned.slice(idx).trim(),
    };
  }
  return { main: cleaned, guidance: null };
}

/**
 * 首页官方气象预警入口卡 + 全文详情弹窗（Web / Android 双端同源）：
 * - 入口条保留 2 行摘要不压首屏，提供明确「查看全文 > / 共 N 条 >」引导
 * - 点击任意区域立即弹出 ModalSheet 详情卡片，完整展示全部生效预警正文与防御提示
 */
export function WeatherAlertBanner({ alerts, locationName }: WeatherAlertBannerProps) {
  const [open, setOpen] = useState(false);

  const activeAlerts = useMemo(() => {
    const now = Date.now();
    return alerts.filter((a) => {
      if (!a?.expireTime) return true;
      const expMs = Date.parse(a.expireTime);
      return !Number.isFinite(expMs) || expMs > now;
    });
  }, [alerts]);

  if (!activeAlerts.length) return null;

  const primary = activeAlerts[0];
  const primaryTone = resolveAlertTone(primary);
  const count = activeAlerts.length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`查看${primary.title}完整通告`}
        className={`paper-card group flex w-full items-start gap-2.5 rounded-2xl border-l-4 ${primaryTone.borderLeft} px-4 py-3 text-left transition active:scale-[0.99]`}
      >
        <AlertTriangle
          className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${primaryTone.iconColor}`}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 text-[14.5px]">
          <div className="flex items-start justify-between gap-2">
            <div className="leading-snug font-semibold text-[var(--ink-primary)]">
              {primary.title}
            </div>
            <span
              className={`mt-0.5 inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${primaryTone.pillBg} ${primaryTone.pillColor}`}
            >
              <span>{count > 1 ? `共${count}条` : '全文'}</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          {primary.text && (
            <p className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
              {primary.text}
            </p>
          )}
        </div>
      </button>

      <ModalSheet
        open={open}
        title="官方气象预警"
        subtitle={`${locationName} · 当前 ${count} 条生效预警`}
        onClose={() => setOpen(false)}
      >
        <div className="space-y-3.5 pb-2">
          {activeAlerts.map((alert) => {
            const tone = resolveAlertTone(alert);
            const pubLabel = formatAlertPubTime(alert.pubTime);
            const { main, guidance } = splitAlertBody(alert.text);

            return (
              <article
                key={alert.id || alert.title}
                className={`overflow-hidden rounded-2xl border ${tone.cardBorder} bg-[var(--bg-card)] shadow-[0_6px_18px_-14px_rgba(24,43,55,0.25)]`}
              >
                {/* 顶部预警色标抬头 */}
                <div className={`flex flex-wrap items-center justify-between gap-2 border-b ${tone.cardBorder} ${tone.cardBg} px-4 py-2.5`}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${tone.badgeBg} ${tone.badgeColor}`}
                    >
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      <span>{tone.badgeText}</span>
                    </span>
                    {alert.typeName && !tone.badgeText.includes(alert.typeName) && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${tone.pillBg} ${tone.pillColor}`}
                      >
                        {alert.typeName}
                      </span>
                    )}
                  </div>
                  {pubLabel && (
                    <span className="inline-flex items-center gap-1 text-[11.5px] font-medium tabular-nums text-[var(--ink-muted)]">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      <span>{pubLabel}</span>
                    </span>
                  )}
                </div>

                {/* 完整标题与零截断正文 */}
                <div className="space-y-3 px-4 py-3.5">
                  <h3 className="text-[16px] leading-snug font-bold text-[var(--ink-primary)] select-text">
                    {alert.title}
                  </h3>

                  <p className="whitespace-pre-line text-[14.5px] leading-[1.75] text-[var(--ink-secondary)] select-text">
                    {main}
                  </p>

                  {guidance && (
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card-soft)] px-3.5 py-2.5">
                      <div className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">
                        <ShieldAlert className={`h-3.5 w-3.5 ${tone.iconColor}`} aria-hidden="true" />
                        <span>防范与应对建议</span>
                      </div>
                      <p className="whitespace-pre-line text-[13.5px] leading-[1.7] text-[var(--ink-secondary)] select-text">
                        {guidance.replace(/^(?:防御指南|防御措施|防范建议|防风指南)[：:]\s*/, '')}
                      </p>
                    </div>
                  )}
                </div>
              </article>
            );
          })}

          <p className="px-1 text-center text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
            来源：各地气象台官方发布 · 预警解除后自动撤下
          </p>
        </div>
      </ModalSheet>
    </>
  );
}
