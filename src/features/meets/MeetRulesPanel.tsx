import { useState } from 'react';
import { useScopedQuery } from '../../lib/useScopedQuery';
import { db } from '../../db/db';
import type { MeetEntryRules } from '../../db/types';
import { RULE_LABELS,validateRuleValues } from '../../db/meetRules';
import { Button,Card,Field,Modal } from '../../components/ui';
import { SavedInput } from '../../components/SavedInput';

export function MeetRulesPanel({ meetId }: { meetId: number }) {
  const meet = useScopedQuery(() => db.meets.get(meetId),[meetId]);
  const [open,setOpen] = useState(false);
  const [draft,setDraft] = useState<Partial<Record<keyof MeetEntryRules,string>>>({});
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const rules = meet?.entryRules ?? {};
  async function save() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const next: MeetEntryRules = {};
      for (const [key] of RULE_LABELS) if (draft[key]?.trim()) next[key] = Number(draft[key]);
      validateRuleValues(next);
      await db.meets.update(meetId,{entryRules:next}); setOpen(false);
    } catch (e) { setError(e instanceof Error ? e.message : '规则保存失败'); }
    finally { setBusy(false); }
  }
  return <Card className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">本届报名规则</h2><Button variant="secondary" disabled={!meet} onClick={() => { setDraft(Object.fromEntries(RULE_LABELS.map(([key]) => [key,rules[key]?.toString() ?? ''])));setError('');setOpen(true); }}>设置报名规则</Button></div>
    <p className="mt-2 text-xs text-slate-600">{RULE_LABELS.filter(([key]) => rules[key] !== undefined).map(([key,label]) => `${label} ${rules[key]}`).join('；') || '未设置赛事级限额，按各项目限报设置执行。'}</p>
    <p className="mt-1 text-xs text-slate-500">参赛队按班级统计；运动员总人数包含所有项目成员并去重。接力、集体不占普通个人项目额度，另行计数；项目级设置优先。收紧规则只标记已有违规，不删除报名。</p>
    <Modal open={open} title="本届报名规则" onClose={() => { if (!busy) setOpen(false); }} description="留空表示不限，0 表示不允许报名；个人、接力和集体项目次数分别计算。" footer={<><Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>取消</Button><Button disabled={busy} onClick={() => void save()}>保存报名规则</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">{RULE_LABELS.map(([key,label]) => <Field key={key} label={label}><SavedInput aria-label={label} type="number" min={0} step={1} value={draft[key] ?? ''} onChange={(e) => setDraft((current) => ({...current,[key]:e.target.value}))} /></Field>)}</div>
      {error ? <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p> : null}
    </Modal>
  </Card>;
}
