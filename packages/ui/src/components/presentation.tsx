import type { Activity, Metric, Series } from '@clew/contracts';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { Table, proportional } from '@astryxdesign/core/Table';
import { DOT } from '../dot';
import { KeyFigure } from './key-figure';
import { FigureRow } from './measures';

const instant = (value: string) =>
  new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const value = (n: number | null, unit: string) =>
  n === null ? 'Uppgift saknas' : `${n.toLocaleString('sv-SE')} ${unit}`.trim();
/** What a figure or a series is about and when it was read, as one line. */
const sourceLine = (period: string, dataAt: string) => `${period}${DOT}uppgifter från ${instant(dataAt)}`;
/**
 * The line a row of key figures says once under itself: what they are about and when they were read, where that is
 * the same for every one of several. A series drawn on the same page that is about the same leaves its own out.
 */
export const sharedSource = (metrics: Metric[]) => {
  const lines = metrics.map(metric => sourceLine(metric.period, metric.dataAt));
  return lines.length > 1 && lines.every(line => line === lines[0]) ? lines[0] : undefined;
};
const status = {
  ok: ['success', 'Enligt plan'],
  warn: ['warning', 'Observera'],
  alert: ['error', 'Behöver åtgärd'],
  none: [undefined, ''],
} as const;
/**
 * A source's key figures (D38), drawn as every key figure in Clew is (`KeyFigure`, D130 item 9), four to a row where
 * they fit (`FigureRow`): the label in small capitals, the value in its tone's colour, under it the tone in words, what
 * the value is compared with and its target, and last what the figure is about and when it was read. Figures that are
 * all about the same thing, read at the same minute, say so once, in a line under the row, not on every tile. The tone
 * is said in words beside the colour (1.4.1). A figure that names the read listing what it counts (`opens`, D157) is a
 * link to that read's page, the whole tile, with an arrow beside its label.
 */
export function MetricView({
  metrics,
  hrefFor,
}: {
  metrics: Metric[];
  /** Where a figure that names a read leads (`opens`, D157), as the page writes its address; nothing for one it may not follow. */
  hrefFor?: ((metric: Metric) => string | undefined) | undefined;
}) {
  const shared = sharedSource(metrics);
  const row = (
    <FigureRow>
      {metrics.map(metric => {
        const [tone, word] = status[metric.tone];
        const shown = value(metric.value, metric.unit);
        const line = [
          word,
          metric.comparison,
          metric.target !== undefined ? `Mål: ${value(metric.target, metric.unit)}` : '',
        ]
          .filter(Boolean)
          .join(DOT);
        return (
          <KeyFigure
            key={metric.id}
            label={metric.label}
            value={shown}
            tone={tone}
            line={line || undefined}
            foot={shared ? undefined : sourceLine(metric.period, metric.dataAt)}
            href={hrefFor?.(metric)}
            name={[`${metric.label}: ${shown}`, word].filter(Boolean).join(', ')}
          />
        );
      })}
    </FigureRow>
  );
  if (!metrics.length) return <Text>Inga mätvärden att visa.</Text>;
  return shared ? (
    <VStack gap={2}>
      {row}
      <Text type="supporting" color="secondary">
        {shared}
      </Text>
    </VStack>
  ) : (
    row
  );
}
const role = { actual: 'Utfall', forecast: 'Prognos', target: 'Mål' };
/** A share as it is said: whole per cent, and "under 1 %" for something that is there but rounds to none. */
const share = (part: number, whole: number) => {
  const percent = whole > 0 ? (part / whole) * 100 : 0;
  return percent > 0 && percent < 0.5 ? 'under 1\u00a0%' : `${Math.round(percent)}\u00a0%`;
};
/**
 * One series over categories, read as the parts of a whole (D130): a row a category with its name, its value and its
 * share of the sum in words at the row's end, and a bar under them that is that share. The bar's full length is the
 * sum of every category, so no bar is full unless one category is everything; drawn against the largest, as the
 * startsidan prototype draws "Per kategori", the largest stood full and read as a goal that was reached. A series
 * whose unit is per cent is already a share, and its bar is the value of a hundred. Each row is Astryx's
 * `ProgressBar` with its label and its value text shown, so the list is its own table: every value stands in text
 * beside its name, and nothing is said by the bar alone (1.4.1).
 */
function CategoryBars({ series: data, said }: { series: Series; said?: string | undefined }) {
  const source = sourceLine(data.period, data.dataAt);
  const values = data.series[0]!.values;
  const percent = data.unit.trim() === '%';
  const whole = percent
    ? 100
    : Math.max(
        1,
        values.reduce<number>((sum, n) => sum + (n ?? 0), 0),
      );
  return (
    <VStack gap={2}>
      <Text weight="semibold">{data.title}</Text>
      {source !== said && <Text type="supporting">{source}</Text>}
      <VStack role="list" aria-label={data.title} gap={4} paddingBlock={2}>
        {data.categories.map((category, index) => {
          const n = values[index] ?? null;
          return (
            <VStack key={category} role="listitem">
              <ProgressBar
                label={category}
                value={Math.min(n ?? 0, whole)}
                max={whole}
                hasValueLabel
                formatValueLabel={() =>
                  n === null || percent ? value(n, data.unit) : `${value(n, data.unit)}${DOT}${share(n, whole)}`
                }
              />
            </VStack>
          );
        })}
      </VStack>
    </VStack>
  );
}
/**
 * Bounded, semantic SVG is D79's chart exception. The table is the complete, keyboard-accessible equivalent. One
 * series over categories, none of it below zero, is not a chart at all but a list of bars (`CategoryBars`).
 */
export function SeriesView({
  series: data,
  chart = 'line',
  said,
}: {
  series: Series;
  chart?: 'line' | 'bar';
  /** What the page has already said its figures are about and when they were read (`sharedSource`): a list of bars about the same does not say it again. */
  said?: string | undefined;
}) {
  const numbers = data.series.flatMap(s => s.values.filter((n): n is number => n !== null));
  if (chart === 'bar' && data.axis === 'category' && data.series.length === 1 && numbers.every(n => n >= 0))
    return <CategoryBars series={data} said={said} />;
  const min = Math.min(0, ...numbers),
    max = Math.max(0, ...numbers),
    span = max - min || 1;
  const time = data.categories.map(c => Date.parse(c));
  const x = (i: number) =>
    66 +
    (chart === 'bar'
      ? (i + 0.5) / data.categories.length
      : data.axis === 'time'
        ? (time[i]! - time[0]!) / (time.at(-1)! - time[0]! || 1)
        : i / Math.max(1, data.categories.length - 1)) *
      480;
  const y = (n: number) => 190 - ((n - min) / span) * 160;
  const stroke = (i: number) => ['0', '8 4', '2 4', '12 3 2 3', '4 2', '10 6'][i];
  type Row = { id: string; category: string; index: number };
  return (
    <VStack gap={2}>
      <Text weight="semibold">{data.title}</Text>
      <Text type="supporting">
        {data.period}
        {DOT}
        {data.unit}
        {DOT}uppgifter från {instant(data.dataAt)}
      </Text>
      <svg viewBox="0 0 600 240" width="100%" height="240" aria-hidden="true" focusable="false">
        <line x1="66" x2="546" y1={y(0)} y2={y(0)} stroke="currentColor" />
        <text x="60" y="30" textAnchor="end" fill="currentColor" fontSize="12">
          {max.toLocaleString('sv-SE', { notation: 'compact' })}
        </text>
        <text x="60" y="190" textAnchor="end" fill="currentColor" fontSize="12">
          {min.toLocaleString('sv-SE', { notation: 'compact' })}
        </text>
        {data.series.map((s, si) => (
          <g key={s.id} stroke="currentColor" fill="none" strokeWidth="2" strokeDasharray={stroke(si)}>
            {chart === 'bar' ? (
              s.values.map((n, i) =>
                n === null ? null : (
                  <rect
                    key={i}
                    x={x(i) - 200 / data.categories.length + (si * 400) / data.categories.length / data.series.length}
                    y={Math.min(y(n), y(0))}
                    width={Math.max(1, 380 / data.categories.length / data.series.length)}
                    height={Math.abs(y(n) - y(0))}
                  />
                ),
              )
            ) : (
              <>
                <path
                  d={s.values
                    .map((n, i) =>
                      n === null ? '' : `${i === 0 || s.values[i - 1] === null ? 'M' : 'L'}${x(i)},${y(n)}`,
                    )
                    .join(' ')}
                />
                {s.values.map((n, i) => (n === null ? null : <circle key={i} cx={x(i)} cy={y(n)} r="3" />))}
              </>
            )}
          </g>
        ))}
        <text x="66" y="220" fill="currentColor" fontSize="12">
          {data.categories[0]}
        </text>
        <text x="546" y="220" textAnchor="end" fill="currentColor" fontSize="12">
          {data.categories.length > 1 ? data.categories.at(-1) : ''}
        </text>
      </svg>
      <HStack wrap="wrap" gap={3}>
        {data.series.map((s, i) => (
          <HStack key={s.id} gap={1} vAlign="center">
            <svg width="24" height="12" aria-hidden="true">
              <line x1="0" x2="24" y1="6" y2="6" stroke="currentColor" strokeWidth="2" strokeDasharray={stroke(i)} />
            </svg>
            <Text type="supporting">
              {s.label} ({role[s.role]})
            </Text>
          </HStack>
        ))}
      </HStack>
      <Table<Row>
        aria-label={`${data.title}, värden`}
        density="compact"
        data={data.categories.map((category, index) => ({ id: String(index), category, index }))}
        idKey="id"
        columns={[
          {
            key: 'category',
            header: data.axis === 'time' ? 'Tidpunkt' : 'Kategori',
            width: proportional(1, { minWidth: 130 }),
          },
          ...data.series.map(s => ({
            key: s.id,
            header: `${s.label} (${role[s.role]})`,
            width: proportional(1, { minWidth: 160 }),
            align: 'end' as const,
            renderCell: (row: Row) => <Text hasTabularNumbers>{value(s.values[row.index] ?? null, data.unit)}</Text>,
          })),
        ]}
      />
    </VStack>
  );
}
export function ActivityView({ activity }: { activity: Activity }) {
  return activity.length ? (
    <List aria-label="Händelser" hasDividers density="compact">
      {[...activity]
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .map(event => (
          <ListItem
            key={event.id}
            label={event.title}
            description={
              <VStack gap={1}>
                <Text type="supporting">
                  {instant(event.at)}
                  {event.actor ? `\u00a0· ${event.actor}` : ''}
                </Text>
                {event.detail && <Text>{event.detail}</Text>}
              </VStack>
            }
          />
        ))}
    </List>
  ) : (
    <Text>Inga händelser att visa.</Text>
  );
}
