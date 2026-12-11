import { createElement, useEffect } from 'react';
import type { ChangeEvent } from 'react';

type MockSeries = { name?: string; data?: unknown[] };
type MockOption = {
  series?: MockSeries[];
  dataZoom?: Array<{ start?: number; end?: number }>;
};
type MockProps = {
  option: MockOption;
  onChartReady?: (instance: { dispatchAction: () => void }) => void;
  onEvents?: {
    datazoom?: (event: unknown) => void;
    click?: (event: unknown) => void;
  };
};

export default function MockECharts({ option, onChartReady, onEvents }: MockProps) {
  useEffect(() => {
    onChartReady?.({ dispatchAction: () => undefined });
  }, [onChartReady]);

  const recorded = option.series?.find(series => series.name === 'Recorded weight');
  const zoom = option.dataZoom?.[0] ?? {};

  return createElement('div', {
    'data-testid': 'weight-chart-test-double',
    'data-recorded-points': recorded?.data?.length ?? 0,
    'data-has-goal-path': option.series?.some(series => series.name === 'Planned path') ?? false
  }, [
    createElement('input', {
      key: 'zoom',
      type: 'range',
      min: 0,
      max: 100,
      value: zoom.start ?? 0,
      'aria-label': 'Adjust visible chart range',
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        onEvents?.datazoom?.({ start: Number(event.currentTarget.value), end: zoom.end ?? 100 });
      }
    }),
    ...(recorded?.data ?? []).flatMap((point, index) => {
      if (!Array.isArray(point)) return [];
      return [createElement('button', {
        key: `record-${index}`,
        type: 'button',
        onClick: () => onEvents?.click?.({ seriesName: recorded?.name, data: point })
      }, `Recorded point ${index + 1}`)];
    })
  ]);
}
