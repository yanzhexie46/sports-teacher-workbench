import { useState } from 'react';
import type { MeetEvent } from '../../db/types';
import { applyScoring } from '../../db/meetScoringRepo';
import { NINE_POINTS, SEVEN_POINTS, validateScoring, scoringSummary } from '../../db/meetScoring';
import { Button, Card, Field, Select } from '../../components/ui';
import { SavedInput } from '../../components/SavedInput';

export function ScoringPanel({meetId,events}: {meetId:number;events:MeetEvent[]}) {
  const [group,setGroup] = useState(''); const [category,setCategory] = useState('');
  const [selected,setSelected] = useState<number[]>([]);
  const [preset,setPreset] = useState('9'); const [points,setPoints] = useState(NINE_POINTS.map(String));
  const [places,setPlaces] = useState(String(points.length)); const [multiplier,setMultiplier] = useState('1');
  const [message,setMessage] = useState(''); const [error,setError] = useState(''); const [busy,setBusy] = useState(false);
  const visible = events.filter((event) => (!group || event.group === group) && (!category || event.category === category));
  const validIds = selected.filter((id) => events.some((event) => event.id === id));
  function setTable(table: string[]) { setPoints(table);setPlaces(String(table.length)); }
  async function apply() {
    if (busy) return;
    setError('');setMessage('');
    try {
      if (points.some((value) => !value.trim())) throw new Error('每个名次的得分均需填写');
      const settings = {pointsTable:points.map(Number),placesAwarded:Number(places),teamMultiplier:Number(multiplier) as 1|2|3};
      if (!places.trim()) throw new Error('请填写计分名额');
      validateScoring(settings);
      if (!confirm(`将应用到 ${validIds.length} 个项目并重算已有成绩：${scoringSummary(settings)}。继续吗？`)) return;
      setBusy(true);const count = await applyScoring(meetId,validIds,settings);setMessage(`已应用并重算 ${count} 个项目`);
    } catch (e) { setError(e instanceof Error ? e.message : '计分设置失败'); }
    finally { setBusy(false); }
  }
  return <Card className="mb-4 p-4"><details><summary className="cursor-pointer text-sm font-semibold">计分制度 · 预设、自定义与批量应用</summary>
    <p className="my-3 text-xs text-slate-500">勾选一个或多个项目。计分名额默认随表长变化，独立于预赛晋级名额；破纪录/达级最多一次 ×2，再与项目倍数相乘。</p>
    <div className="grid gap-3 sm:grid-cols-3"><Field label="筛选组别"><Select aria-label="计分筛选组别" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">全部组别</option>{[...new Set(events.map((event) => event.group))].map((name) => <option key={name}>{name}</option>)}</Select></Field><Field label="筛选类别"><Select aria-label="计分筛选类别" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">全部类别</option>{['径赛','田赛','趣味'].map((name) => <option key={name}>{name}</option>)}</Select></Field><Field label="计分预设"><Select aria-label="计分预设" value={preset} onChange={(e) => {setPreset(e.target.value);if (e.target.value !== 'custom') setTable((e.target.value === '9' ? NINE_POINTS : SEVEN_POINTS).map(String));}}><option value="9">9 分制（前八名）</option><option value="7">7 分制（前六名）</option><option value="custom">自定义名次得分</option></Select></Field></div>
    <div className="my-3 flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setSelected((current) => [...new Set([...current,...visible.map((event) => event.id!)])])}>勾选筛选结果</Button><Button variant="ghost" onClick={() => setSelected([])}>清除选择</Button><span className="self-center text-xs">已选 {validIds.length} 个项目</span></div>
    <div className="max-h-48 space-y-1 overflow-auto rounded border border-slate-200 p-2">{visible.map((event) => <label key={event.id} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={validIds.includes(event.id!)} onChange={(e) => setSelected((current) => e.target.checked ? [...current,event.id!] : current.filter((id) => id !== event.id))}/>{event.name} · {event.group}</label>)}</div>
    <div className="my-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{points.map((value,index) => <Field key={index} label={`第 ${index + 1} 名得分`}><SavedInput aria-label={`第 ${index + 1} 名得分`} type="number" min={0} step="any" value={value} onChange={(e) => {setPreset('custom');setPoints((current) => current.map((item,i) => i === index ? e.target.value : item));}}/></Field>)}</div>
    <div className="mb-3 flex flex-wrap gap-2"><Button variant="secondary" onClick={() => {setPreset('custom');setTable([...points,'0']);}}>增加计分名次</Button><Button variant="secondary" disabled={points.length <= 1} onClick={() => {setPreset('custom');setTable(points.slice(0,-1));}}>减少计分名次</Button></div>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="计分名额"><SavedInput aria-label="计分名额" type="number" min={0} max={points.length} step={1} value={places} onChange={(e) => setPlaces(e.target.value)}/></Field><Field label="项目倍数"><Select aria-label="项目倍数" value={multiplier} onChange={(e) => setMultiplier(e.target.value)}>{[1,2,3].map((value) => <option key={value} value={value}>{`×${value}`}</option>)}</Select></Field></div>
    <Button className="mt-3" disabled={busy || !validIds.length} onClick={() => void apply()}>应用到所选项目</Button>
    {error ? <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p> : null}{message ? <p role="status" className="mt-2 text-sm text-emerald-700">{message}</p> : null}
  </details></Card>;
}
