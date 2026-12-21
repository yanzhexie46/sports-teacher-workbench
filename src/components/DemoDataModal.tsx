import { useState } from 'react';
import { Button, Field, Input, Modal } from './ui';
import { generateDemoData } from '../db/seed';

export function DemoDataModal({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const [count, setCount] = useState('4');
  const [sizes, setSizes] = useState(['42','45','38','46']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function changeCount(value: string) {
    setCount(value);
    const n = Number(value);
    if (Number.isInteger(n) && n >= 1 && n <= 12) setSizes((previous) => Array.from({ length: n }, (_, index) => previous[index] ?? '45'));
  }
  async function generate() {
    if (busy) return;
    if (!Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > 12 || sizes.length !== Number(count)) { setError('班级数须为 1–12 的整数'); return; }
    setBusy(true); setError('');
    try { const result = await generateDemoData(sizes.map(Number)); onDone(`已生成示例数据：${result.classCount} 个班，共 ${result.studentCount} 名学生。`); }
    catch (e) { setError(e instanceof Error ? e.message : '生成失败，请重试。'); }
    finally { setBusy(false); }
  }
  return <Modal open title="配置示例数据" description="班级数与各班人数可分别调整；仅空数据库允许生成，示例数据只保存在当前浏览器。" onClose={() => { if (!busy) onClose(); }} footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>取消</Button><Button disabled={busy} onClick={() => void generate()}>{busy ? '正在生成…' : '生成示例数据'}</Button></>}>
    <Field label="班级数量（1–12）"><Input aria-label="示例班级数量" type="number" min={1} max={12} step={1} value={count} disabled={busy} onChange={(e) => changeCount(e.target.value)} /></Field>
    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">{sizes.map((size,index) => <Field key={index} label={`第 ${index + 1} 个班人数（10–80）`}><Input aria-label={`第 ${index + 1} 个班人数`} type="number" min={10} max={80} step={1} value={size} disabled={busy} onChange={(e) => setSizes((previous) => previous.map((value,i) => i === index ? e.target.value : value))} /></Field>)}</div>
    <p className="mt-3 text-xs text-slate-500">各班可以不同，班级按七、八、九年级轮流分布。生成基础名册和固定课表；其余业务数据可自行添加。</p>
    {error ? <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p> : null}
  </Modal>;
}

