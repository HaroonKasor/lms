'use client';

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatThaiDate } from '@/components/ui/format';
import { tickLabel } from './model';
import { d } from './strings';

// Figma V2.1: blue/600 enrolments, green/600 completions, 1px grid in
// border/subtle, 12px ink-3 axis text, dot + value on the last point.
const BLUE = '#1570ef';
const GREEN = '#079455';
const GRID = '#eceef2';
const AXIS = '#6a7284';

function EndLabel({ x, y, value, index, last, color }) {
    if (index !== last) return null;
    return (
        <text x={x + 10} y={y + 4} fill={color} fontSize={12} fontWeight={600}>
            {Number(value).toLocaleString('th-TH')}
        </text>
    );
}

function ChartTooltip({ active, payload, label }) {
    if (!active || !payload?.length) return null;
    return (
        <div className="rounded-control-sm border border-line bg-surface px-3 py-2 text-caption shadow-elev-md">
            <p className="m-0 mb-1 font-medium text-ink">{formatThaiDate(label)}</p>
            {payload.map((item) => (
                <p key={item.dataKey} className="m-0 flex items-center gap-2 text-ink-2">
                    <span aria-hidden="true" className="inline-block size-2 rounded-pill" style={{ background: item.color }} />
                    {item.name} {Number(item.value).toLocaleString('th-TH')}
                </p>
            ))}
        </div>
    );
}

/**
 * Two-line trend. Decorative for screen readers: the card carries a text
 * summary of the same numbers (aria-hidden here, so nothing is read twice).
 */
export default function TrendChart({ points }) {
    const last = points.length - 1;
    const every = points.length > 31 ? 14 : points.length > 8 ? 5 : 1;
    return (
        <div aria-hidden="true" className="h-[236px] w-full min-w-0 shrink-0">
            <ResponsiveContainer width="100%" height={236}>
                <LineChart data={points} margin={{ top: 12, right: 36, bottom: 4, left: -16 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        interval={every - 1}
                        tick={{ fill: AXIS, fontSize: 12 }}
                        tickFormatter={(value, index) => tickLabel(value, index)}
                        tickMargin={10}
                    />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 12 }} width={44} />
                    <Tooltip content={<ChartTooltip />} cursor={{ stroke: GRID }} />
                    <Line
                        type="linear"
                        dataKey="enrolments"
                        name={d.seriesEnrolments}
                        stroke={BLUE}
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4 }}
                        isAnimationActive={false}
                        label={<EndLabel last={last} color={BLUE} />}
                    />
                    <Line
                        type="linear"
                        dataKey="completions"
                        name={d.seriesCompletions}
                        stroke={GREEN}
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4 }}
                        isAnimationActive={false}
                        label={<EndLabel last={last} color={GREEN} />}
                    />
                </LineChart>
            </ResponsiveContainer>
        </div>
    );
}
