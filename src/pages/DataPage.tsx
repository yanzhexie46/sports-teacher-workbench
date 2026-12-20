import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Database,
  Download,
  HardDriveDownload,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { db } from '../db/db';
import { clearAll, exportAll, importAll, validateBackup } from '../db/repos';
import type { BackupFile } from '../db/repos';
import { generateDemoData } from '../db/seed';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  Notice,
  PageHeader,
} from '../components/ui';

const TABLE_LABELS: Record<string, string> = {
  years: '学年',
  semesters: '学期',
  classes: '班级',
  students: '学生',
  enrollments: '就读记录',
  units: '单元',
  lessons: '课次',
  plans: '教案',
  attendance: '考勤',
  observations: '课堂观察',
  fitnessStandards: '体测标准',
  fitnessTests: '体测成绩',
  meets: '运动会',
  meetEvents: '比赛项目',
  entries: '报名',
  results: '比赛成绩',
  teams: '运动队',
  athletes: '队员',
  trainingPlans: '训练计划',
  trainingLogs: '训练日志',
  records: '校记录',
};

export default function DataPage() {
  const counts = useLiveQuery(async () => {
    const out: Record<string, number> = {};
    for (const t of db.tables) {
      out[t.name] = await t.count();
    }
    return out;
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );
  const [seedOpen, setSeedOpen] = useState(false);
  const [seedClassCount, setSeedClassCount] = useState('4');
  const [seedSize, setSeedSize] = useState('45');
  const [clearOpen, setClearOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    data: BackupFile;
    years: number;
    students: number;
    totalRows: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const total = Object.values(counts ?? {}).reduce((a, b) => a + b, 0);

  async function handleExport() {
    const data = await exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    a.href = url;
    a.download = `体育教师工作台备份-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ tone: 'success', text: '备份文件已导出，建议存到网盘或 U 盘。' });
  }

  async function handleImportFile(file: File) {
    try {
      const text = await file.text();
      const data = validateBackup(JSON.parse(text));
      const rows = Object.values(data.tables);
      setPendingImport({
        data,
        years: (data.tables.years as unknown[] | undefined)?.length ?? 0,
        students: (data.tables.students as unknown[] | undefined)?.length ?? 0,
        totalRows: rows.reduce((n, r) => n + (Array.isArray(r) ? r.length : 0), 0),
      });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof SyntaxError ? '备份文件不是有效的 JSON，请检查文件后重试。' : e instanceof Error ? e.message : '导入失败' });
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function confirmImport() {
    if (!pendingImport) return;
    setBusy(true);
    try {
      await importAll(pendingImport.data);
      setPendingImport(null);
      setMessage({ tone: 'success', text: '数据已恢复，页面上的统计会自动刷新。' });
    } catch (e) {
      setPendingImport(null);
      setMessage({ tone: 'error', text: `导入失败：${e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message) ? e.message : '备份中有无效数据，请检查文件格式。原有数据已保留。'}` });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleSeed() {
    setBusy(true);
    try {
      const res = await generateDemoData({
        classCount: Math.max(1, Number(seedClassCount) || 4),
        size: Math.max(1, Number(seedSize) || 45),
      });
      setSeedOpen(false);
      setMessage({
        tone: 'success',
        text: `已生成示例数据：${res.classCount} 个班，${res.studentCount} 名学生。`,
      });
    } catch (e) {
      setSeedOpen(false);
      setMessage({ tone: 'error', text: `生成示例数据失败：${e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message) ? e.message : '请检查数据后重试。'}` });
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    await clearAll();
    setClearOpen(false);
    setMessage({ tone: 'info', text: '所有数据已清空。' });
  }

  return (
    <div>
      <PageHeader
        title="数据备份"
        description="数据只保存在本机浏览器，请定期导出备份。"
        actions={<Badge tone="indigo">共 {total} 条记录</Badge>}
      />

      <div role="note" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
        <strong>使用须知：请定期备份，避免数据丢失。</strong>
        <p className="mt-1">工作台数据保存在当前浏览器配置文件中。更换设备、浏览器、浏览器配置文件或访问地址后，原数据可能不会显示；清理浏览器的站点数据可能会删除数据。请定期导出 JSON 并存放在安全位置。备份文件未加密，包含学生信息时请勿公开分享。</p>
      </div>

      {message ? (
        <div className="mb-4">
          <Notice tone={message.tone}>{message.text}</Notice>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Download size={16} className="text-indigo-600" />
            导出备份
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            导出全部数据为一个 JSON 文件，包含学年、班级、学生、教案等所有内容。
          </p>
          <Button className="mt-4" onClick={handleExport}>
            <HardDriveDownload size={16} />
            导出 JSON
          </Button>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Upload size={16} className="text-indigo-600" />
            导入备份
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            选择之前导出的 JSON，<span className="font-medium text-rose-600">会覆盖当前全部数据</span>，
            导入前建议先导出一份现有数据。
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
            }}
          />
          <Button variant="secondary" className="mt-4" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload size={16} />
            选择文件
          </Button>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Sparkles size={16} className="text-amber-500" />
            生成示例数据
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            一键生成一个学年、若干班级和随机学生名册，方便演示和试功能。
            只能在没有学年数据时使用。
          </p>
          <Button variant="secondary" className="mt-4" onClick={() => setSeedOpen(true)}>
            <RefreshCw size={16} />
            生成示例数据
          </Button>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Trash2 size={16} className="text-rose-500" />
            清空数据
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            删除本机全部数据，回到初始状态。操作不可撤销，请务必先导出备份。
          </p>
          <Button variant="danger" className="mt-4" onClick={() => setClearOpen(true)}>
            <Trash2 size={16} />
            清空全部数据
          </Button>
        </Card>
      </div>

      <Card className="mt-5">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-800">
          <Database size={16} className="text-slate-400" />
          数据概况
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-3 lg:grid-cols-4">
          {Object.entries(TABLE_LABELS).map(([key, label]) => (
            <div key={key} className="flex items-baseline justify-between border-b border-slate-100 pb-2">
              <span className="text-sm text-slate-500">{label}</span>
              <span className="font-mono text-sm text-slate-800">{counts?.[key] ?? 0}</span>
            </div>
          ))}
        </div>
      </Card>

      <Modal
        open={seedOpen}
        title="生成示例数据"
        description="会先检查数据库是否为空，避免覆盖真实数据"
        onClose={() => setSeedOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSeedOpen(false)}>
              取消
            </Button>
            <Button disabled={busy} onClick={handleSeed}>
              生成
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="班级数量">
            <Input
              type="number"
              value={seedClassCount}
              onChange={(e) => setSeedClassCount(e.target.value)}
            />
          </Field>
          <Field label="每班人数">
            <Input type="number" value={seedSize} onChange={(e) => setSeedSize(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3">
          <Notice tone="info">
            默认 4 个班 × 45 人，正好是一个体育老师一周的带班量；学生姓名每次生成结果一致。
          </Notice>
        </div>
      </Modal>

      <ConfirmDialog
        open={clearOpen}
        title="清空全部数据"
        danger
        confirmText="确认清空"
        message="这会删除本机所有学年、班级、学生和教案数据，且无法恢复。确定继续吗？"
        onCancel={() => setClearOpen(false)}
        onConfirm={handleClear}
      />

      <ConfirmDialog
        open={pendingImport !== null}
        title="覆盖当前数据？"
        danger
        confirmText="覆盖并导入"
        message={`备份里有 ${pendingImport?.years ?? 0} 个学年、${pendingImport?.students ?? 0} 名学生，共 ${pendingImport?.totalRows ?? 0} 条记录。导入会先清空本机现有数据，建议先导出一份当前备份。`}
        onCancel={() => {
          setPendingImport(null);
          if (fileRef.current) fileRef.current.value = '';
        }}
        onConfirm={confirmImport}
      />
    </div>
  );
}

