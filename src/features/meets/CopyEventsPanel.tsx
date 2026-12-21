import { useState } from 'react';
import type { Grade, MeetEvent } from '../../db/types';
import { copyEvents, type CopyOptions, type CopyTarget } from '../../db/meetCopy';
import { Button,Field,Modal,Select } from '../../components/ui';
import { gradeLabel } from '../../lib/format';

export function CopyEventsPanel({meetId,events}: {meetId:number;events:MeetEvent[]}) {
  const [open,setOpen] = useState(false);const [source,setSource] = useState('');const [targets,setTargets] = useState<string[]>([]);
  const [options,setOptions] = useState<CopyOptions>({filter:'all',policy:'skip',limits:true,scoring:true,venue:false,times:false});
  const [error,setError] = useState('');const [message,setMessage] = useState('');const [busy,setBusy] = useState(false);
  const groups = new Map<string,CopyTarget>();
  for (const event of events) groups.set(event.group,{group:event.group,grade:event.grade as Grade|undefined});
  for (const grade of [7,8,9] as Grade[]) for (const gender of ['男子','女子','混合']) { const group = `${gradeLabel(grade)}${gender}`;if (!groups.get(group)?.grade) groups.set(group,{group,grade}); }
  async function apply() {
    if (busy) return;
    setError('');setMessage('');
    if (!targets.length) {setError('请勾选目标组别');return;}
    if (!confirm(`将源组别「${source}」的项目复制到 ${targets.length} 个组别。${options.policy === 'overwrite' ? '覆盖保留目标项目ID、报名和成绩名次；若覆盖计分设置将重算积分。' : '已有同名同类型项目跳过。'}不复制运动员报名、成绩或跨组校记录。继续吗？`)) return;
    setBusy(true);
    try { const result = await copyEvents(meetId,source,targets.map((name) => groups.get(name)!),options);setOpen(false);setMessage(`项目复制完成：新增 ${result.added}，跳过 ${result.skipped}，覆盖 ${result.overwritten}`); }
    catch (e) { setError(e instanceof Error ? e.message : '复制失败'); }
    finally { setBusy(false); }
  }
  return <div className="mb-3"><Button variant="secondary" disabled={!events.length} onClick={() => {setSource(events[0]?.group ?? '');setTargets([]);setError('');setOpen(true);}}>复制到组别</Button>{message ? <p role="status" className="mt-2 text-xs text-emerald-700">{message}</p> : null}
    <Modal open={open} title="复制项目到其他组别" onClose={() => {if (!busy)setOpen(false);}} description="复制项目设置，不复制运动员和原始成绩。校记录与达级标准不跨组复制。" footer={<><Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>取消</Button><Button disabled={busy} onClick={() => void apply()}>确认复制项目</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="源组别"><Select aria-label="复制源组别" value={source} onChange={(e) => {setSource(e.target.value);setTargets([]);}}>{[...new Set(events.map((event) => event.group))].map((group) => <option key={group}>{group}</option>)}</Select></Field><Field label="项目筛选"><Select aria-label="复制项目筛选" value={options.filter} onChange={(e) => setOptions((current) => ({...current,filter:e.target.value as CopyOptions['filter']}))}><option value="all">全部</option><option value="track">径赛（含接力）</option><option value="field">田赛</option><option value="relay">仅接力</option><option value="team">仅集体</option></Select></Field></div>
      <fieldset className="my-3 grid grid-cols-2 gap-2 rounded border border-slate-200 p-3"><legend className="text-xs text-slate-500">目标组别（可多选）</legend>{[...groups.keys()].filter((group) => group !== source).map((group) => <label key={group} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={targets.includes(group)} onChange={(e) => setTargets((current) => e.target.checked ? [...current,group] : current.filter((name) => name !== group))}/>{group}</label>)}</fieldset>
      <Field label="已有项目处理"><Select aria-label="复制冲突策略" value={options.policy} onChange={(e) => setOptions((current) => ({...current,policy:e.target.value as CopyOptions['policy']}))}><option value="skip">跳过已有（默认）</option><option value="overwrite">覆盖已有设置</option></Select></Field>
      <div className="mt-3 grid grid-cols-2 gap-2">{([['limits','复制限报设置'],['scoring','复制计分制度'],['venue','复制场地'],['times','复制日期和时间']] as const).map(([key,label]) => <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={options[key]} onChange={(e) => setOptions((current) => ({...current,[key]:e.target.checked}))}/>{label}</label>)}</div>
      {error ? <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p> : null}
    </Modal>
  </div>;
}
