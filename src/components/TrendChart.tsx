/**
 * 轻量 SVG 折线图：用于「某个项目历次成绩 / 得分」趋势。
 * 只画一条线，y 轴固定 0-100（体测得分），x 轴是学期标签。
 */
export type TrendPoint = { label: string; value: number | null };

export function TrendChart({
  points,
  height = 168,
  unit = '分',
}: {
  points: TrendPoint[];
  height?: number;
  unit?: string;
}) {
  const width = 640;
  const padL = 40;
  const padR = 26;
  const padT = 26;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const n = Math.max(points.length, 2);
  const xOf = (i: number) => padL + (innerW * i) / (n - 1);
  const yOf = (v: number) => padT + innerH - (innerH * Math.min(100, Math.max(0, v))) / 100;

  const coords = points.map((p, i) => ({ ...p, x: xOf(i), y: p.value == null ? null : yOf(p.value) }));
  const line = coords.filter((c) => c.y != null);
  const path = line.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${(c.y as number).toFixed(1)}`).join(' ');

  const grid = [0, 60, 80, 90, 100];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="成绩趋势图">
      {grid.map((g) => (
        <g key={g}>
          <line
            x1={padL}
            x2={width - padR}
            y1={yOf(g)}
            y2={yOf(g)}
            stroke={g === 60 ? '#fda4af' : '#e2e8f0'}
            strokeDasharray={g === 60 ? '4 4' : undefined}
          />
          <text x={padL - 6} y={yOf(g) + 3} textAnchor="end" fontSize="10" fill="#94a3b8">
            {g}
          </text>
        </g>
      ))}

      {path ? <path d={path} fill="none" stroke="#6366f1" strokeWidth="2" /> : null}

      {coords.map((c, i) => (
        <g key={`${c.label}-${i}`}>
          {c.y != null ? <circle cx={c.x} cy={c.y} r="3.5" fill="#6366f1" /> : null}
          {c.y != null ? (
            <text
              x={i === 0 ? c.x + 6 : i === coords.length - 1 ? c.x - 6 : c.x}
              y={(c.y as number) - 9 < 12 ? (c.y as number) + 15 : (c.y as number) - 9}
              textAnchor={i === 0 ? 'start' : i === coords.length - 1 ? 'end' : 'middle'}
              fontSize="11"
              fill="#475569"
            >
              {c.value}
              {unit}
            </text>
          ) : (
            <text x={c.x} y={padT + innerH - 4} textAnchor="middle" fontSize="10" fill="#cbd5e1">
              未测
            </text>
          )}
          <text x={c.x} y={height - 10} textAnchor="middle" fontSize="10" fill="#64748b">
            {c.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

