import { useEffect, useState, useSyncExternalStore } from 'react';

export interface SchoolPeriod { period: number; start: string; end: string }
export const SCHOOL_TIMES_KEY = 'pe-workbench-school-times-v1';
const CHANGE_EVENT = 'pe-school-times-change';
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const SCHOOL_PRESETS: Record<string, SchoolPeriod[]> = {
  '初中参考': [['08:00','08:45'],['08:55','09:40'],['10:10','10:55'],['11:05','11:50'],['14:00','14:45'],['14:55','15:40'],['15:50','16:35'],['16:45','17:30']].map(([start,end], index) => ({ period: index + 1, start, end })),
  '小学参考': [['08:20','09:00'],['09:10','09:50'],['10:20','11:00'],['11:10','11:50'],['14:00','14:40'],['14:50','15:30'],['15:40','16:20']].map(([start,end], index) => ({ period: index + 1, start, end })),
};

export function validateSchoolTimes(input: unknown): SchoolPeriod[] {
  if (!Array.isArray(input)) throw new Error('作息配置须为节次时间列表');
  const result: SchoolPeriod[] = [];
  for (const row of input) {
    if (!row || typeof row !== 'object' || !Number.isSafeInteger(row.period) || row.period < 1 || typeof row.start !== 'string' || typeof row.end !== 'string' || !TIME.test(row.start) || !TIME.test(row.end)) throw new Error('节次须为正整数，时间须为有效的 HH:MM 格式');
    if (row.end <= row.start) throw new Error(`第 ${row.period} 节结束时间必须晚于开始时间`);
    result.push({ period: row.period, start: row.start, end: row.end });
  }
  result.sort((a,b) => a.period - b.period);
  result.forEach((row, index) => {
    const previous = result[index - 1];
    if (previous && (row.period === previous.period || row.start < previous.end)) throw new Error('节次时间须按先后排列且不能重叠，节次编号不能重复');
  });
  return result;
}

function snapshot() { try { return localStorage.getItem(SCHOOL_TIMES_KEY) ?? '[]'; } catch { return '[]'; } }
function parse(raw: string) { try { return validateSchoolTimes(JSON.parse(raw)); } catch { return []; } }
export function readSchoolTimes() { return parse(snapshot()); }
function changed() { window.dispatchEvent(new Event(CHANGE_EVENT)); }
function persist(times: SchoolPeriod[]) {
  try { localStorage.setItem(SCHOOL_TIMES_KEY, JSON.stringify(validateSchoolTimes(times))); }
  catch (error) { throw new Error(`无法保存作息时间：${error instanceof Error ? error.message : '请检查浏览器存储权限'}`); }
}
export function saveSchoolTimes(times: SchoolPeriod[]) { persist(times); changed(); }
function subscribe(callback: () => void) {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => { window.removeEventListener(CHANGE_EVENT, callback); window.removeEventListener('storage', callback); };
}
export function useSchoolTimes() { return parse(useSyncExternalStore(subscribe, snapshot, () => '[]')); }

export function useLocalNow() {
  const [now,setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  return now;
}

/** Stage settings before changing the database; restore them if the database transaction fails. */
export async function withSchoolTimes<T>(times: SchoolPeriod[] | undefined, update: () => Promise<T>): Promise<T> {
  if (times === undefined) return update(); // Older backups preserve the current school's times.
  const previous = localStorage.getItem(SCHOOL_TIMES_KEY);
  persist(times);
  try { const result = await update(); changed(); return result; }
  catch (error) {
    if (previous === null) localStorage.removeItem(SCHOOL_TIMES_KEY); else localStorage.setItem(SCHOOL_TIMES_KEY, previous);
    changed();
    throw error;
  }
}

export function describeToday<T extends { period: number; status: string }>(items: T[], times: SchoolPeriod[], now: Date) {
  const minute = now.getHours() * 60 + now.getMinutes();
  const toMinute = (value: string) => Number(value.slice(0,2)) * 60 + Number(value.slice(3));
  const eligible = (item: T) => !['已上','停课','取消'].includes(item.status);
  const next = times.length
    ? items.find((item) => { const time = times.find((row) => row.period === item.period); return eligible(item) && time && toMinute(time.start) > minute; })
    : items.find(eligible);
  return items.map((item) => {
    const time = times.find((row) => row.period === item.period);
    const ended = !!time && minute >= toMinute(time.end);
    const inProgress = !!time && eligible(item) && minute >= toMinute(time.start) && minute < toMinute(time.end);
    return { ...item, time, ended, inProgress, isNext: item === next };
  });
}

