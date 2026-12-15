import { useState } from 'react';
import { ExternalLink, Info, RefreshCw, ClipboardCopy } from 'lucide-react';
import { Badge, Button, Card, PageHeader } from '../components/ui';

const EMBED_URL = 'https://www.121ty.net/home.php';
const HOME_URL = 'https://www.121ty.net/';

export default function Meet121Page() {
  const [reloadKey, setReloadKey] = useState(0);
  const [tip, setTip] = useState('');

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(EMBED_URL);
      setTip('链接已复制，可发给同组老师');
    } catch {
      setTip(EMBED_URL);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="运动会编排（121 系统）"
        description="报名、智能编排、秩序册、检录表、成绩与计分在 121 系统里做；班级、学生、体测和赛后档案在工作台里"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setReloadKey((n) => n + 1)}>
              <RefreshCw size={15} />
              刷新
            </Button>
            <Button variant="secondary" onClick={() => void copyLink()}>
              <ClipboardCopy size={15} />
              复制链接
            </Button>
            <Button onClick={() => window.open(EMBED_URL, '_blank', 'noopener')}>
              <ExternalLink size={15} />
              新窗口打开
            </Button>
          </div>
        }
      />

      <Card className="px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-600">
          <Badge tone="indigo">外部系统</Badge>
          <span className="inline-flex items-center gap-1.5">
            <Info size={13} className="text-slate-400" />
            第一次用：点「新窗口打开」用微信扫码登录，登录后回到本页刷新。若在本页内扫码后仍停在登录页，说明浏览器限制了第三方 Cookie，请改用「新窗口打开」。
          </span>
          {tip ? <span className="text-indigo-600">{tip}</span> : null}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-2.5">
          <div className="text-sm font-semibold text-slate-800">121 田径运动会编排管理系统</div>
          <div className="text-[11px] text-slate-400">{EMBED_URL}</div>
        </div>
        <iframe
          key={reloadKey}
          title="121 田径运动会编排管理系统"
          src={EMBED_URL}
          className="block h-[calc(100vh-320px)] min-h-[560px] w-full border-0 bg-white"
          referrerPolicy="no-referrer-when-downgrade"
          sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals"
        />
      </Card>

      <Card className="px-5 py-4">
        <h2 className="text-sm font-semibold text-slate-800">两边怎么分工</h2>
        <div className="mt-3 grid gap-4 text-xs leading-relaxed text-slate-600 md:grid-cols-2">
          <div>
            <div className="mb-1 font-medium text-slate-700">121 系统负责（赛前 → 赛中 → 赛后）</div>
            <ul className="list-disc space-y-1 pl-4">
              <li>多通道报名：网络端、小程序、Excel 批量导入、后台补录，自动校验限项兼项</li>
              <li>智能编排：一键分组、按田径规则分道、预赛/复赛/决赛多赛次</li>
              <li>秩序册与检录表：标准秩序册、径赛/田赛/接力检录单，Word 导出</li>
              <li>成绩与计分：预决赛成绩、自动排名与团体总分、破纪录识别加分</li>
              <li>奖状、电子证书、公开成绩查询、大屏投屏</li>
            </ul>
          </div>
          <div>
            <div className="mb-1 font-medium text-slate-700">工作台负责（平时的底账与档案）</div>
            <ul className="list-disc space-y-1 pl-4">
              <li>学年/学期、班级、学生名册——报名名单的源头</li>
              <li>教学进度、课堂表现、体测与素质画像、运动队训练</li>
              <li>校运会项目设置、双倍积分规则、校记录榜、按班级秩序册打印</li>
              <li>学生档案里的运动会成绩，赛后留档可查</li>
            </ul>
          </div>
        </div>
        <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          衔接方式：工作台「校运会 → 报名」可导出秩序册 CSV，整理成 121 的报名 Excel 再导入；121 里排好的成绩如需进工作台，可在「成绩与积分」逐条录入（后续可做接口自动回写）。
          121 的官网入口：{HOME_URL}
        </div>
      </Card>
    </div>
  );
}

