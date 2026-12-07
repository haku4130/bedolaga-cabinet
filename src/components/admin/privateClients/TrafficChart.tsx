import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartColors } from '@/hooks/useChartColors';
import { formatShortDate, parseCalendarDate } from '@/utils/format';
import { formatBytes } from './format';

interface TrafficChartProps {
  daily: { date: string; bytes: number }[];
}

const shortDay = (date: string) =>
  parseCalendarDate(date).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });

export function TrafficChart({ daily }: TrafficChartProps) {
  const { t } = useTranslation();
  const colors = useChartColors();
  const units = { gb: t('common.units.gb'), mb: t('common.units.mb') };

  return (
    <div className="min-w-0 overflow-hidden">
      <ResponsiveContainer width="100%" height={180}>
        <BarChart data={daily} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={colors.grid} vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={shortDay}
            tick={{ fill: colors.tick, fontSize: 11 }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            tickFormatter={(value: number) => formatBytes(value, units)}
            tick={{ fill: colors.tick, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={56}
          />
          <Tooltip
            cursor={{ fill: colors.grid, fillOpacity: 0.3 }}
            contentStyle={{
              backgroundColor: colors.tooltipBg,
              border: `1px solid ${colors.tooltipBorder}`,
              borderRadius: 8,
              fontSize: 12,
              color: colors.label,
            }}
            labelStyle={{ color: colors.label }}
            itemStyle={{ color: colors.label }}
            labelFormatter={(label) =>
              formatShortDate(parseCalendarDate(String(label)).toISOString())
            }
            formatter={(value) => [
              formatBytes(Number(value) || 0, units),
              t('admin.privateClients.detail.traffic'),
            ]}
          />
          <Bar dataKey="bytes" fill={colors.earnings} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
