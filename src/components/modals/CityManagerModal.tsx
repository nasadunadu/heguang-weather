import {
  ArrowDown,
  ArrowUp,
  Check,
  Crosshair,
  MapPin,
  Pin,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { getWmoInfo, HOT_CITIES } from '../../constants/weather';
import {
  buildShareCitiesUrl,
  fetchCitiesSnapshots,
  type CitySnapshot,
} from '../../services/cityStorage';
import { searchCities } from '../../services/geoApi';
import type { CityLocation } from '../../types/weather';
import { ModalSheet } from '../common/ModalSheet';
import { WeatherIcon } from '../common/WeatherIcon';

interface CityManagerModalProps {
  open: boolean;
  cities: CityLocation[];
  activeCityId: string;
  locating: boolean;
  onSelect: (id: string) => void;
  onAdd: (city: CityLocation) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onPinTop: (id: string) => void;
  onLocate: () => void;
  onClose: () => void;
}

function getCardBackdrop(snap?: CitySnapshot): { src: string; dark: boolean } {
  const base = import.meta.env.BASE_URL || './';
  if (!snap) return { src: `${base}scenes/scene-sunny.jpg`, dark: false };
  if (!snap.isDay) return { src: `${base}scenes/scene-night.jpg`, dark: true };
  const info = getWmoInfo(snap.code, snap.wxKey);
  if (info.scene === 'rainy') return { src: `${base}scenes/scene-rainy.jpg`, dark: false };
  return { src: `${base}scenes/scene-sunny.jpg`, dark: false };
}

export function CityManagerModal({
  open,
  cities,
  activeCityId,
  locating,
  onSelect,
  onAdd,
  onRemove,
  onMove,
  onPinTop,
  onLocate,
  onClose,
}: CityManagerModalProps) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<CityLocation[]>([]);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<Record<string, CitySnapshot>>({});
  const [copiedLink, setCopiedLink] = useState(false);

  // 打开城市管理墙时，单次批量拉取全部已关注城市的实时温度与天气风景
  useEffect(() => {
    if (!open || !cities.length) return;
    let alive = true;
    fetchCitiesSnapshots(cities).then((map) => {
      if (alive) setSnapshots(map);
    });
    return () => {
      alive = false;
    };
  }, [open, cities]);

  const runSearch = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchErr(null);
    try {
      const list = await searchCities(q);
      setResults(list);
      if (!list.length) setSearchErr('未找到匹配地点，可尝试输入区县或上级城市名');
    } catch {
      setSearchErr('搜索服务暂时不可用，可直接点击下方快捷添加');
    } finally {
      setSearching(false);
    }
  };

  const handleCopyShareUrl = async () => {
    const url = buildShareCitiesUrl(cities);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <ModalSheet
      open={open}
      title="城市风景墙"
      subtitle="自动记住本机列表 · 首页左右滑动顺次切换"
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* 搜索框 */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch()}
              placeholder="搜索全国省市区县、街道或楼宇（含港澳台）"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-white py-2.5 pr-3 pl-9 text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-celadon)] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={runSearch}
            disabled={searching}
            className="shrink-0 rounded-xl bg-[var(--accent-celadon)] px-4 text-[13px] font-medium text-white disabled:opacity-60"
          >
            {searching ? '搜中' : '搜索'}
          </button>
        </div>

        {/* 搜索结果 */}
        {searchErr && <p className="text-center text-[12px] text-[var(--accent-terracotta)]">{searchErr}</p>}
        {results.length > 0 && (
          <div className="paper-card divide-y divide-[var(--border-hairline)] overflow-hidden rounded-2xl">
            {results.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  onAdd(r);
                  setResults([]);
                  setQuery('');
                  onClose();
                }}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left transition hover:bg-[var(--bg-card-tint)]"
              >
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">{r.name}</div>
                  {r.admin && <div className="text-[11px] text-[var(--ink-muted)]">{r.admin}</div>}
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-celadon-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-celadon)]">
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  添加
                </span>
              </button>
            ))}
          </div>
        )}

        {/* 操作条：GPS 定位 + 复制多城配置链接（跨设备一键迁移） */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onLocate();
              onClose();
            }}
            disabled={locating}
            className="flex items-center justify-center gap-1.5 rounded-2xl border border-[#cfe0e5] bg-[var(--bg-card-tint)] py-2.5 text-[12px] font-semibold text-[var(--accent-celadon)] transition hover:bg-[#dfecf0]"
          >
            <Crosshair className={`h-3.5 w-3.5 ${locating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{locating ? '定位中...' : 'GPS 自动定位'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyShareUrl}
            className="flex items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-hairline)] bg-white py-2.5 text-[12px] font-medium text-[var(--ink-secondary)] transition hover:border-[var(--accent-celadon)] hover:text-[var(--accent-celadon)]"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-[var(--accent-jade)]" aria-hidden="true" />
                <span className="text-[var(--accent-jade)]">已复制迁移链接</span>
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>复制多城迁移链接</span>
              </>
            )}
          </button>
        </div>

        {/* 墨迹/iOS 级实况天气风景卡片墙 */}
        <div>
          <div className="mb-2 flex items-center justify-between text-[11.5px] text-[var(--ink-muted)]">
            <h3 className="font-semibold">已关注城市（{cities.length}）</h3>
            <span>顺序即首页左右滑动顺序</span>
          </div>

          <div className="space-y-2.5">
            {cities.map((c, idx) => {
              const isAct = c.id === activeCityId;
              const snap = snapshots[c.id];
              const bg = getCardBackdrop(snap);
              const wmo = snap ? getWmoInfo(snap.code, snap.wxKey) : null;

              return (
                <motion.div
                  key={c.id}
                  layout
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className={`relative overflow-hidden rounded-[20px] border transition ${
                    isAct
                      ? 'border-[var(--accent-celadon)] ring-2 ring-[var(--accent-celadon)]/25'
                      : 'border-[var(--border-hairline)]'
                  }`}
                >
                  {/* 实时天气水乡缩略背景 */}
                  <div
                    className="pointer-events-none absolute inset-0 bg-cover bg-center"
                    style={{ backgroundImage: `url(${bg.src})` }}
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: bg.dark
                        ? 'linear-gradient(90deg, rgba(20,34,46,0.78) 0%, rgba(28,48,64,0.56) 100%)'
                        : 'linear-gradient(90deg, rgba(250,247,240,0.88) 0%, rgba(246,243,236,0.68) 65%, rgba(246,243,236,0.82) 100%)',
                    }}
                    aria-hidden="true"
                  />

                  <div className="relative z-10 flex items-center justify-between gap-2 px-3.5 py-3">
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(c.id);
                        onClose();
                      }}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <MapPin
                            className={`h-3.5 w-3.5 shrink-0 ${
                              bg.dark ? 'text-[#A9D0DF]' : 'text-[var(--accent-celadon)]'
                            }`}
                            aria-hidden="true"
                          />
                          <span
                            className={`truncate text-[14.5px] font-semibold ${
                              bg.dark ? 'text-white' : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {c.name}
                          </span>
                          {idx === 0 && (
                            <span className="shrink-0 rounded-full bg-[var(--accent-seal)] px-1.5 py-0.5 text-[9.5px] font-medium text-white">
                              {c.isCurrentGps ? '定位' : '主城'}
                            </span>
                          )}
                        </div>
                        <div
                          className={`mt-1 flex items-center gap-2 text-[11px] ${
                            bg.dark ? 'text-white/75' : 'text-[var(--ink-secondary)]'
                          }`}
                        >
                          <span>{wmo ? wmo.text : c.admin || '同步中...'}</span>
                          {snap && (
                            <>
                              <span className="opacity-40">·</span>
                              <span>
                                {snap.tmax}° / {snap.tmin}°
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {snap && <WeatherIcon code={snap.code} isNight={!snap.isDay} size={24} />}
                        <span
                          className={`font-serif-editorial text-[28px] leading-none font-normal ${
                            bg.dark ? 'text-white' : 'text-[var(--ink-primary)]'
                          }`}
                        >
                          {snap ? `${snap.temp}°` : '--'}
                        </span>
                      </div>
                    </button>

                    {/* 右侧置顶 / 上下排序 / 删除精巧控制列 */}
                    <div
                      className={`flex shrink-0 items-center gap-0.5 rounded-xl px-1 py-0.5 backdrop-blur-xs ${
                        bg.dark ? 'bg-black/25 text-white/85' : 'bg-white/70 text-[var(--ink-secondary)]'
                      }`}
                    >
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() => onPinTop(c.id)}
                          aria-label={`置顶 ${c.name} 为主城`}
                          title="置顶为主城"
                          className="rounded-lg p-1.5 hover:bg-black/10"
                        >
                          <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() => onMove(c.id, -1)}
                          aria-label={`上移 ${c.name}`}
                          className="rounded-lg p-1.5 hover:bg-black/10"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {idx < cities.length - 1 && (
                        <button
                          type="button"
                          onClick={() => onMove(c.id, 1)}
                          aria-label={`下移 ${c.name}`}
                          className="rounded-lg p-1.5 hover:bg-black/10"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {cities.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemove(c.id)}
                          aria-label={`删除 ${c.name}`}
                          className="rounded-lg p-1.5 hover:bg-[#c86d44]/20 hover:text-[var(--accent-terracotta)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* 快捷添加热门城市 */}
        <div>
          <h3 className="mb-2 text-[12px] font-semibold text-[var(--ink-muted)]">快捷添加</h3>
          <div className="flex flex-wrap gap-2">
            {HOT_CITIES.map((hc) => (
              <button
                key={hc.id}
                type="button"
                onClick={() => {
                  onAdd(hc);
                  onClose();
                }}
                className="rounded-full border border-[var(--border-hairline)] bg-white px-3 py-1.5 text-[12px] text-[var(--ink-secondary)] transition hover:border-[var(--accent-celadon)] hover:text-[var(--accent-celadon)]"
              >
                + {hc.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </ModalSheet>
  );
}
