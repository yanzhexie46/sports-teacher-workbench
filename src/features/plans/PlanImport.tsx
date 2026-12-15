import { useMemo, useRef, useState } from 'react';
import { FileUp, Sparkles } from 'lucide-react';
import { Button, Field, Input, Modal, Notice, Textarea } from '../../components/ui';
import { createPlan } from '../../db/plans';
import { parsePlanText } from '../../db/planParse';
import { docxToText } from '../../lib/unzip';

type Props = {
  open: boolean;
  onClose: () => void;
  onImported: (id: number) => void;
};

type Mode = 'file' | 'paste';

export default function PlanImport({ open, onClose, onImported }: Props) {
  const [mode, setMode] = useState<Mode>('file');
  const [raw, setRaw] = useState('');
  const [fileName, setFileName] = useState('');
  const [image, setImage] = useState('');
  const [title, setTitle] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => (raw.trim().length >= 20 ? parsePlanText(raw) : null), [raw]);

  function reset() {
    setRaw('');
    setFileName('');
    setImage('');
    setTitle('');
    setMsg('');
    setErr('');
    if (fileRef.current) fileRef.current.value = '';
  }

  async function handleFile(file: File) {
    setErr('');
    setMsg('');
    setFileName(file.name);
    setBusy(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (ext === 'docx') {
        const text = await docxToText(new Uint8Array(await file.arrayBuffer()));
        setRaw(text);
        if (text.length < 30) setErr('这个 docx 里几乎没读到文字，可能是扫描件或全是图片');
      } else if (ext === 'pdf') {
        // pdfjs 体积大，用到时再加载
        const { pdfToText } = await import('../../lib/pdfText');
        const text = await pdfToText(new Uint8Array(await file.arrayBuffer()));
        setRaw(text);
        if (text.length < 30) setErr('这个 PDF 里没读出文字（可能是扫描件），可以先转成文字再粘进来');
      } else if (ext === 'md' || ext === 'txt') {
        setRaw(await file.text());
      } else if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
        setImage(await fileToDataUrl(file));
        setMsg('图片已读入，会作为「组织队形简图」保存；图片里的文字需要你手动补一段正文或用粘贴导入');
      } else {
        setErr('支持 .docx / .pdf / .md / .txt / 图片；旧版 .doc 请先在 Word 里另存为 .docx');
      }
    } catch (e) {
      setErr(`读取失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!parsed && !image) {
      setErr('先上传文件或粘贴一段教案正文');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const p = parsed?.plan ?? {};
      const id = await createPlan({
        ...p,
        title: (title.trim() || p.title || fileName || '未命名教案').slice(0, 60),
        sport: p.sport ?? '其他',
        stage: p.stage ?? '初中',
        duration: 1,
        source: '本地',
        tags: Array.from(new Set([...(p.tags ?? []), '导入', '上传'])),
        formationImage: image || p.formationImage,
        contentBlocks: raw.slice(0, 8000),
      } as Parameters<typeof createPlan>[0]);
      setMsg('已导入教案库');
      onImported(id);
      reset();
      onClose();
    } catch (e) {
      setErr(`保存失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="导入教案" width="max-w-3xl">
      <div className="space-y-3">
        <div className="flex gap-2">
          {(
            [
              ['file', '上传文件'],
              ['paste', '粘贴文本'],
            ] as Array<[Mode, string]>
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={
                mode === m
                  ? 'rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white'
                  : 'rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50'
              }
            >
              {label}
            </button>
          ))}
        </div>

        {mode === 'file' ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-4">
            <input
              ref={fileRef}
              type="file"
              accept=".docx,.pdf,.md,.txt,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
            <div className="flex items-center gap-3">
              <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
                <FileUp size={16} />
                选择文件
              </Button>
              <span className="text-xs text-slate-500">
                {fileName || '支持 .docx / .pdf / .md / .txt / 图片（旧版 .doc 先另存为 .docx）'}
              </span>
            </div>
          </div>
        ) : (
          <Field label="把教案正文粘进来（Word、网页、PDF 里复制的都可以）">
            <Textarea
              rows={8}
              className="text-sm leading-6"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder={'课题：篮球——行进间运球\n教学目标：\n1. 运动能力：…\n2. 健康行为：…\n3. 体育品德：…\n教学重点：…\n教学过程：\n准备部分 8′ …'}
            />
          </Field>
        )}

        {image ? (
          <div className="rounded-lg border border-slate-200 p-2">
            <img src={image} alt="队形简图" className="max-h-40 rounded" />
            <div className="mt-1 text-xs text-slate-500">队形简图（保存时写入「组织队形简图」）</div>
          </div>
        ) : null}

        {parsed ? (
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <Sparkles size={15} className="text-indigo-600" />
              自动识别结果
            </div>
            <div className="mt-2 text-xs text-slate-500">
              识别到：{parsed.matched.join('、') || '（无）'}
              {parsed.missing.length ? `；没识别到：${parsed.missing.join('、')}` : ''}
            </div>
            <div className="mt-3 space-y-2 text-sm">
              <Field label="课题（可改）">
                <Input value={title || parsed.plan.title || ''} onChange={(e) => setTitle(e.target.value)} />
              </Field>
              <div className="grid gap-2 md:grid-cols-3">
                <Field label="运动能力">
                  <Input value={parsed.plan.objectiveAbility ?? ''} readOnly className="bg-slate-50" />
                </Field>
                <Field label="健康行为">
                  <Input value={parsed.plan.objectiveHealth ?? ''} readOnly className="bg-slate-50" />
                </Field>
                <Field label="体育品德">
                  <Input value={parsed.plan.objectiveCharacter ?? ''} readOnly className="bg-slate-50" />
                </Field>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                <Field label="教学重点">
                  <Input value={parsed.plan.keyPoint ?? ''} readOnly className="bg-slate-50" />
                </Field>
                <Field label="教学难点">
                  <Input value={parsed.plan.difficultPoint ?? ''} readOnly className="bg-slate-50" />
                </Field>
              </div>
              <div className="text-xs text-slate-500">
                分段：{(parsed.plan.contentTable ?? []).map((s) => `${s.phase}${s.minutes ? ` ${s.minutes}′` : ''}`).join(' / ') || '未识别'}
              </div>
            </div>
          </div>
        ) : null}

        {msg ? <Notice tone="success">{msg}</Notice> : null}
        {err ? <Notice tone="error">{err}</Notice> : null}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button onClick={() => void save()} disabled={busy || (!parsed && !image)}>
            保存到教案库
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('图片读取失败'));
    r.readAsDataURL(file);
  });
}

