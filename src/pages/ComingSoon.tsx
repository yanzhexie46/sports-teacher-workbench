import { Link } from 'react-router-dom';
import { ArrowLeft, Construction } from 'lucide-react';
import { Badge, Card, PageHeader } from '../components/ui';

export default function ComingSoon({
  title,
  phase,
  description,
  points,
}: {
  title: string;
  phase: string;
  description: string;
  points: string[];
}) {
  return (
    <div>
      <PageHeader title={title} description={description} actions={<Badge tone="amber">{phase}</Badge>} />
      <Card className="p-8">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <Construction size={20} />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">这一模块还在排队</h2>
            <p className="mt-1 text-sm text-slate-500">
              阶段 1 先打通档案与数据底座，{phase}会接着做这块。下面是已经确定的范围：
            </p>
            <ul className="mt-4 space-y-2">
              {points.map((p) => (
                <li key={p} className="flex gap-2 text-sm text-slate-700">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            <Link
              to="/"
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline"
            >
              <ArrowLeft size={15} />
              回到工作台
            </Link>
          </div>
        </div>
      </Card>
    </div>
  );
}

