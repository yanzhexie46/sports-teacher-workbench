import { useState } from 'react';
import { Button, Input, Modal } from './ui';
import { readSchoolTimes, saveSchoolTimes, SCHOOL_PRESETS, type SchoolPeriod } from '../lib/schoolTimes';

export function SchoolTimesSettings() {
  const [open,setOpen] = useState(false);
  const [draft,setDraft] = useState<SchoolPeriod[]>([]);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  function begin() { setDraft(readSchoolTimes()); setError(''); setNotice(''); setOpen(true); }
  function save() { try { saveSchoolTimes(draft); setOpen(false); setNotice('作息时间已保存'); } catch (e) { setError(e instanceof Error ? e.message : '保存失败'); } }
  return <>
    <Button variant="secondary" onClick={begin}>作息设置</Button>
    {notice ? <span role="status" className="text-xs text-emerald-700">{notice}</span> : null}
    <Modal open={open} title="学校作息时间" description="同一浏览器中所有班级共用此作息。套用参考后可按本校作息微调；不会改动已有排课。" onClose={() => setOpen(false)} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>取消</Button><Button onClick={save}>保存作息</Button></>}>
      <div className="mb-4 flex flex-wrap gap-2">{Object.entries(SCHOOL_PRESETS).map(([name,rows]) => <Button key={name} variant="secondary" onClick={() => { setDraft(rows.map((row) => ({...row}))); setError(''); }}>{`套用${name}`}</Button>)}</div>
      <p className="mb-3 text-xs text-slate-500">已配置 {draft.length} 节。删除只移除对应时间，不重排节次编号；未配置的节次只显示编号。</p>
      <div className="space-y-3">{draft.map((row,index) => <div key={row.period} className="rounded-lg border border-slate-200 p-3">
        <div className="mb-2 flex items-center justify-between"><span className="text-sm font-medium">第 {row.period} 节</span><Button variant="ghost" aria-label={`删除第 ${row.period} 节时间`} onClick={() => setDraft((rows) => rows.filter((item) => item.period !== row.period))}>删除时间</Button></div>
        <div className="grid grid-cols-2 gap-2">{(['start','end'] as const).map((field) => <label key={field} className="text-xs text-slate-500">{field === 'start' ? '开始' : '结束'}<Input aria-label={`第 ${row.period} 节${field === 'start' ? '开始' : '结束'}`} type="time" value={row[field]} onChange={(e) => setDraft((rows) => rows.map((item,i) => i === index ? {...item,[field]:e.target.value} : item))} /></label>)}</div>
      </div>)}</div>
      <div className="mt-3 flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setDraft((rows) => [...rows,{period:Math.max(0,...rows.map((row) => row.period))+1,start:'',end:''}])}>新增节次时间</Button><Button variant="ghost" onClick={() => { if (confirm('清空所有作息时间？已有课表和课堂记录会保留；点击保存作息后生效。')) setDraft([]); }}>清空作息时间</Button></div>
      {error ? <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p> : null}
    </Modal>
  </>;
}

