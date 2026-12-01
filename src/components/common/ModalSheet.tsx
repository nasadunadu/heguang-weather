import { ChevronLeft, X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useSwipeBack } from '../../hooks/useSwipeBack';

interface ModalSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * 原生 <dialog closedby="any"> + Safari 点击坐标边界降级 + PWA 边缘滑动关闭 + 显式返回/关闭按钮
 */
export function ModalSheet({ open, title, subtitle, onClose, children }: ModalSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { dragOffset, handlers } = useSwipeBack({
    enabled: open,
    onBack: onClose,
    edgeWidth: 48,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      if (open) onClose();
    };
    dialog.addEventListener('close', handleClose);

    const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        dialog.close();
      }
    };

    if (!supportsClosedBy) {
      dialog.addEventListener('click', handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (!supportsClosedBy) {
        dialog.removeEventListener('click', handleBackdropClick);
      }
    };
  }, [open, onClose]);

  if (!open) {
    return (
      <dialog
        ref={dialogRef}
        className="wg-dialog"
        aria-labelledby={titleId}
        {...({ closedby: 'any' } as Record<string, string>)}
      />
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="wg-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div
        {...handlers}
        style={{
          transform: dragOffset ? `translateX(${dragOffset}px)` : undefined,
          transition: dragOffset ? 'none' : 'transform 180ms ease',
        }}
        className="mx-3 my-4 flex max-h-[86dvh] flex-col overflow-hidden rounded-[26px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] shadow-[var(--shadow-float)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-2.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="返回"
            className="icon-hit gap-0.5 rounded-full px-2 text-xs font-medium text-[var(--accent-celadon)] hover:bg-[var(--accent-celadon-soft)]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>返回</span>
          </button>
          <div className="min-w-0 text-center">
            <h2 id={titleId} className="text-[15px] font-semibold text-[var(--ink-primary)]">
              {title}
            </h2>
            {subtitle && <p className="text-[11px] text-[var(--ink-muted)]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="icon-hit rounded-full text-[var(--ink-secondary)] hover:bg-[var(--bg-card-soft)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>
      </div>
    </dialog>
  );
}
