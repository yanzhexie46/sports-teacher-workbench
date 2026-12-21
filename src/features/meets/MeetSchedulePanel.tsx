import { useState } from 'react';
import { db } from '../../db/db';
import type { MeetEvent,MeetUnit } from '../../db/types';
import { loadEntryContext } from '../../db/meetEntryContext';
import { updateEvent } from '../../db/meets';
import { assignUnit,saveMeetUnits } from '../../db/meetUnitsRepo';
import { estimateDuration,eventSchedule,minutesBetween } from '../../db/meetSchedule';
import { scheduleIssues } from '../../db/meetSessionAnalysis';
import { useScopedQuery } from '../../lib/useScopedQuery';
import { Button,Card,Field,Modal,Select } from '../../components/ui';
import { SavedInput } from '../../components/SavedInput';

export function MeetSchedulePanel({meetId}: {meetId:number}) {
  const context=useScopedQuery(() => loadEntryContext(meetId),[meetId]);
  const results=useScopedQuery(async () => {
    const events=await db.meetEvents.where('meetId').equals(meetId).primaryKeys();
    return db.results.where('eventId').anyOf(events).toArray();
  },[meetId]);
  const [unit,setUnit]=useState<MeetUnit|null>(null);
  const [editing,setEditing]=useState<MeetEvent|null>(null);
  const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
  const meet=context?.meet;
  if (!meet || !context) return <p>正在载入赛程…</p>;
  const units=meet.units ?? [];
  const issues=scheduleIssues(meet,context.events,context.entries);
  async function perform(action:()=>Promise<unknown>,success:string) {
    setBusy(true);setMessage('');
    try {await action();setMessage(success);return true;} catch(e) {setMessage(e instanceof Error ? e.message : '保存失败');return false;} finally {setBusy(false);}
  }
  const buckets=[...units.map(row=>({id:row.id,name:`${row.name} · ${row.date} ${row.startTime}–${row.endTime}`,unit:row})),{id:'',name:'未分配单元',unit:undefined}];
  return <div className="space-y-4">
    <Card className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">比赛单元与预计用时</h2><Button onClick={()=>{setMessage('');setUnit({id:crypto.randomUUID(),name:'',date:meet.startDate,startTime:'08:00',endTime:'12:00'});}}>新增比赛单元</Button></div><p className="mt-2 text-xs text-slate-500">单元提供日期、可用时段和默认场地；项目可留空具体时间。同单元先提示避让，具体时段重叠才算确定冲突。时长按串行相加，多个场地并行需人工核对。预决赛暂共用一个单元。</p></Card>
    {message ? <p role="status" className="rounded-xl bg-slate-100 p-3 text-sm">{message}</p> : null}
    {buckets.map(bucket=>{
      const events=context.events.filter(event=>bucket.id ? event.unitId===bucket.id : !units.some(row=>row.id===event.unitId));
      const total=events.reduce((sum,event)=>sum+estimateDuration(event,context.entries,results).minutes,0);
      const capacity=bucket.unit ? minutesBetween(bucket.unit.startTime,bucket.unit.endTime) : undefined;
      return <Card key={bucket.id} className="overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-4"><div><h3 className="font-semibold">{bucket.name}</h3><p className={`mt-1 text-xs ${capacity!==undefined && total>capacity ? 'text-rose-700' : 'text-slate-500'}`}>串行预计 {Number(total.toFixed(1))} 分钟{capacity!==undefined ? ` / 单元可用 ${capacity} 分钟${total>capacity ? ' · 超出可用时长，请核对并行场地或调整安排' : ''}` : ''}{bucket.unit?.venue ? ` · 默认场地：${bucket.unit.venue}` : ''}</p></div>{bucket.unit ? <div className="flex gap-2"><Button variant="secondary" disabled={busy} onClick={()=>{setMessage('');setUnit({...bucket.unit!});}}>编辑单元</Button><Button variant="ghost" disabled={busy} onClick={()=>{if(confirm('删除此单元？有项目引用时须先改派。'))void perform(()=>saveMeetUnits(meetId,units.filter(row=>row.id!==bucket.id)),'单元已删除');}}>删除单元</Button></div> : null}</div>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm" aria-label={`${bucket.unit?.name ?? '未分配'}项目安排`}><thead><tr className="text-xs text-slate-500"><th className="p-3">项目 / 组别</th><th className="p-3">所属单元</th><th className="p-3">具体安排</th><th className="p-3">预计用时</th><th className="p-3">操作</th></tr></thead><tbody>{events.map(event=>{
          const slot=eventSchedule(event,meet),estimate=estimateDuration(event,context.entries,results);
          return <tr key={event.id} className="border-t border-slate-100"><td className="min-w-36 p-3">{event.name}<span className="block text-xs text-slate-500">{event.group}</span></td><td className="min-w-40 p-3"><Select aria-label={`${event.name} ${event.group} 所属单元`} value={units.some(row=>row.id===event.unitId) ? event.unitId : ''} disabled={busy} onChange={e=>void perform(()=>assignUnit(event.id!,e.target.value),'项目单元已更新')}><option value="">未分配</option>{units.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</Select></td><td className="min-w-40 p-3">{slot.date ?? '日期待定'}<span className="block text-xs">{slot.start && slot.end ? `${slot.start}–${slot.end}` : '具体时间待定'} · {slot.venue || '场地待定'}</span>{slot.problem ? <span className="block text-xs text-rose-700">{slot.problem}</span> : null}</td><td className="min-w-52 p-3">{Number(estimate.minutes.toFixed(1))} 分钟<span className="block text-xs text-slate-500">{estimate.detail}</span></td><td className="p-3"><Button variant="secondary" aria-label={`安排 ${event.name} ${event.group}`} onClick={()=>{setMessage('');setEditing({...event});}}>安排</Button></td></tr>;
        })}</tbody></table>{!events.length ? <p className="p-4 text-xs text-slate-500">暂无项目</p> : null}</div></Card>;
    })}
    <Card className="p-4"><h2 className="font-semibold">赛程检查 · 确定冲突 {issues.filter(row=>row.kind==='conflict').length} / 待核对 {issues.filter(row=>row.kind==='potential').length}</h2>{issues.length ? <ul className="mt-3 space-y-2 text-sm">{issues.map(issue=><li key={issue.key} className={issue.kind==='conflict' ? 'text-rose-700' : 'text-amber-800'}>{issue.message}</li>)}</ul> : <p className="mt-2 text-xs text-slate-500">当前未发现可判定的兼项或田赛场地冲突；未填时间和场地的项目仍需核对。</p>}</Card>
    <Modal open={!!unit} title="比赛单元" onClose={()=>{if(!busy)setUnit(null);}} footer={<Button disabled={busy} onClick={()=>{if(unit)void perform(()=>saveMeetUnits(meetId,[...units.filter(row=>row.id!==unit.id),unit]),'比赛单元已保存').then(ok=>{if(ok)setUnit(null);});}}>保存比赛单元</Button>}>
      {message ? <p role="alert" className="mb-3 text-sm text-rose-700">{message}</p> : null}
      {unit ? <div className="grid gap-3 sm:grid-cols-2">{(['name','date','startTime','endTime','venue'] as const).map((key,index)=><Field key={key} label={['单元名称','单元日期','单元开始','单元结束','默认场地'][index]}><SavedInput aria-label={['单元名称','单元日期','单元开始','单元结束','默认场地'][index]} type={key==='date' ? 'date' : key.endsWith('Time') ? 'time' : 'text'} value={unit[key] ?? ''} onChange={e=>setUnit({...unit,[key]:e.target.value})}/></Field>)}</div> : null}
    </Modal>
    <Modal open={!!editing} title="项目具体安排" onClose={()=>{if(!busy)setEditing(null);}} description="具体起止时间可同时留空；已分配单元时，时间必须在该单元窗口内。更换单元前可先清空具体时间。" footer={<><Button variant="secondary" disabled={busy} onClick={()=>{if(editing)setEditing({...editing,startTime:undefined,endTime:undefined});}}>清空具体时间</Button><Button disabled={busy} onClick={()=>{if(editing)void perform(()=>updateEvent(editing.id!,{eventDate:editing.eventDate,startTime:editing.startTime,endTime:editing.endTime,venue:editing.venue,minutesPerHeat:editing.minutesPerHeat,minutesPerAthlete:editing.minutesPerAthlete}),'项目安排已保存').then(ok=>{if(ok)setEditing(null);});}}>保存项目安排</Button></>}>
      {message ? <p role="alert" className="mb-3 text-sm text-rose-700">{message}</p> : null}
      {editing ? <div className="grid gap-3 sm:grid-cols-2">{editing.unitId ? <p className="text-sm sm:col-span-2">日期由单元提供：{units.find(row=>row.id===editing.unitId)?.date ?? '原单元不存在，请先重新分配'}</p> : <Field label="项目日期"><SavedInput aria-label="项目日期" type="date" value={editing.eventDate ?? ''} onChange={e=>setEditing({...editing,eventDate:e.target.value || undefined})}/></Field>}{(['startTime','endTime','venue','minutesPerHeat','minutesPerAthlete'] as const).map((key,index)=><Field key={key} label={['项目开始','项目结束','项目场地（留空继承）','每组/队分钟（留空默认）','田赛每人分钟（含全部试次）'][index]}><SavedInput aria-label={['项目开始','项目结束','项目场地','每组分钟','田赛每人分钟'][index]} type={index<2 ? 'time' : index===2 ? 'text' : 'number'} min={index>2 ? 0.1 : undefined} step={index>2 ? 'any' : undefined} value={editing[key] ?? ''} onChange={e=>setEditing({...editing,[key]:e.target.value==='' ? undefined : index>2 ? Number(e.target.value) : e.target.value})}/></Field>)}</div> : null}
    </Modal>
  </div>;
}
