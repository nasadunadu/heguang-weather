import { ArrowDownToLine, ExternalLink, Sparkles } from 'lucide-react';
import type { AppUpdateInfo } from '../../services/nativeBridge';
import { ModalSheet } from '../common/ModalSheet';

interface UpdateModalProps {
  open: boolean;
  info: AppUpdateInfo | null;
  onDownload: () => void;
  onOpenPage: () => void;
  onSkip: () => void;
}

export function UpdateModal({
  open,
  info,
  onDownload,
  onOpenPage,
  onSkip,
}: UpdateModalProps) {
  if (!info) return null;

  return (
    <ModalSheet
      open={open}
      title="发现新版本"
      subtitle={`和光天气 v${info.currentVersion} → v${info.latestVersion}${info.sizeLabel ? ` · ${info.sizeLabel}` : ''}`}
      onClose={onSkip}
    >
      <div className="space-y-4 text-[13px]">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card-tint)] p-3.5">
          <div className="mb-2 flex items-center gap-1.5 font-semibold text-[var(--accent-celadon-deep)]">
            <Sparkles className="h-4 w-4 text-[var(--accent-terracotta)]" aria-hidden="true" />
            <span>v{info.latestVersion} 更新内容</span>
          </div>
          <ul className="space-y-1.5 text-[12.5px] leading-relaxed text-[var(--ink-primary)]">
            {info.notes.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-celadon)]" aria-hidden="true" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={onDownload}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-celadon-solid)] px-4 py-3 text-[14px] font-semibold text-[#F2EDE3] shadow-xs transition active:scale-[0.985]"
          >
            <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
            <span>立即下载更新{info.sizeLabel ? `（${info.sizeLabel}）` : ''}</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenPage}
              className="flex items-center justify-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card-soft)] py-2.5 text-[12.5px] font-medium text-[var(--ink-secondary)] active:scale-[0.985]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>打开下载页</span>
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] py-2.5 text-[12.5px] font-medium text-[var(--ink-muted)] active:scale-[0.985]"
            >
              暂不更新
            </button>
          </div>
        </div>

        <p className="text-center text-[11.5px] text-[var(--ink-muted)]">
          同签名正式包，下载后直接覆盖安装，已添加的城市与设置完整保留。
        </p>
      </div>
    </ModalSheet>
  );
}
