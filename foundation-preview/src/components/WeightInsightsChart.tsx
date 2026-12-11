import { useEffect, useMemo, useRef, useState } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import {
  AriaComponent,
  DataZoomInsideComponent,
  DataZoomSliderComponent,
  GridComponent,
  TooltipComponent
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { WeightGoalSettings, WeightMeasurement, WeightUnit } from '../domain/weight.ts';
import { formatWeight, poundsToKilograms, weightValueInUnit } from '../domain/weight.ts';
import {
  matchingWeightRangePreset,
  selectWeightSevenDayAverages,
  selectWeightWindowSummary,
  weightDateToTimestamp,
  weightDateWindowForPreset,
  weightDateWindowToPercent,
  weightPercentWindowToDates,
  weightRangePresets,
  weightTimestampToDate
} from '../domain/weight-insights.ts';
import type { WeightDateWindow, WeightRangePreset } from '../domain/weight-insights.ts';

echarts.use([
  LineChart,
  AriaComponent,
  DataZoomInsideComponent,
  DataZoomSliderComponent,
  GridComponent,
  TooltipComponent,
  CanvasRenderer
]);

type WeightInsightsChartProps = {
  measurements: readonly WeightMeasurement[];
  goals: WeightGoalSettings | null;
  today: string;
  expectedWeightKg: number | null;
  unit: WeightUnit;
};

type ChartZoom = { start: number; end: number };
type ChartInstance = ReturnType<typeof echarts.init>;
type ChartDataZoomEvent = {
  start?: number;
  end?: number;
  batch?: Array<{ start?: number; end?: number }>;
};
type ChartClickEvent = {
  seriesName?: string;
  data?: unknown;
};

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC'
});

const axisDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC'
});

function formatWeightDate(date: string): string {
  return dateFormatter.format(new Date(`${date}T00:00:00Z`));
}

function formatSignedChange(changeKg: number, unit: WeightUnit): string {
  const change = weightValueInUnit(changeKg, unit);
  const absolute = Math.abs(change).toFixed(1);
  return change > 0 ? `+${absolute} ${unit}` : change < 0 ? `−${absolute} ${unit}` : `0.0 ${unit}`;
}

function chartEventZoom(event: unknown, fallback: ChartZoom): ChartZoom {
  if (!event || typeof event !== 'object') return fallback;
  const value = event as ChartDataZoomEvent;
  const batch = value.batch?.[0];
  const start = value.start ?? batch?.start;
  const end = value.end ?? batch?.end;
  return Number.isFinite(start) && Number.isFinite(end)
    ? { start: start!, end: end! }
    : fallback;
}

function chartClickPoint(event: unknown): { timestamp: number; weightValue: number } | null {
  if (!event || typeof event !== 'object') return null;
  const value = event as ChartClickEvent;
  if (value.seriesName !== 'Recorded weight' || !Array.isArray(value.data)) return null;
  const timestamp = value.data[0];
  const weightValue = value.data[1];
  return typeof timestamp === 'number' && Number.isFinite(timestamp)
    && typeof weightValue === 'number' && Number.isFinite(weightValue)
    ? { timestamp, weightValue }
    : null;
}

function clampZoom(zoom: ChartZoom): ChartZoom {
  const start = Math.max(0, Math.min(100, zoom.start));
  const end = Math.max(0, Math.min(100, zoom.end));
  if (end - start >= 1) return { start, end };
  const center = (start + end) / 2;
  return { start: Math.max(0, center - 0.5), end: Math.min(100, center + 0.5) };
}

export function WeightInsightsChart({
  measurements,
  goals,
  today,
  expectedWeightKg,
  unit
}: WeightInsightsChartProps) {
  const chartRef = useRef<ChartInstance | null>(null);
  const selectedPresetRef = useRef<WeightRangePreset | null>('90d');
  const axisDates = [
    ...measurements.map(item => item.date),
    ...(goals ? [goals.startDate, goals.goalDate] : []),
    today
  ].sort();
  const axisStartDate = axisDates[0] ?? today;
  const latestAxisDate = axisDates.at(-1) ?? today;
  const axisEndDate = latestAxisDate > today ? latestAxisDate : today;
  const initialWindow = weightDateWindowForPreset('90d', axisStartDate, today, axisEndDate);
  const initialZoom = weightDateWindowToPercent(initialWindow, axisStartDate, axisEndDate);
  const [zoom, setZoom] = useState<ChartZoom>(initialZoom);
  const [selectedPreset, setSelectedPreset] = useState<WeightRangePreset | null>(() =>
    matchingWeightRangePreset(initialWindow, axisStartDate, today, axisEndDate)
  );
  const [selectedPoint, setSelectedPoint] = useState<{ date: string; weightKg: number } | null>(null);
  const [showPlannedPath, setShowPlannedPath] = useState(true);
  const [showAverage, setShowAverage] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [chartReady, setChartReady] = useState(false);

  const visibleWindow = weightPercentWindowToDates(zoom, axisStartDate, axisEndDate);
  const summary = selectWeightWindowSummary(measurements, visibleWindow);
  const averages = useMemo(() => selectWeightSevenDayAverages(measurements), [measurements]);
  const averageByDate = new Map(averages.map(item => [item.date, item.averageKg]));
  const numericValues = [
    ...measurements.map(item => weightValueInUnit(item.weightKg, unit)),
    ...(goals ? [
      weightValueInUnit(goals.startWeightKg, unit),
      weightValueInUnit(goals.targetWeightKg, unit)
    ] : []),
    ...(expectedWeightKg === null ? [] : [weightValueInUnit(expectedWeightKg, unit)])
  ];
  const lowest = Math.min(...numericValues);
  const highest = Math.max(...numericValues);
  const padding = Math.max((highest - lowest) * 0.14, 1);
  const axisMin = Number.isFinite(lowest) ? Math.max(0, lowest - padding) : 0;
  const axisMax = Number.isFinite(highest) ? highest + padding : 1;
  const goalPath = goals
    ? [
      [weightDateToTimestamp(goals.startDate), weightValueInUnit(goals.startWeightKg, unit)],
      [weightDateToTimestamp(goals.goalDate), weightValueInUnit(goals.targetWeightKg, unit)]
    ]
    : [];
  const recordedData = measurements.map(item => [
    weightDateToTimestamp(item.date),
    weightValueInUnit(item.weightKg, unit)
  ]);
  const averageData = measurements.map(item => [
    weightDateToTimestamp(item.date),
    averageByDate.get(item.date) === null || averageByDate.get(item.date) === undefined
      ? null
      : weightValueInUnit(averageByDate.get(item.date)!, unit)
  ]);
  const hasAverage = averageData.some(point => point[1] !== null);
  const option = useMemo(() => ({
    animation: false,
    aria: {
      enabled: true,
      description: `Weight history chart. Recorded weigh-ins are shown in ${unit}. The dashed line is the planned goal path. Use the date range buttons, chart controls, or data table to explore.`
    },
    grid: { left: 48, right: 18, top: 26, bottom: 76, containLabel: false },
    tooltip: {
      trigger: 'item',
      triggerOn: 'mousemove|click',
      confine: true,
      formatter: (params: unknown) => {
        if (!params || typeof params !== 'object') return '';
        const point = params as { seriesName?: string; value?: unknown };
        if (!Array.isArray(point.value) || typeof point.value[0] !== 'number') return '';
        const date = formatWeightDate(weightTimestampToDate(point.value[0]));
        if (typeof point.value[1] !== 'number') return '';
        return `${date}<br/>${point.seriesName ?? 'Weight'}: ${point.value[1].toFixed(1)} ${unit}`;
      }
    },
    xAxis: {
      type: 'time',
      min: weightDateToTimestamp(axisStartDate),
      max: weightDateToTimestamp(axisEndDate),
      axisLine: { lineStyle: { color: 'var(--tend-line-strong, #cdd8d0)' } },
      axisTick: { show: false },
      axisLabel: {
        color: '#66756b',
        hideOverlap: true,
        formatter: (value: number) => axisDateFormatter.format(new Date(value))
      },
      splitLine: { show: false }
    },
    yAxis: {
      type: 'value',
      min: axisMin,
      max: axisMax,
      scale: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#66756b',
        formatter: (value: number) => `${Number(value).toFixed(1)} ${unit}`
      },
      splitLine: { lineStyle: { color: '#e5ebe6' } }
    },
    dataZoom: [
      {
        type: 'inside',
        xAxisIndex: 0,
        start: zoom.start,
        end: zoom.end,
        zoomOnMouseWheel: false,
        zoomOnTouchPinch: true,
        moveOnMouseMove: true,
        moveOnMouseWheel: false
      },
      {
        type: 'slider',
        xAxisIndex: 0,
        start: zoom.start,
        end: zoom.end,
        bottom: 8,
        height: 20,
        brushSelect: false,
        showDetail: false,
        borderColor: '#d7dfe9',
        backgroundColor: '#eef2f7',
        fillerColor: 'rgba(74, 107, 148, 0.18)',
        handleStyle: { color: '#4a6b94', borderColor: '#4a6b94' },
        dataBackground: {
          lineStyle: { color: '#9aafc4' },
          areaStyle: { color: '#d7e1eb' }
        }
      }
    ],
    series: [
      ...(showPlannedPath && goalPath.length ? [{
        name: 'Planned path',
        type: 'line',
        data: goalPath,
        symbol: 'none',
        lineStyle: { color: '#9aaec5', type: 'dashed', width: 2 },
        z: 1
      }] : []),
      {
        name: 'Recorded weight',
        type: 'line',
        data: recordedData,
        connectNulls: false,
        showSymbol: true,
        symbolSize: 8,
        itemStyle: { color: '#4a6b94', borderColor: '#ffffff', borderWidth: 2 },
        lineStyle: { color: '#4a6b94', width: 2.5 },
        z: 3
      },
      ...(showAverage ? [{
        name: '7-day average',
        type: 'line',
        data: averageData,
        connectNulls: false,
        showSymbol: false,
        lineStyle: { color: '#7297c2', width: 2 },
        z: 2
      }] : []),
      ...(showPlannedPath && goals && expectedWeightKg !== null ? [{
        name: 'Expected today',
        type: 'line',
        data: [[weightDateToTimestamp(today), weightValueInUnit(expectedWeightKg, unit)]],
        showSymbol: true,
        symbol: 'diamond',
        symbolSize: 10,
        lineStyle: { opacity: 0 },
        itemStyle: { color: '#e3ebf4', borderColor: '#4a6b94', borderWidth: 2 },
        z: 4
      }] : [])
    ]
  }), [
    axisEndDate,
    axisStartDate,
    axisMax,
    axisMin,
    averageData,
    goalPath,
    goals,
    recordedData,
    showAverage,
    showPlannedPath,
    today,
    unit,
    zoom.end,
    zoom.start,
    expectedWeightKg
  ]);

  useEffect(() => {
    selectedPresetRef.current = selectedPreset;
  }, [selectedPreset]);

  useEffect(() => {
    if (!chartReady || !chartRef.current || selectedPresetRef.current === null) return;
    const window = weightDateWindowForPreset(
      selectedPresetRef.current,
      axisStartDate,
      today,
      axisEndDate
    );
    const nextZoom = weightDateWindowToPercent(window, axisStartDate, axisEndDate);
    setZoom(nextZoom);
    chartRef.current.dispatchAction({ type: 'dataZoom', start: nextZoom.start, end: nextZoom.end });
  }, [axisEndDate, axisStartDate, chartReady, today]);

  function applyWindow(window: WeightDateWindow, preset: WeightRangePreset | null) {
    const nextZoom = clampZoom(weightDateWindowToPercent(window, axisStartDate, axisEndDate));
    selectedPresetRef.current = preset;
    setSelectedPreset(preset);
    setZoom(nextZoom);
    chartRef.current?.dispatchAction({ type: 'dataZoom', start: nextZoom.start, end: nextZoom.end });
  }

  function choosePreset(preset: WeightRangePreset) {
    applyWindow(weightDateWindowForPreset(preset, axisStartDate, today, axisEndDate), preset);
  }

  function handleDataZoom(event: unknown) {
    const nextZoom = clampZoom(chartEventZoom(event, zoom));
    setZoom(nextZoom);
    const window = weightPercentWindowToDates(nextZoom, axisStartDate, axisEndDate);
    const preset = matchingWeightRangePreset(window, axisStartDate, today, axisEndDate);
    selectedPresetRef.current = preset;
    setSelectedPreset(preset);
  }

  function zoomBy(factor: number) {
    const span = zoom.end - zoom.start;
    const nextSpan = Math.max(3, Math.min(100, span * factor));
    const center = (zoom.start + zoom.end) / 2;
    let start = center - nextSpan / 2;
    let end = center + nextSpan / 2;
    if (start < 0) {
      end = Math.min(100, end - start);
      start = 0;
    }
    if (end > 100) {
      start = Math.max(0, start - (end - 100));
      end = 100;
    }
    const nextZoom = clampZoom({ start, end });
    const window = weightPercentWindowToDates(nextZoom, axisStartDate, axisEndDate);
    const preset = matchingWeightRangePreset(window, axisStartDate, today, axisEndDate);
    selectedPresetRef.current = preset;
    setSelectedPreset(preset);
    setZoom(nextZoom);
    chartRef.current?.dispatchAction({ type: 'dataZoom', start: nextZoom.start, end: nextZoom.end });
  }

  function handleChartClick(event: unknown) {
    const point = chartClickPoint(event);
    if (!point) return;
    setSelectedPoint({
      date: weightTimestampToDate(point.timestamp),
      weightKg: unit === 'lb' ? poundsToKilograms(point.weightValue) : point.weightValue
    });
  }

  const visibleRangeText = summary.count === 0
    ? `No recorded weigh-ins · ${formatWeightDate(visibleWindow.startDate)} – ${formatWeightDate(visibleWindow.endDate)}`
    : `${formatWeightDate(visibleWindow.startDate)} – ${formatWeightDate(visibleWindow.endDate)}`;
  const periodChange = summary.changeKg === null
    ? 'Change unavailable'
    : formatSignedChange(summary.changeKg, unit);

  return (
    <section className={`weight-insights-chart${expanded ? ' weight-insights-chart--expanded' : ''}`}
      aria-label="Explore your weight history">
      <header className="weight-insights-chart__heading">
        <div>
          <h2>Your weight journey</h2>
          <p>Recorded measurements are separate from the planned goal path.</p>
        </div>
        <button type="button" className="weight-insights-icon-button"
          aria-label={expanded ? 'Collapse chart' : 'Expand chart'}
          aria-pressed={expanded}
          onClick={() => setExpanded(value => !value)}>
          <span aria-hidden="true">{expanded ? '⊟' : '⛶'}</span>
        </button>
      </header>
      <div className="weight-insights-presets" role="group" aria-label="Chart date range">
        {weightRangePresets.map(preset => (
          <button key={preset.id} type="button"
            aria-pressed={selectedPreset === preset.id}
            onClick={() => choosePreset(preset.id)}>
            {preset.label}
          </button>
        ))}
      </div>
      <div className="weight-insights-change" aria-live="polite">
        <strong>{periodChange}</strong>
        <span>
          {summary.count === 1 ? '1 recorded weigh-in in view' : `${summary.count} recorded weigh-ins in view`}
        </span>
      </div>
      <p className="weight-insights-visible-dates" aria-live="polite">{visibleRangeText}</p>
      <div className="weight-insights-chart__plot"
        role="img"
        aria-label={`Interactive weight chart in ${unit}. Tap a recorded point to inspect it. Use the range controls or data table to explore.`}>
        {measurements.length === 0 && !goals ? (
          <p className="weight-chart-empty">Add a weigh-in or set a goal to begin exploring your weight history.</p>
        ) : (
          <ReactEChartsCore
            echarts={echarts}
            option={option}
            notMerge={false}
            lazyUpdate
            autoResize
            onChartReady={instance => {
              chartRef.current = instance;
              setChartReady(true);
            }}
            onEvents={{
              datazoom: handleDataZoom,
              click: handleChartClick
            }}
            style={{ height: '100%', width: '100%' }}
          />
        )}
      </div>
      <div className="weight-insights-legend" aria-label="Chart legend">
        <span><i className="weight-insights-legend__record" />Recorded weigh-ins</span>
        {goals && showPlannedPath && <span><i className="weight-insights-legend__plan" />Planned path</span>}
        {showAverage && <span><i className="weight-insights-legend__average" />7-day average</span>}
        {goals && showPlannedPath && expectedWeightKg !== null
          && <span><i className="weight-insights-legend__expected" />Expected today</span>}
      </div>
      <p className="weight-insights-inspection" aria-live="polite">
        {selectedPoint
          ? <><span>{formatWeightDate(selectedPoint.date)}</span>
            <strong>{formatWeight(selectedPoint.weightKg, unit)} {unit}</strong></>
          : <span>Tap a recorded point to inspect its date and weight.</span>}
      </p>
      <div className="weight-insights-chart__controls">
        <span className="weight-insights-gesture">Pinch to zoom · drag to pan dates</span>
        <div className="weight-insights-zoom-buttons">
          <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1.5)}>−</button>
          <button type="button" aria-label="Zoom in" onClick={() => zoomBy(0.67)}>+</button>
          <button type="button" onClick={() => choosePreset('all')}>Reset</button>
        </div>
      </div>
      <div className="weight-insights-chart__toggles">
        {goals && <label>
          <input type="checkbox" checked={showPlannedPath}
            onChange={event => setShowPlannedPath(event.currentTarget.checked)} />
          Planned path
        </label>}
        <label>
          <input type="checkbox" checked={showAverage}
            onChange={event => setShowAverage(event.currentTarget.checked)} />
          7-day average
        </label>
        <button type="button" className="weight-insights-text-button"
          aria-expanded={showTable}
          aria-controls="weight-insights-data-table"
          onClick={() => setShowTable(value => !value)}>
          {showTable ? 'Hide data table' : 'Data table'}
        </button>
      </div>
      {showAverage && (
        <p className="weight-insights-chart__note">
          The average uses recorded weigh-ins in each rolling 7-day window. It appears only when at least two readings are available.
          {!hasAverage && ' There are not enough readings to calculate an average yet.'}
        </p>
      )}
      <div id="weight-insights-data-table" className="weight-insights-table-wrap" hidden={!showTable}>
        <table>
          <caption>Recorded weigh-ins in the visible date range</caption>
          <thead><tr><th scope="col">Date</th><th scope="col">Weight ({unit})</th></tr></thead>
          <tbody>
            {summary.records.length === 0
              ? <tr><td colSpan={2}>No recorded weigh-ins in this date range.</td></tr>
              : [...summary.records].reverse().map(record => (
                <tr key={record.id}>
                  <td>
                    <button type="button" onClick={() => setSelectedPoint({
                      date: record.date,
                      weightKg: record.weightKg
                    })}>
                      {formatWeightDate(record.date)}
                    </button>
                  </td>
                  <td>{formatWeight(record.weightKg, unit)} {unit}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
