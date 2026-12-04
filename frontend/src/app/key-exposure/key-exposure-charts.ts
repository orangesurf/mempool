import { chartColors } from '@app/app.constants';
import { color } from 'echarts/core';
import type { EChartsOption } from '@app/graphs/echarts';
import { formatterXAxis } from '@app/shared/graphs.utils';
import type { KeyExposureHistory } from '@interfaces/key-exposure.interface';
import type { SliderDataZoomComponentOption } from 'echarts';
import type { CustomSeriesOption } from 'echarts/charts';
import type { GridComponentOption, LegendComponentOption, TooltipComponentOption } from 'echarts/components';
import {
  BROADCAST_SCRIPTS, DESIGN_SCRIPTS, REUSED_SCRIPTS, BreakdownAmount, BucketData, CATEGORIES, COINBASE_FLAG, EXPOSURE_WINDOWS,
  OVERWRITTEN_FLAG, ExposureUnit, KeyExposureFormatters, ScatterData, ScatterPoint, exposureSamples, exposureSeries, exposureValue, scatterSelection,
} from './key-exposure-data';

export interface ChartColors {
  background: string;
  surface: string;
  muted: string;
  text: string;
  tooltip: string;
  mutedText: string;
  border: string;
}

const SCATTER_COLORS = {
  coinbase: chartColors[14],
  other: DESIGN_SCRIPTS[0].color,
  key: chartColors[5],
  spend: chartColors[8],
};
const COINBASE_LABEL = $localize`:@@pubkey.chart-coinbase:Coinbase`;
const OTHER_LABEL = $localize`:@@pubkey.chart-non-coinbase:Non-coinbase`;
const KEY_LABEL = $localize`:@@pubkey.chart-same-key:Same public key`;
const SPEND_LABEL = $localize`:@@pubkey.chart-spent-together:Spent together`;
const UNSPENT_LABEL = $localize`:@@pubkey.chart-unspent:Unspent`;

// Keep the plot below the brush layer so a drag can repaint just the rectangle.
const PLOT_ZLEVEL = -1;

// Draw the packed scatter in one pass so the points and hit targets update together.
const LARGE_SCATTER = {
  type: 'scatter',
  zlevel: PLOT_ZLEVEL,
  large: true,
  largeThreshold: 1,
  progressive: 0,
  progressiveThreshold: Infinity,
  legendHoverLink: false,
};

function zoomSlider(colors: ChartColors): SliderDataZoomComponentOption {
  return {
    type: 'slider',
    showDetail: false,
    brushSelect: false,
    borderColor: colors.border,
    fillerColor: color.modifyAlpha(chartColors[5], 0.15),
    handleStyle: { color: colors.muted },
    selectedDataBackground: {
      lineStyle: { color: colors.text, opacity: 0.45 },
      areaStyle: { opacity: 0 },
    },
  };
}

interface ChartPoint {
  dataIndex: number;
  value: ScatterPoint;
  marker: string;
  seriesName: string;
}

function chartTooltip(mobile: boolean, colors: ChartColors): TooltipComponentOption {
  return {
    show: !mobile,
    renderMode: 'html',
    backgroundColor: colors.tooltip,
    borderRadius: 4,
    shadowColor: colors.border,
    borderColor: colors.border,
    textStyle: { color: colors.text, align: 'left' },
  };
}

function legendItem(name: string, color: string): { name: string; icon: string; itemStyle: { color: string } } {
  return { name, icon: 'roundRect', itemStyle: { color } };
}

function legendColors({ text, muted }: ChartColors): LegendComponentOption {
  return {
    left: 'center',
    textStyle: { color: text },
    inactiveColor: muted,
    pageTextStyle: { color: text },
    pageIconColor: text,
    pageIconInactiveColor: muted,
  };
}

function splitLine(color: string): { lineStyle: { type: 'dotted'; color: string; opacity: number } } {
  return { lineStyle: { type: 'dotted', color, opacity: 0.25 } };
}

export type BreakdownUnit = 'value' | 'outputs';

export function breakdownChart(
  rows: BreakdownAmount[],
  unit: BreakdownUnit, format: KeyExposureFormatters, colors: ChartColors,
): EChartsOption {
  const total = rows.reduce((sum, row) => sum + row[unit], 0);
  return {
    animation: false,
    tooltip: {
      ...chartTooltip(false, colors),
      trigger: 'item',
      confine: true,
      formatter: ({ name, value }: { name: string; value: number }): string => {
        const amount = unit === 'value' ? format.outputBtc(value) : $localize`:@@pubkey.breakdown-output-count:${format.count(value)} outputs`;
        return `<b>${name}</b><br>${amount} (${format.percent(value, total)})`;
      },
    },
    series: [{
      type: 'pie',
      radius: ['20%', '80%'],
      stillShowZeroSum: false,
      minAngle: 1.5,
      // Keep small script slices separate and suppress their labels at the pool ranking's cutoff.
      minShowLabelAngle: 1.8,
      label: { color: colors.mutedText, fontSize: 14, alignTo: 'edge', edgeDistance: 3, distanceToLabelLine: 3, overflow: 'break' },
      labelLine: { length: 6, length2: 4, lineStyle: { width: 2 } },
      itemStyle: { borderWidth: 1, borderColor: colors.surface, borderRadius: 1 },
      emphasis: { itemStyle: { shadowBlur: 16, shadowColor: 'rgba(0, 0, 0, 0.35)' }, labelLine: { lineStyle: { width: 3 } } },
      data: rows.filter(row => row[unit] > 0).map(row => ({ name: row.label, value: row[unit], itemStyle: { color: row.color } })),
    }],
  };
}

export function exposureChart(
  exposure: KeyExposureHistory, unit: ExposureUnit, window: typeof EXPOSURE_WINDOWS[number],
  locale: string, mobile: boolean, format: KeyExposureFormatters, includeHidden: boolean, colors: ChartColors,
): EChartsOption & { grid: GridComponentOption } {
  const samples = exposureSamples(exposure, window.months);
  const hidden = includeHidden ? exposure.hiddenValue : undefined;
  const exposedSeries = CATEGORIES.map(({ key, label, color }) => ({ id: key, label, color, values: exposure.value[key] }));
  const hiddenSeries = exposure.hiddenValue ? BROADCAST_SCRIPTS.map(({ key, label, color }) => ({
    id: `broadcast-${key}`, label, color, values: hidden?.[key],
  })) : [];
  const tooltip = (params: ChartPoint[]): string => {
    const sample = samples[params[0]?.dataIndex];
    if (sample === undefined) {
      return '';
    }
    const supply = exposure.utxoValue[sample];
    const design = DESIGN_SCRIPTS.reduce((sum, { key }) => sum + exposure.value[key][sample], 0);
    const reused = REUSED_SCRIPTS.reduce((sum, { key }) => sum + exposure.value[key][sample], 0);
    const date = formatterXAxis(locale, window.span, exposure.timestamp[sample] * 1000);
    const height = format.count(exposure.height[sample]);
    return [
      `<b style="margin-left: 2px">${date}</b>`,
      ...params.map(point => `${point.marker} ${point.seriesName}: ${format.value(point.value[1], unit)}`),
      $localize`:@@pubkey.history-key-on-chain-total:Exposed by design: ${format.value(exposureValue(design, supply, unit), unit)}`,
      $localize`:@@pubkey.history-address-reuse-total:Exposed by address reuse: ${format.value(exposureValue(reused, supply, unit), unit)}`,
      `<small>${$localize`:@@pubkey.chart-block:Block ${height}`}</small>`,
    ].join('<br>');
  };

  return {
    animation: false,
    useUTC: true,
    grid: { top: mobile ? 54 : 65, left: mobile ? 49 : 61, right: 20, bottom: mobile ? 80 : 70 },
    legend: {
      type: mobile ? 'scroll' : 'plain',
      top: 'top',
      ...legendColors(colors),
      data: [...exposedSeries, ...(hidden ? hiddenSeries : [])].map(({ label, color }) => legendItem(label, color)),
    },
    tooltip: {
      ...chartTooltip(false, colors), confine: true, trigger: 'axis', axisPointer: { type: 'line' }, formatter: tooltip,
      padding: mobile ? 6 : 10,
      extraCssText: 'max-width: 100%; white-space: normal',
    },
    xAxis: {
      type: 'time',
      splitNumber: mobile ? 5 : 10,
      axisLabel: { color: colors.text, hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      name: unit === 'btc' ? $localize`:@@pubkey.chart-btc:BTC` : $localize`:@@pubkey.chart-percent-of-unspent-btc:% of unspent BTC`,
      nameTextStyle: { color: colors.text, align: 'left' },
      min: 0,
      axisLabel: { color: colors.text, formatter: unit === 'btc' ? format.compact : (value: number): string => format.value(value, 'percent') },
      splitLine: splitLine(colors.mutedText),
    },
    dataZoom: [
      { type: 'inside', filterMode: 'none', zoomLock: true, minSpan: 5, moveOnMouseMove: false, start: 0, end: 100 },
      { ...zoomSlider(colors), realtime: true, left: 20, right: 15 },
    ],
    // Keep series IDs stable when merging so hiding the extra tier clears its data.
    series: [...exposedSeries, ...hiddenSeries].map(({ id, label, color, values }) => ({
      id,
      name: label,
      type: 'line',
      stack: 'exposure',
      showSymbol: false,
      symbol: 'none',
      legendHoverLink: false,
      lineStyle: { width: 0 },
      areaStyle: { opacity: 1 },
      color,
      emphasis: { disabled: true },
      data: exposureSeries(exposure, values, samples, unit),
    })),
  };
}

export function bucketChart(data: BucketData, mobile: boolean, format: KeyExposureFormatters, colors: ChartColors): EChartsOption {
  const axisText = colors.text;
  const items = data.series.map(({ label, color }) => legendItem(label, color));
  const legend = { ...legendColors(colors), itemWidth: 14, itemGap: 8 };
  const tooltip = (points: { dataIndex: number; seriesId: string; marker: string }[]): string => {
    const bucket = points[0]?.dataIndex;
    if (bucket === undefined) {
      return '';
    }
    const lines = points.map(({ seriesId, marker }) => {
      const series = data.series.find(({ id }) => id === seriesId);
      const amount = format.value(series.values[bucket], 'btc');
      const count = data.countLabel(format.count(series.counts[bucket]));
      return `${marker} ${series.label}: ${amount} (${count})`;
    });
    return [`<b>${data.labels[bucket]}</b>`, ...lines].join('<br>');
  };
  return {
    animation: false,
    grid: { top: mobile ? 54 : 70, left: 54, right: 12, bottom: 55 },
    legend: mobile ? { ...legend, type: 'scroll', top: 0, data: items } : [
      { ...legend, type: 'scroll', top: 0, data: items.slice(0, 4) },
      { ...legend, type: 'scroll', top: 22, data: items.slice(4) },
    ],
    tooltip: {
      ...chartTooltip(false, colors), confine: true, trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: tooltip,
      extraCssText: 'max-width: min(365px, calc(100vw - 54px)); white-space: normal',
    },
    xAxis: {
      type: 'category', data: data.labels, name: data.axis, nameLocation: 'middle', nameGap: 30,
      nameTextStyle: { color: axisText }, axisLabel: { color: axisText, interval: 0, fontSize: mobile ? 10 : 12 },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value', name: $localize`:@@pubkey.chart-btc:BTC`, min: 0, nameTextStyle: { color: axisText, align: 'left' },
      axisLabel: { color: axisText, formatter: format.compact }, splitLine: splitLine(colors.mutedText),
    },
    series: data.series.map(({ id, label, color, values }) => ({
      id, name: label, type: 'bar', stack: 'exposure', barMaxWidth: 58, color,
      legendHoverLink: false, emphasis: { disabled: true },
      data: values,
    })),
  };
}

export function p2pkChart(
  data: ScatterData, mobile: boolean, showSliders: boolean, format: KeyExposureFormatters, colors: ChartColors,
): EChartsOption {
  const { outputs, keyCounts, axisEnd, buckets } = data;
  const stripTop = 44;
  const mainTop = stripTop + 39;
  const left = showSliders ? 66 : 58;
  const right = showSliders ? 43 : 18;
  const bottom = showSliders ? 70 : 52;
  const axis = {
    type: 'value',
    zlevel: PLOT_ZLEVEL,
    min: 0,
    max: axisEnd,
    minInterval: 1,
    splitNumber: mobile ? 4 : 5,
    axisLine: { show: true, lineStyle: { color: colors.muted } },
    axisTick: { show: false },
    axisLabel: { color: colors.text, hideOverlap: true, formatter: format.count },
  };
  const tooltip = ({ value, marker }: ChartPoint): string => {
    const row = value[2];
    const flags = outputs.flags[row];
    const spent = outputs.spent[row];
    const status = flags & OVERWRITTEN_FLAG
      ? $localize`:@@pubkey.chart-bip30-overwrite:Overwritten by a duplicate coinbase at block ${format.count(spent)} (BIP30)`
      : spent < 0 ? UNSPENT_LABEL : $localize`:@@pubkey.chart-spent-at-block:Spent at block ${format.count(spent)}`;
    return [
      `<b style="margin-left: 2px">${$localize`:@@pubkey.chart-created-at-block:Created at block ${format.count(outputs.created[row])}`}</b>`,
      `${marker} ${format.outputBtc(outputs.value[row])} (${flags & COINBASE_FLAG ? COINBASE_LABEL : OTHER_LABEL})`,
      status,
      `<small>${$localize`:@@pubkey.chart-plotted-outputs-sharing-key:Plotted P2PK outputs sharing this key: ${format.count(keyCounts[outputs.key[row]])}`}</small>`,
    ].join('<br>');
  };

  const sameKey = {
    ...LARGE_SCATTER, name: KEY_LABEL, z: 5, silent: true,
    dimensions: ['created', 'spent'], symbolSize: 3.75, itemStyle: { color: SCATTER_COLORS.key, opacity: 1 }, data: [],
  };
  const selected = {
    type: 'scatter', zlevel: PLOT_ZLEVEL, z: 6, silent: true, symbolSize: 14,
    itemStyle: { color: 'transparent', borderWidth: 2 }, data: [],
  };
  const reference: CustomSeriesOption = {
    id: 'references',
    type: 'custom',
    zlevel: PLOT_ZLEVEL,
    silent: true,
    clip: true,
    // Keep the reference line when the zoom window excludes either endpoint.
    encode: { x: -1, y: -1 },
    itemStyle: { color: colors.muted },
    data: [0],
    renderItem: (_params, api) => {
      const [x1, y1] = api.coord([0, 0]);
      const [x2, y2] = api.coord([outputs.tipHeight, outputs.tipHeight]);
      return { type: 'line', shape: { x1, y1, x2, y2 }, style: { stroke: api.visual('color') as string, lineDash: [4, 4] } };
    },
  };
  const insideZoom = { type: 'inside', filterMode: 'filter', minValueSpan: 1, throttle: 120 };
  // Let slider handles move without redrawing millions of points on every drag event.
  const scatterSlider = { ...zoomSlider(colors), realtime: false, showDataShadow: false };

  return {
    animation: false,
    grid: [
      { top: mainTop, left, right, bottom },
      { top: stripTop, height: 16, left, right },
    ],
    legend: {
      type: mobile ? 'scroll' : 'plain',
      top: 'top',
      selectedMode: false,
      ...legendColors(colors),
    },
    toolbox: {
      itemSize: 0, padding: 0, showTitle: false, iconStyle: { opacity: 0 },
      feature: { dataZoom: {
        xAxisIndex: 0, yAxisIndex: 0,
        brushStyle: { color: color.modifyAlpha(SCATTER_COLORS.other, 0.22), borderColor: SCATTER_COLORS.other, borderWidth: 2 },
      } },
    },
    tooltip: { ...chartTooltip(mobile, colors), trigger: 'item', formatter: tooltip, confine: true },
    xAxis: [
      {
        ...axis,
        name: $localize`:@@pubkey.chart-block-created:Block created`,
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: { color: colors.text },
      },
      { ...axis, gridIndex: 1, show: false },
    ],
    yAxis: [
      {
        ...axis, name: $localize`:@@pubkey.chart-block-spent:Block spent`, nameGap: 8,
        nameTextStyle: { color: colors.text, align: 'left' },
      },
      {
        type: 'value', zlevel: PLOT_ZLEVEL, gridIndex: 1, min: 0, max: 1, name: UNSPENT_LABEL, nameGap: 4,
        nameTextStyle: { color: colors.text, align: 'left' },
        axisLabel: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
      },
    ],
    dataZoom: [
      { ...insideZoom, id: 'x-inside', xAxisIndex: [0, 1] },
      { ...insideZoom, id: 'y-inside', yAxisIndex: 0 },
      ...(showSliders ? [
        { ...scatterSlider, id: 'x-slider', xAxisIndex: [0, 1], height: 18, top: undefined, bottom: 6 },
        { ...scatterSlider, id: 'y-slider', yAxisIndex: 0, width: 16, right: 8 },
      ] : []),
    ],
    series: [
      reference,
      ...buckets.map(({ coinbase, unspent, size, points }, i) => ({
        ...LARGE_SCATTER,
        id: `outputs-${i}`,
        name: coinbase ? COINBASE_LABEL : OTHER_LABEL,
        xAxisIndex: Number(unspent),
        yAxisIndex: Number(unspent),
        z: 3,
        dimensions: ['created', 'spent', 'row'],
        encode: { x: 'created', y: 'spent' },
        symbolSize: size,
        itemStyle: { color: coinbase ? SCATTER_COLORS.coinbase : SCATTER_COLORS.other, opacity: 0.76 },
        data: points,
      })),
      { ...LARGE_SCATTER, id: 'same-spend', name: SPEND_LABEL, z: 4, silent: true,
        symbol: 'diamond', symbolSize: 10, itemStyle: { color: SCATTER_COLORS.spend, opacity: 1 }, data: [] },
      { ...sameKey, id: 'same-key' },
      { ...sameKey, id: 'unspent-key', xAxisIndex: 1, yAxisIndex: 1 },
      { ...selected, id: 'selected' },
      { ...selected, id: 'unspent-selected', xAxisIndex: 1, yAxisIndex: 1 },
    ],
  };
}

export function p2pkHighlights(data: ScatterData, colors: ChartColors, mobile: boolean, reused: boolean, row: number | null): EChartsOption {
  const selection = scatterSelection(data, row);
  const axisText = { axisLine: { lineStyle: { color: colors.muted } }, axisLabel: { color: colors.text }, nameTextStyle: { color: colors.text } };
  return {
    xAxis: [{ ...axisText, splitLine: splitLine(colors.mutedText) }],
    yAxis: [{ ...axisText, splitLine: splitLine(colors.mutedText) }, { nameTextStyle: axisText.nameTextStyle }],
    tooltip: chartTooltip(mobile, colors),
    legend: {
      ...legendColors(colors),
      data: [
        legendItem(COINBASE_LABEL, SCATTER_COLORS.coinbase),
        legendItem(OTHER_LABEL, SCATTER_COLORS.other),
        ...(row === null ? [] : [legendItem(KEY_LABEL, SCATTER_COLORS.key), legendItem(SPEND_LABEL, SCATTER_COLORS.spend)]),
      ],
    },
    series: [
      { id: 'references', itemStyle: { color: colors.muted } },
      ...data.buckets.map((bucket, i) => ({
        id: `outputs-${i}`, itemStyle: { opacity: reused && !bucket.reused ? 0.14 : 0.76 },
      })),
      { id: 'same-spend', data: selection.spend },
      { id: 'same-key', data: selection.key },
      { id: 'unspent-key', data: selection.unspentKey },
      { id: 'selected', itemStyle: { borderColor: colors.text }, data: selection.selected },
      { id: 'unspent-selected', itemStyle: { borderColor: colors.text }, data: selection.unspentSelected },
    ],
  };
}
