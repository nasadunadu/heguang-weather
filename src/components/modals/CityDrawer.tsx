import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  Crosshair,
  Loader2,
  MapPin,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { preloadChinaL3, type RankedCityResult } from '../../constants/chinaCities';
import { HOT_CITIES } from '../../constants/weather';
import {
  buildShareCitiesUrl,
  type CitySnapshot,
} from '../../services/cityStorage';
import { searchCities } from '../../services/geoApi';
import type { CityLocation, WeatherBundle } from '../../types/weather';
import { resolveCityDrawerTempDisplay } from '../../utils/cityDrawerTemp';
import { WeatherIcon } from '../common/WeatherIcon';

interface CityDrawerProps {
  open: boolean;
  cities: CityLocation[];
  activeCityId: string;
  bundlesById?: Record<string, WeatherBundle>;
  citySnapshots?: Record<string, CitySnapshot>;
  locating: boolean;
  onSelect: (id: string) => void;
  onAdd: (city: CityLocation) => void | Promise<void>;
  onRemove: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onPinTop: (id: string) => void;
  onLocate: () => void;
  onClose: () => void;
}

/**
 * 100% 复刻墨迹天气点击「+」后的侧滑抽屉体验（融入和光同尘东方雅致配色，零广告）：
 * - 抽屉从左侧平滑滑入（占 84% 屏宽），主天气页面向右滑出露出约 16% 边缘
 * - 点右侧露出主界面、向左轻滑抽屉或点左上 × 即可平滑收起
 * - 顶栏：× 关闭 + 右侧「同步城市列表」（复制跨设备同步链接）
 * - 列表：大气清爽单行（当前城浅底高亮 + 定位小标与区县副行 + 右侧 18°C 与活态天气图标）
 * - 底部双并排主按钮：「编辑地区」（展开置顶/排序/删除）与「+ 添加地区」（滑入搜索与热门添加）
 */
export function CityDrawer({
  open,
  cities,
  activeCityId,
  bundlesById,
  citySnapshots,
  locating,
  onSelect,
  onAdd,
  onRemove,
  onMove,
  onPinTop,
  onLocate,
  onClose,
}: CityDrawerProps) {
  const [editMode, setEditMode] = useState(false);
  const [addMode, setAddMode] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<RankedCityResult[]>([]);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [syncCopied, setSyncCopied] = useState(false);

  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setEditMode(false);
      setAddMode(false);
      return;
    }
    preloadChinaL3();
  }, [open]);

  // Esc 键关闭抽屉（桌面端友好）
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleSyncCopy = async () => {
    const url = buildShareCitiesUrl(cities);
    try {
      await navigator.clipboard.writeText(url);
      setSyncCopied(true);
      setTimeout(() => setSyncCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  const runSearch = async (overrideQuery?: string) => {
    const raw = overrideQuery ?? inputRef.current?.value ?? query;
    const q = raw.trim();
    if (overrideQuery === undefined && inputRef.current && inputRef.current.value !== query) {
      setQuery(inputRef.current.value);
    }
    const seq = ++searchSeqRef.current;
    if (!q) {
      setResults([]);
      setSearchErr(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    setSearchErr(null);
    try {
      const list = await searchCities(q);
      if (searchSeqRef.current !== seq) return;
      setResults(list);
      if (!list.length) setSearchErr('未找到匹配地点，可尝试输入中国省/市/区县/街道或拼音');
    } catch {
      if (searchSeqRef.current !== seq) return;
      setSearchErr('搜索服务暂时不可用，可直接点击下方热门城市');
    } finally {
      if (searchSeqRef.current === seq) {
        setSearching(false);
      }
    }
  };

  // 输入实时联想（中国四级同源库毫秒级出结果）
  useEffect(() => {
    if (!addMode) return;
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearchErr(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void runSearch(q);
    }, 160);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, addMode]);

  const handleSelectExisting = (id: string) => {
    if (editMode || addingId) return;
    onSelect(id);
    // 等 1 帧让背后 CityPager 先瞬时落位，再平滑收起抽屉，杜绝双层动画撞车
    window.requestAnimationFrame(() => onClose());
  };

  const handleAddCity = async (city: CityLocation) => {
    if (addingId) return;
    inputRef.current?.blur();
    setAddingId(city.id);
    try {
      await onAdd(city);
      // 等 2 帧确保新城市 DOM + 瞬时落位 + GPU 背景纹理全部上屏完成，再平滑收起抽屉
      await new Promise<void>((resolve) =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
      );
    } finally {
      setAddingId(null);
      setResults([]);
      setQuery('');
      setAddMode(false);
      onClose();
    }
  };

  const onDrawerTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onDrawerTouchEnd = (e: React.TouchEvent) => {
    if (!swipeStart.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - swipeStart.current.x;
    const dy = e.changedTouches[0].clientY - swipeStart.current.y;
    swipeStart.current = null;
    // 向左轻滑关闭抽屉
    if (dx < -58 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (addMode) setAddMode(false);
      else onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="absolute inset-0 z-50 flex">
          {/* 左侧 84% 主抽屉面板 */}
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="城市列表与地区管理"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 36 }}
            onTouchStart={onDrawerTouchStart}
            onTouchEnd={onDrawerTouchEnd}
            className="relative z-10 flex h-full w-[85%] flex-col bg-[var(--bg-drawer)] shadow-[12px_0_36px_-10px_rgba(0,0,0,0.34)]"
          >
            {/* 顶部操作栏（严格复刻墨迹：左 × / 返回，右 同步城市列表） */}
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3 pt-safe pb-2.5">
              {addMode ? (
                <button
                  type="button"
                  onClick={() => setAddMode(false)}
                  className="icon-hit gap-1 rounded-full px-2 text-[14px] font-medium text-[var(--accent-celadon)]"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  <span>返回列表</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭城市列表"
                  className="icon-hit rounded-full text-[var(--ink-primary)] hover:bg-[var(--bg-card-soft)]"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              )}

              {!addMode ? (
                <button
                  type="button"
                  onClick={handleSyncCopy}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[14px] font-medium text-[var(--accent-celadon)] hover:bg-[var(--accent-celadon-soft)]"
                >
                  {syncCopied ? (
                    <>
                      <Check className="h-4 w-4 text-[var(--accent-jade)]" aria-hidden="true" />
                      <span className="text-[var(--accent-jade)]">已复制同步链接</span>
                    </>
                  ) : (
                    <span>同步城市列表</span>
                  )}
                </button>
              ) : (
                <span className="pr-2 text-[15px] font-semibold text-[var(--ink-primary)]">添加地区</span>
              )}
            </div>

            {/* 内容主体：模式 1 城市清单 vs 模式 2 添加地区搜索 */}
            {!addMode ? (
              <div className="flex-1 overflow-y-auto">
                <div className="divide-y divide-[var(--border-hairline)]">
                  {cities.map((c, idx) => {
                    const isAct = c.id === activeCityId;
                    const cityBundle = bundlesById?.[c.id];
                    const tempView = resolveCityDrawerTempDisplay({
                      bundle: cityBundle,
                      snapshot: citySnapshots?.[c.id],
                    });

                    return (
                      <motion.div
                        key={c.id}
                        layout
                        className={`flex items-center justify-between gap-2 px-5 py-4 transition-colors ${
                          isAct
                            ? 'bg-[#eef3f4] dark:bg-[var(--accent-celadon-soft)]'
                            : 'bg-transparent hover:bg-[var(--bg-card-soft)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectExisting(c.id)}
                          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[17px] font-medium text-[var(--ink-primary)]">
                                {c.name}
                              </span>
                              {(c.isCurrentGps || idx === 0) && (
                                <MapPin
                                  className="h-4 w-4 shrink-0 text-[var(--ink-primary)]"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                            {c.admin && (
                              <div className="mt-0.5 truncate text-[12.5px] text-[var(--ink-muted)]">
                                {c.admin}
                              </div>
                            )}
                          </div>

                          {!editMode && (
                            <div className="flex shrink-0 items-center gap-2.5">
                              <span
                                className={`tabular-nums ${
                                  tempView.hasLiveTemp
                                    ? 'text-[17px] font-medium text-[var(--ink-primary)]'
                                    : 'text-[14.5px] font-normal text-[var(--ink-muted)]'
                                }`}
                              >
                                {tempView.displayText}
                              </span>
                              {tempView.code !== null && (
                                <WeatherIcon
                                  code={tempView.code}
                                  wxKey={tempView.wxKey}
                                  isNight={!tempView.isDay}
                                  size={24}
                                />
                              )}
                            </div>
                          )}
                        </button>

                        {editMode && (
                          <div className="flex shrink-0 items-center gap-1">
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => onPinTop(c.id)}
                                aria-label={`置顶 ${c.name}`}
                                className="rounded-xl bg-[var(--accent-celadon-soft)] p-2 text-[var(--accent-celadon)]"
                              >
                                <Pin className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => onMove(c.id, -1)}
                                aria-label={`上移 ${c.name}`}
                                className="rounded-xl bg-[var(--bg-card-soft)] p-2 text-[var(--ink-secondary)]"
                              >
                                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                            {idx < cities.length - 1 && (
                              <button
                                type="button"
                                onClick={() => onMove(c.id, 1)}
                                aria-label={`下移 ${c.name}`}
                                className="rounded-xl bg-[var(--bg-card-soft)] p-2 text-[var(--ink-secondary)]"
                              >
                                <ArrowDown className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                            {cities.length > 1 && (
                              <button
                                type="button"
                                onClick={() => onRemove(c.id)}
                                aria-label={`删除 ${c.name}`}
                                className="rounded-xl bg-[var(--accent-terracotta-soft)] p-2 text-[var(--accent-terracotta)]"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
                </div>

                {/* 复刻墨迹底部双并排主按钮：「编辑地区」 & 「+ 添加地区」（零广告） */}
                <div className="grid grid-cols-2 gap-3 px-4 pt-6 pb-8">
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    onClick={() => setEditMode((v) => !v)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-3 text-[15px] font-medium transition ${
                      editMode
                        ? 'bg-[var(--accent-terracotta)] text-white dark:text-[var(--ink-inverse)]'
                        : 'bg-[var(--accent-celadon-solid)] text-[#F2EDE3]'
                    }`}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    <span>{editMode ? '完成编辑' : '编辑地区'}</span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    onClick={() => {
                      setEditMode(false);
                      setAddMode(true);
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-celadon-solid)] py-3 text-[15px] font-medium text-[#F2EDE3]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>添加地区</span>
                  </motion.button>
                </div>

                <p className="px-5 pb-safe-tab text-[12px] leading-relaxed text-[var(--ink-muted)]">
                  提示：已添加城市会自动持久保存在本机，回到首页左右滑动即可按上方顺序丝滑切换天气。
                </p>
              </div>
            ) : (
              /* 添加地区视图 */
              <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSearch();
                  }}
                >
                  <div className="relative flex-1">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      ref={inputRef}
                      type="search"
                      enterKeyHint="search"
                      autoFocus
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onCompositionEnd={(e) => {
                        const v = e.currentTarget.value;
                        setQuery(v);
                      }}
                      placeholder="搜全国省市区县、街道或楼宇（含港澳台）"
                      className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] py-2.5 pr-3 pl-9 text-[14px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-celadon)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searching}
                    className="shrink-0 rounded-xl bg-[var(--accent-celadon-solid)] px-4 text-[14px] font-medium text-[#F2EDE3] disabled:opacity-60"
                  >
                    {searching ? '搜中' : '搜索'}
                  </button>
                </form>

                {searchErr && <p className="text-center text-[13px] text-[var(--accent-terracotta)]">{searchErr}</p>}

                {results.length > 0 && (
                  <div className="paper-card divide-y divide-[var(--border-hairline)] overflow-hidden rounded-2xl">
                    {results.map((r) => {
                      const isAddingThis = addingId === r.id;
                      return (
                      <button
                        key={r.id}
                        type="button"
                        disabled={Boolean(addingId)}
                        onClick={() => void handleAddCity(r)}
                        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-[var(--bg-card-tint)] disabled:opacity-70"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[15.5px] font-semibold text-[var(--ink-primary)]">
                              {r.name}
                            </span>
                            {r.levelTag && (
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                  r.levelTag === '市'
                                    ? 'bg-[var(--accent-celadon-soft)] text-[var(--accent-celadon)]'
                                    : r.levelTag === '区县'
                                      ? 'bg-[var(--bg-card-soft)] text-[var(--ink-secondary)]'
                                      : r.levelTag === '街道'
                                        ? 'bg-[var(--accent-jade-soft)] text-[var(--accent-jade)]'
                                        : r.levelTag === '楼宇'
                                          ? 'bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta)]'
                                          : 'bg-[var(--accent-plum-soft)] text-[var(--accent-plum)]'
                                }`}
                              >
                                {r.levelTag}
                              </span>
                            )}
                          </div>
                          {r.admin && <div className="mt-0.5 truncate text-[12.5px] text-[var(--ink-muted)]">{r.admin}</div>}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-celadon-soft)] px-3 py-1 text-[12.5px] font-medium text-[var(--accent-celadon)]">
                          {isAddingThis ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              <span>加载中</span>
                            </>
                          ) : (
                            '+ 添加'
                          )}
                        </span>
                      </button>
                      );
                    })}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onLocate();
                    setAddMode(false);
                    onClose();
                  }}
                  disabled={locating}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card-tint)] py-3 text-[14px] font-semibold text-[var(--accent-celadon)]"
                >
                  <Crosshair className={`h-4 w-4 ${locating ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{locating ? '正在定位...' : '重新定位当前所在位置'}</span>
                </button>

                <div>
                  <h3 className="mb-2.5 text-[13px] font-semibold text-[var(--ink-muted)]">热门地区</h3>
                  <div className="grid grid-cols-2 gap-2">
                    {HOT_CITIES.map((hc) => {
                      const isAddingThis = addingId === hc.id;
                      return (
                      <button
                        key={hc.id}
                        type="button"
                        disabled={Boolean(addingId)}
                        onClick={() => void handleAddCity(hc)}
                        className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3 py-2.5 text-left text-[13.5px] font-medium text-[var(--ink-primary)] hover:border-[var(--accent-celadon)] hover:text-[var(--accent-celadon)] disabled:opacity-70"
                      >
                        <span>{isAddingThis ? `加载 ${hc.name}...` : `+ ${hc.name}`}</span>
                        {isAddingThis && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-celadon)]" aria-hidden="true" />}
                      </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </motion.aside>

          {/* 右侧 15% 露出主天气界面的点击收起区（复刻墨迹右侧滑出边缘视觉） */}
          <motion.button
            type="button"
            aria-label="点击返回天气主页面"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="h-full w-[15%] bg-[#1c2e3a]/18 backdrop-blur-[1px] dark:bg-black/45"
          />
        </div>
      )}
    </AnimatePresence>
  );
}
