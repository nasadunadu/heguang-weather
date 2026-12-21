import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportCrashEvent } from '../../services/analytics';
import { clearAllMemoryCache } from '../../services/cache';
import { clearWeatherCachesOnly } from '../../utils/day40ChartSafety';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

/**
 * 顶层渲染错误边界：
 * - 拦截任何未捕获的首帧/运行期 React 渲染异常，彻底杜绝清空 #root 形成永久静默白屏
 * - 兜底页严格消费宣纸/玄砚语义令牌，支持一键只清天气缓存自愈（完整保留用户城市列表与设置）
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    try {
      reportCrashEvent();
    } catch {
      // 崩溃上报永不二次抛错
    }
  }

  private handleClearCacheAndReload = (): void => {
    try {
      clearAllMemoryCache();
      clearWeatherCachesOnly();
    } catch {
      // ignore storage failure
    }
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false });
    }
  };

  private handleReloadOnly = (): void => {
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false });
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="flex min-h-dvh w-full items-center justify-center bg-[var(--bg-canvas)] px-5 py-8 text-[var(--ink-primary)]"
      >
        <div className="paper-card w-full max-w-[360px] rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 text-center shadow-[var(--shadow-float)]">
          <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-celadon-soft)] text-[var(--accent-celadon)]">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 4L3.5 19H20.5L12 4Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path d="M12 10V13.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              <circle cx="12" cy="16.6" r="1" fill="currentColor" />
            </svg>
          </div>

          <h1 className="text-[18px] leading-snug font-semibold text-[var(--ink-primary)]">
            页面渲染遇到异常，已自动拦截防白屏
          </h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
            可能是本地过期或损坏的天气缓存所致。清理天气缓存后将自动重新同步，你保存的城市列表、主题与设置会完整保留。
          </p>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={this.handleClearCacheAndReload}
              className="w-full rounded-xl bg-[var(--accent-celadon-solid)] px-4 py-3 text-[14.5px] font-semibold text-[#F2EDE3] shadow-xs transition active:scale-[0.985]"
            >
              清理天气缓存并恢复
            </button>
            <button
              type="button"
              onClick={this.handleReloadOnly}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card-soft)] px-4 py-2.5 text-[13.5px] font-medium text-[var(--ink-secondary)] transition active:scale-[0.985]"
            >
              仅刷新重试
            </button>
          </div>
        </div>
      </div>
    );
  }
}
