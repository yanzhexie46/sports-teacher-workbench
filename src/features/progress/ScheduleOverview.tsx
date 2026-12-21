import { Link } from 'react-router-dom';
import { useScopedQuery as useLiveQuery } from '../../lib/useScopedQuery';
import { AlertTriangle, CalendarDays, MapPin } from 'lucide-react';
import { db } from '../../db/db';
import { WEEKDAY_LABELS } from '../../db/progress';
import { classLabel, todayISO } from '../../lib/format';
import { Card } from '../../components/ui';
import { describeToday, useLocalNow, useSchoolTimes } from '../../lib/schoolTimes';
import { SchoolTimesSettings } from '../../components/SchoolTimesSettings';

function weekdayOf(date: string) {
  const day = new Date(`${date}T12:00:00`).getDay();
  return ((day + 6) % 7) + 1;
}

function mondayOf(date: string) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shiftDate(date: string, days: number) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions = { month: '2-digit', day: '2-digit' }) {
  return new Intl.DateTimeFormat('zh-CN', options).format(new Date(`${date}T12:00:00`));
}

export default function ScheduleOverview({ semesterId }: { semesterId?: number }) {
  const times = useSchoolTimes();
  const now = useLocalNow();
  const today = todayISO();
  const schedule = useLiveQuery(async () => {
    if (!semesterId) return null;
    const [slots, lessons, classes] = await Promise.all([
      db.timetable.where('semesterId').equals(semesterId).toArray(),
      db.lessons.where('semesterId').equals(semesterId).toArray(),
      db.classes.toArray(),
    ]);
    const classMap = new Map(classes.filter((c) => c.id).map((c) => [c.id!, c]));
    const unitIds = [...new Set(lessons.map((lesson) => lesson.unitId).filter((id): id is number => id !== undefined))];
    const units = await db.units.bulkGet(unitIds);
    const unitMap = new Map(units.filter((unit) => unit?.id).map((unit) => [unit!.id!, unit!]));
    const weekday = weekdayOf(today);
    const monday = mondayOf(today);
    const actualToday = lessons.filter((lesson) => lesson.date === today);
    const todaySlots = slots.filter((slot) => slot.weekday === weekday);
    const todayItems = new Map<string, {
      classId: number; period: number; venue?: string; status: string; sport?: string; lessonId?: number;
    }>();

    for (const slot of todaySlots) {
      const lesson = actualToday.find((item) => item.classId === slot.classId && item.period === slot.period);
      todayItems.set(`${slot.classId}|${slot.period}`, {
        classId: slot.classId,
        period: slot.period,
        venue: slot.venue,
        status: lesson?.status ?? '固定课表',
        sport: lesson?.unitId ? unitMap.get(lesson.unitId)?.sport : undefined,
        lessonId: lesson?.id,
      });
    }
    for (const lesson of actualToday) {
      const key = `${lesson.classId}|${lesson.period}`;
      if (!todayItems.has(key)) todayItems.set(key, {
        classId: lesson.classId,
        period: lesson.period,
        status: lesson.status,
        sport: lesson.unitId ? unitMap.get(lesson.unitId)?.sport : undefined,
        lessonId: lesson.id,
      });
    }

    const bySlot = new Map<string, typeof slots>();
    for (const slot of slots) {
      const key = `${slot.weekday}|${slot.period}`;
      bySlot.set(key, [...(bySlot.get(key) ?? []), slot]);
    }
    const conflicts = new Set([...bySlot.entries()].filter(([, values]) => values.length > 1).map(([key]) => key));
    const weekLessons = lessons.filter((lesson) => lesson.date >= monday && lesson.date <= shiftDate(monday, 6));
    const sortedToday = [...todayItems.values()].sort((a, b) => a.period - b.period || a.classId - b.classId);
    const todayList = sortedToday.map((item) => ({
      ...item,
      className: classMap.get(item.classId) ? classLabel(classMap.get(item.classId)!) : '班级已删除',
    }));

    return {
      todayList,
      slots,
      classMap,
      conflicts,
      monday,
      weekLessons,
      unitMap,
      periods: [...new Set(slots.map((slot) => slot.period))].sort((a, b) => a - b),
    };
  }, [semesterId, today]);
  const todayList = describeToday(schedule?.todayList ?? [], times, now);

  if (!semesterId) return null;

  return (
    <Card className="mb-6 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <CalendarDays size={17} className="text-indigo-600" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-800">本周课表</h2>
          <span className="text-xs text-slate-400">{schedule ? `${formatDate(schedule.monday, { year: 'numeric', month: '2-digit', day: '2-digit' })} 起 · 当前日高亮` : '—'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2"><SchoolTimesSettings /><Link to="/progress" className="rounded text-xs font-medium text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">管理课表与课次 →</Link></div>
      </div>

      {schedule && schedule.slots.length > 0 ? (
        <div className="overflow-x-auto">
          <table aria-label="本周固定课表" className="w-full min-w-[900px] table-fixed border-collapse text-left text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500">
                <th className="w-32 px-3 py-2.5 font-medium">节次</th>
                {WEEKDAY_LABELS.map((day, index) => {
                  const date = shiftDate(schedule.monday, index);
                  const isToday = date === todayISO();
                  return <th key={day} className={`px-2 py-2.5 font-medium ${isToday ? 'bg-indigo-50 text-indigo-700' : ''}`}>
                    {day}<span className="ml-1 text-[10px] opacity-70">{formatDate(date)}</span>{isToday ? ' · 今天' : ''}
                  </th>;
                })}
              </tr>
            </thead>
            <tbody>
              {[...new Set([...schedule.periods, ...times.map((row) => row.period)])].sort((a,b) => a-b).map((period) => <tr key={period} className="border-t border-slate-100 align-top">
                <th className="px-3 py-2.5 font-medium text-slate-500">第 {period} 节{times.find((row) => row.period === period) ? <span className="mt-1 block whitespace-nowrap text-[10px]">{times.find((row) => row.period === period)!.start}–{times.find((row) => row.period === period)!.end}</span> : null}</th>
                {WEEKDAY_LABELS.map((day, index) => {
                  const weekday = index + 1;
                  const cellSlots = schedule.slots.filter((slot) => slot.weekday === weekday && slot.period === period);
                  const isToday = shiftDate(schedule.monday, index) === todayISO();
                  const conflict = schedule.conflicts.has(`${weekday}|${period}`);
                  const actual = schedule.weekLessons.find((lesson) => weekdayOf(lesson.date) === weekday && lesson.period === period);
                  return <td key={day} className={`h-16 border-l border-slate-100 p-1.5 ${isToday ? 'bg-indigo-50/40' : ''} ${conflict ? 'bg-rose-50' : ''}`}>
                    {cellSlots.map((slot) => {
                      const cls = schedule.classMap.get(slot.classId);
                      const lesson = schedule.weekLessons.find((item) => item.classId === slot.classId && item.period === period && weekdayOf(item.date) === weekday);
                      const sport = lesson?.unitId ? schedule.unitMap.get(lesson.unitId)?.sport : undefined;
                      return <Link key={slot.id} to={cls?.id ? `/classes/${cls.id}` : '/progress'}
                        className={`block rounded-md border px-2 py-1.5 leading-snug transition hover:border-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${conflict ? 'border-rose-200 bg-white' : 'border-slate-200 bg-white'} ${lesson?.status === '已上' || (isToday && times.some((row) => row.period === period && row.end <= `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`)) ? 'opacity-60' : ''}`}>
                        <span className="block truncate font-medium text-slate-800">{cls ? classLabel(cls) : '班级已删除'}</span>
                        <span className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-slate-500">
                          <MapPin size={10} aria-hidden="true" />{slot.venue || '未设场地'}{sport ? ` · ${sport}` : ''}
                        </span>
                      </Link>;
                    })}
                    {conflict && <div className="mt-1 flex items-center gap-1 text-[10px] font-medium text-rose-700"><AlertTriangle size={11} aria-hidden="true" />时间冲突</div>}
                    {!cellSlots.length && actual && <span className="text-[10px] text-slate-400">临时课</span>}
                  </td>;
                })}
              </tr>)}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="px-5 py-4 text-sm text-slate-500">本学期还没有固定课表。到教学进度添加时间点后，这里会显示整周安排。</div>
      )}

      <div role="region" aria-label="今日课程" className="border-t border-slate-200 px-5 py-3">
        <div className="mb-2 text-xs font-semibold text-slate-700">今天 · {formatDate(todayISO(), { year: 'numeric', month: '2-digit', day: '2-digit' })}</div>
        {todayList.length ? <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {todayList.map((item) => <Link key={`${item.classId}-${item.period}`} to={item.lessonId ? `/classes/${item.classId}` : '/progress'}
            className={`flex min-w-0 items-center justify-between gap-2 rounded-lg border px-3 py-2 hover:border-indigo-300 hover:bg-indigo-50/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${item.isNext || item.inProgress ? 'border-indigo-300 bg-indigo-50/70 ring-1 ring-indigo-200' : item.ended || item.status === '已上' ? 'border-slate-100 bg-slate-50/70 opacity-75' : 'border-slate-200 bg-white'}`}>
            <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-800">第 {item.period} 节 · {item.className}</span>
              <span className="block truncate text-xs text-slate-500">{item.time ? `${item.time.start}–${item.time.end} · ` : ''}{item.venue || '未设场地'}{item.sport ? ` · ${item.sport}` : ''}</span></span>
            <span className="flex shrink-0 flex-col items-end gap-1"><span className={`rounded-full px-2 py-0.5 text-[10px] ${item.isNext || item.inProgress ? 'bg-indigo-100 text-indigo-700' : item.status === '已上' ? 'bg-slate-100 text-slate-500' : item.status === '停课' || item.status === '取消' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>{item.inProgress ? '进行中' : item.isNext ? '下一节' : item.ended && !['已上','停课','取消'].includes(item.status) ? '已结束' : item.status}</span>{item.isNext && item.status !== '固定课表' ? <span className="text-[10px] text-slate-400">{item.status}</span> : null}</span>
          </Link>)}
        </div> : <p className="text-xs text-slate-500">今天没有固定课次</p>}
      </div>
    </Card>
  );
}

