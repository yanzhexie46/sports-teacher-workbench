interface RadarPoint {
  label: string;
  value: number | null;
}

interface RadarChartProps {
  points: RadarPoint[];
  size?: number;
  /** 第二组对比数据（例如班级平均），可选 */
  compare?: Array<number | null>;
  compareLabel?: string;
}

/** 极简 SVG 雷达图：0–100 分，缺数据的维度按 0 画但下方会单独标「未采集」 */
export default function RadarChart({ points, size = 320, compare, compareLabel }: RadarChartProps) {
  const n = points.length;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.32;
  const angle = (i: number) => (-Math.PI / 2) + (i * 2 * Math.PI) / n;
  const pos = (i: number, ratio: number) => {
    const a = angle(i);
    return [cx + Math.cos(a) * r * ratio, cy + Math.sin(a) * r * ratio];
  };
  const poly = (vals: Array<number | null>) =>
    vals
      .map((v, i) => {
        const [x, y] = pos(i, Math.max(0, Math.min(100, v ?? 0)) / 100);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const rings = [0.25, 0.5, 0.75, 1];

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="select-none">
      {rings.map((ratio) => (
        <polygon
          key={ratio}
          points={points.map((_, i) => pos(i, ratio).map((v) => v.toFixed(1)).join(',')).join(' ')}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={1}
        />
      ))}
      {points.map((p, i) => {
        const [x, y] = pos(i, 1);
        return <line key={p.label} x1={cx} y1={cy} x2={x} y2={y} stroke="#e2e8f0" strokeWidth={1} />;
      })}

      {compare ? (
        <polygon points={poly(compare)} fill="rgba(148,163,184,0.14)" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="4 3" />
      ) : null}

      <polygon points={poly(points.map((p) => p.value))} fill="rgba(79,70,229,0.16)" stroke="#4f46e5" strokeWidth={2} />

      {points.map((p, i) => {
        const [x, y] = pos(i, Math.max(0, Math.min(100, p.value ?? 0)) / 100);
        return <circle key={p.label} cx={x} cy={y} r={3} fill="#4f46e5" />;
      })}

      {points.map((p, i) => {
        const [x, y] = pos(i, 1.16);
        const anchor = Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end';
        return (
          <g key={p.label}>
            <text x={x} y={y - 4} textAnchor={anchor} fontSize={12} fill="#334155">
              {p.label}
            </text>
            <text x={x} y={y + 10} textAnchor={anchor} fontSize={11} fill="#94a3b8">
              {p.value === null ? '未采集' : Math.round(p.value)}
            </text>
          </g>
        );
      })}

      {compare && compareLabel ? (
        <g>
          <rect x={10} y={size - 22} width={10} height={10} fill="rgba(148,163,184,0.35)" stroke="#94a3b8" strokeDasharray="3 2" />
          <text x={26} y={size - 13} fontSize={11} fill="#64748b">
            {compareLabel}
          </text>
        </g>
      ) : null}
    </svg>
  );
}

