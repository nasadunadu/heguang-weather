import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TalismanColor } from '../data/dailyCalendarCatalog';
import { formatLocalDateKey, shiftLocalDateKey } from '../services/calendarEngine';

export const BLESSING_STORAGE_KEY = 'hgtc_blessing_records_v1';

export interface BlessingRecord {
  date: string; // 'YYYY-MM-DD'（本地时区）
  lunarDay: number; // 1..30
  talismanId: string;
  color: TalismanColor;
  blessedAt: number; // epoch ms
}

type BlessingStoreMap = Record<string, BlessingRecord>;

function readStore(): BlessingStoreMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BLESSING_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as BlessingStoreMap;
  } catch {
    return {};
  }
}

function writeStore(map: BlessingStoreMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BLESSING_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 隐私模式或存储受限时静默降级
  }
}

function computeStreak(records: BlessingStoreMap, todayKey: string): number {
  let cursor = records[todayKey] ? todayKey : shiftLocalDateKey(todayKey, -1);
  let count = 0;
  while (records[cursor]) {
    count += 1;
    cursor = shiftLocalDateKey(cursor, -1);
    if (count > 3660) break;
  }
  return count;
}

export function useBlessingCheckIn() {
  const [records, setRecords] = useState<BlessingStoreMap>(() => readStore());
  const [todayKey, setTodayKey] = useState<string>(() => formatLocalDateKey());

  // 跨零点与 iOS PWA 后台过夜唤醒自动翻日，杜绝万年历与今日祈福停在昨天
  useEffect(() => {
    const syncToday = () => {
      const next = formatLocalDateKey();
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') syncToday();
    };
    const timer = window.setInterval(syncToday, 30 * 1000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pageshow', syncToday);
    window.addEventListener('focus', syncToday);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pageshow', syncToday);
      window.removeEventListener('focus', syncToday);
    };
  }, []);

  const isBlessed = useCallback(
    (dateKey: string): boolean => Boolean(records[dateKey]),
    [records]
  );

  const getRecord = useCallback(
    (dateKey: string): BlessingRecord | null => records[dateKey] ?? null,
    [records]
  );

  /**
   * 幂等落印：同一日期已签过则保持原记录与原时间戳不变，避免重播动效破坏数据
   */
  const markBlessed = useCallback((entry: Omit<BlessingRecord, 'blessedAt'>): boolean => {
    let added = false;
    setRecords((prev) => {
      if (prev[entry.date]) return prev;
      added = true;
      const next: BlessingStoreMap = {
        ...prev,
        [entry.date]: {
          ...entry,
          blessedAt: Date.now(),
        },
      };
      writeStore(next);
      return next;
    });
    return added;
  }, []);

  const streakDays = useMemo(() => computeStreak(records, todayKey), [records, todayKey]);
  const totalDays = useMemo(() => Object.keys(records).length, [records]);

  return {
    records,
    todayKey,
    isBlessed,
    getRecord,
    markBlessed,
    streakDays,
    totalDays,
  };
}
