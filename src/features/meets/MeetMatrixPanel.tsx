import { useMemo, useState } from 'react';
import { useScopedQuery } from '../../lib/useScopedQuery';
import { loadEntryContext } from '../../db/meetEntryContext';
import { buildParticipationMatrix } from '../../db/meetMatrix';
import { entryMemberIds } from '../../db/meetRules';
import { Button,Card,Field,Select } from '../../components/ui';
import { classLabel } from '../../lib/format';

export function MeetMatrixPanel({meetId}: {meetId:number}) {
  const context = useScopedQuery(() => loadEntryContext(meetId),[meetId]);
  const [group,setGroup] = useState('');const [selection,setSelection] = useState<[number,number]|null>(null);
  const events = useMemo(() => (context?.events ?? []).filter((event) => !group || event.group === group),[context,group]);
  const matrix = useMemo(() => buildParticipationMatrix(events,context?.entries ?? [],context?.meet),[events,context]);
  const pairsById = useMemo(() => {
    const map = new Map<string,(typeof matrix.pairs)[number]>();
    for (const pair of matrix.pairs) {map.set(`${pair.first.id}-${pair.second.id}`,pair);map.set(`${pair.second.id}-${pair.first.id}`,pair);}
    return map;
  },[matrix]);
  const labels = useMemo(() => {
    const students = new Map((context?.students ?? []).map((student) => [student.id!,student]));
    const classes = new Map((context?.classes ?? []).map((cls) => [cls.id!,cls]));
    const map = new Map<number,string>();
    for (const entry of context?.entries ?? []) for (const id of entryMemberIds(entry)) {
      const cls = classes.get(entry.classId);
      if (!map.has(id)) map.set(id,`${students.get(id)?.name ?? `学生${id}`} · ${cls ? classLabel(cls) : '班级已删除'}`);
    }
    return map;
  },[context]);
  const max = Math.max(1,...matrix.counts.flat());
  function studentLabel(id: number) {
    return labels.get(id) ?? `学生${id}`;
  }
  const selectedIds = selection ? [...(matrix.members.get(selection[0]) ?? [])].filter((id) => matrix.members.get(selection[1])?.has(id)) : [];
  const conflicts = matrix.pairs.filter((pair) => pair.conflict);
  return <div className="space-y-4"><Card className="p-4"><Field label="矩阵组别"><Select aria-label="矩阵组别" value={group} onChange={(e) => {setGroup(e.target.value);setSelection(null);}}><option value="">全部组别</option>{[...new Set((context?.events ?? []).map((event) => event.group))].map((name) => <option key={name}>{name}</option>)}</Select></Field><p className="mt-2 text-xs text-slate-500">按实际运动员去重，包含全部接力/集体成员；对角线为参赛人数，不是队数。悬停看名单，点击展开；⚠ 表示共同运动员的具体时段重叠。</p></Card>
    {selection ? <Card className="p-4"><section aria-label="兼项运动员名单"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">共同运动员 · {selectedIds.length} 人</h2><Button variant="ghost" onClick={() => setSelection(null)}>收起名单</Button></div><p className="my-2 text-xs text-slate-500">{events.find((event) => event.id === selection[0])?.name} × {events.find((event) => event.id === selection[1])?.name}</p>{selectedIds.length ? <ul className="grid gap-1 text-sm sm:grid-cols-2">{selectedIds.map((id) => <li key={id}>{studentLabel(id)}</li>)}</ul> : <p className="text-sm text-slate-500">无共同运动员</p>}</section></Card> : null}
    <Card className="overflow-hidden"><div className="overflow-x-auto"><table aria-label="兼项矩阵" className="min-w-full border-collapse text-xs"><thead><tr><th className="sticky left-0 z-10 min-w-36 bg-slate-50 p-3 text-left">项目／共同人数</th>{events.map((event) => <th key={event.id} className="min-w-24 border-l border-slate-200 bg-slate-50 p-2">{event.name}<span className="block font-normal text-slate-500">{event.group}</span></th>)}</tr></thead><tbody>{events.map((first,i) => <tr key={first.id}><th className="sticky left-0 z-10 min-w-36 border-t border-slate-200 bg-white p-2 text-left">{first.name}<span className="block font-normal text-slate-500">{first.group}</span></th>{events.map((second,j) => {
      const count = matrix.counts[i][j];
      const pair = i === j ? undefined : pairsById.get(`${first.id}-${second.id}`);
      const ids = i === j ? [...(matrix.members.get(first.id!) ?? [])] : pair?.studentIds ?? [];
      const title = `${first.name}（${first.group}）与${second.name}（${second.group}）：${i === j ? '参赛' : '共同'} ${count} 人${pair?.conflict ? '，时间重叠' : ''}`;
      return <td key={second.id} className="border border-slate-200 p-0"><button type="button" aria-label={title} title={`${title}\n${ids.map(studentLabel).join('；')}`} className="min-h-10 w-full p-2 text-center" style={{backgroundColor:i === j ? '#f1f5f9' : count ? `rgba(79,70,229,${0.1+0.6*count/max})` : undefined}} onClick={() => setSelection([first.id!,second.id!])}>{count}{pair?.conflict ? ' ⚠' : ''}</button></td>;
    })}</tr>)}</tbody></table></div>{!events.length ? <p className="p-5 text-sm text-slate-500">暂无符合筛选的项目。</p> : null}</Card>
    <Card className="p-4"><h2 className="text-sm font-semibold">具体时段冲突 · {conflicts.length} 对</h2>{conflicts.length ? <ul className="mt-2 space-y-2 text-sm text-rose-700">{conflicts.map((pair) => <li key={`${pair.first.id}-${pair.second.id}`}>{pair.first.name} · {pair.first.group} 与 {pair.second.name} · {pair.second.group}：{pair.studentIds.length} 名共同运动员，时间重叠</li>)}</ul> : <p className="mt-2 text-xs text-slate-500">未发现已填写具体时段的兼项冲突；未排时间不代表没有兼项。</p>}</Card>
  </div>;
}
