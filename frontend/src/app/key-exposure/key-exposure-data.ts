import { chartColors, keyExposureColors } from '@app/app.constants';
import type { KeyExposureBuckets, KeyExposureCategory, KeyExposureHistory, KeyExposureP2pkOutputs, KeyExposureSummary } from '@interfaces/key-exposure.interface';

const SATOSHIS_PER_BTC = 100_000_000;
export const COINBASE_FLAG = 1;
export const OVERWRITTEN_FLAG = 4;

export const DESIGN_SCRIPTS = [
  { key: 'p2pk', label: $localize`:@@pubkey.p2pk:P2PK`, color: chartColors[2] },
  { key: 'p2ms', label: $localize`:@@pubkey.bare-multisig:Bare multisig`, color: chartColors[30] },
  { key: 'p2tr', label: $localize`:@@pubkey.taproot:Taproot`, color: chartColors[7] },
] as const;

export const REUSED_SCRIPTS = [
  { key: 'p2pkh', label: $localize`:@@pubkey.reused-p2pkh:Reused P2PKH`, color: chartColors[12] },
  { key: 'p2wpkh', label: $localize`:@@pubkey.reused-p2wpkh:Reused P2WPKH`, color: chartColors[24] },
  { key: 'p2sh', label: $localize`:@@pubkey.reused-p2sh:Reused P2SH`, color: chartColors[28] },
  { key: 'p2wsh', label: $localize`:@@pubkey.reused-p2wsh:Reused P2WSH`, color: chartColors[1] },
] as const;

export const BROADCAST_SCRIPTS = [
  { key: 'p2pkh', label: $localize`:@@pubkey.p2pkh:P2PKH`, color: chartColors[5] },
  { key: 'p2wpkh', label: $localize`:@@pubkey.p2wpkh:P2WPKH`, color: chartColors[10] },
  { key: 'p2sh', label: $localize`:@@pubkey.p2sh:P2SH`, color: chartColors[14] },
  { key: 'p2wsh', label: $localize`:@@pubkey.p2wsh:P2WSH`, color: chartColors[26] },
] as const;

export const CATEGORIES = [...DESIGN_SCRIPTS, ...REUSED_SCRIPTS];

export const MINIMUM_VALUES = [
  { value: 0, label: $localize`:@@pubkey.minimum-all:All` },
  { value: 1_000_000, label: $localize`:@@pubkey.minimum-0-01:≥ 0.01 BTC` },
  { value: 100_000_000, label: $localize`:@@pubkey.minimum-1:≥ 1 BTC` },
  { value: 1_000_000_000, label: $localize`:@@pubkey.minimum-10:≥ 10 BTC` },
];

export function linkedOutputIndex(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }
  const index = Number(value);
  return Number.isSafeInteger(index) ? index : null;
}

export const EXPOSURE_WINDOWS = [
  { span: '1m', months: 1, label: $localize`:@@pubkey.window-1m:1M` },
  { span: '3m', months: 3, label: $localize`:@@pubkey.window-3m:3M` },
  { span: '6m', months: 6, label: $localize`:@@pubkey.window-6m:6M` },
  { span: '1y', months: 12, label: $localize`:@@pubkey.window-1y:1Y` },
  { span: '2y', months: 24, label: $localize`:@@pubkey.window-2y:2Y` },
  { span: '3y', months: 36, label: $localize`:@@pubkey.window-3y:3Y` },
  { span: 'all', months: 0, label: $localize`:@@pubkey.window-all:ALL` },
];

export type ExposureUnit = 'btc' | 'percent';

export function exposureValue(value: number, utxoValue: number, unit: ExposureUnit): number | null {
  if (unit === 'btc') {
    return value / SATOSHIS_PER_BTC;
  }
  return utxoValue ? value / utxoValue : null;
}

export interface KeyExposureFormatters {
  amount(sats: number): string;
  count(value: number): string;
  percent(sats: number, supply: number): string;
  compact(value: number): string;
  value(value: number | null, unit: ExposureUnit): string;
  btcNumber(sats: number): string;
  btcAmount(sats: number): string;
  outputBtc(sats: number): string;
}

export function keyExposureFormatters(locale: string): KeyExposureFormatters {
  const preciseAmount = new Intl.NumberFormat(locale, { maximumFractionDigits: 8 });
  const wholeAmount = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: true });
  const smallAmount = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const tableAmount = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const summaryPercent = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const count = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 4 });
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const formatValue = (value: number | null, unit: ExposureUnit): string => {
    if (value === null) {
      return '—';
    }
    return unit === 'btc' ? $localize`:@@pubkey.value-btc:${preciseAmount.format(value)} BTC` : percent.format(value);
  };
  const amount = (sats: number): string => {
    const btc = sats / SATOSHIS_PER_BTC;
    return (btc >= 1000 ? wholeAmount : smallAmount).format(btc);
  };
  return {
    amount,
    count: count.format,
    percent: (sats: number, supply: number): string => {
      if (!supply) {
        return '—';
      }
      const share = sats / supply;
      return share > 0 && share < 0.000001
        ? $localize`:@@pubkey.share-below-precision:<${percent.format(0.000001)}`
        : share > 0 && share < 0.0001 ? percent.format(share) : summaryPercent.format(share);
    },
    compact: compact.format,
    value: formatValue,
    btcNumber: (sats: number): string => sats < SATOSHIS_PER_BTC ? preciseAmount.format(sats / SATOSHIS_PER_BTC) : amount(sats),
    btcAmount: (sats: number): string => sats > 0 && sats < 0.005 * SATOSHIS_PER_BTC
      ? `<${tableAmount.format(0.01)}` : tableAmount.format(sats / SATOSHIS_PER_BTC),
    outputBtc: (sats: number): string => formatValue(sats / SATOSHIS_PER_BTC, 'btc'),
  };
}

export interface BreakdownAmount {
  label: string;
  color: string;
  value: number;
  outputs: number;
}

interface SummaryGroup extends BreakdownAmount {
  exposed: boolean;
  definition: string;
  rows: BreakdownAmount[];
}

const SCRIPT_GROUPS = [
  {
    label: $localize`:@@pubkey.keys-in-output-group:Exposed by design`,
    definition: $localize`:@@pubkey.design-definition:The output contains the public key or keys from the start.`,
    color: keyExposureColors.design,
    scripts: DESIGN_SCRIPTS,
    source: 'exposed',
  },
  {
    label: $localize`:@@pubkey.reused-addresses-group:Exposed by address reuse`,
    definition: $localize`:@@pubkey.reuse-definition:A previous spend revealed the key, sometimes through a different script type.`,
    color: keyExposureColors.reuse,
    scripts: REUSED_SCRIPTS,
    source: 'exposed',
  },
  {
    label: $localize`:@@pubkey.hidden-until-spent:Exposed when broadcast`,
    definition: $localize`:@@pubkey.hidden-definition:A spending transaction reveals the script or key as soon as it is broadcast, including while it waits in the mempool.`,
    color: keyExposureColors.broadcast,
    scripts: BROADCAST_SCRIPTS,
    source: 'hidden',
  },
] as const;

export function summaryGroups(summary: KeyExposureSummary, neutralColor: string): SummaryGroup[] {
  const amountsBySource = {
    exposed: new Map(summary.categories.map(category => [category.key, category])),
    hidden: new Map<KeyExposureCategory, { value: number; outputs: number }>(summary.hidden?.map(category => [category.key, category])),
  };
  const groups = SCRIPT_GROUPS.map(({ label, definition, color, scripts, source }) => {
    const amounts = amountsBySource[source];
    const rows = scripts.map(({ key, label, color }) => ({
      label, color, value: amounts.get(key)?.value ?? 0, outputs: amounts.get(key)?.outputs ?? 0,
    }));
    return {
      label, definition, color, rows, exposed: source === 'exposed',
      value: rows.reduce((total, row) => total + row.value, 0),
      outputs: rows.reduce((total, row) => total + row.outputs, 0),
    };
  });
  return [
    ...groups,
    {
      exposed: false,
      label: $localize`:@@pubkey.post-quantum-locks:Post-quantum locks`,
      definition: $localize`:@@pubkey.post-quantum-definition:These locks are designed to resist quantum attacks even when their keys are known.`,
      color: keyExposureColors['post-quantum'], value: summary.postQuantumValue ?? 0, outputs: summary.postQuantumOutputs ?? 0, rows: [],
    },
    {
      exposed: false,
      label: $localize`:@@pubkey.unclassified:Unclassified`,
      definition: $localize`:@@pubkey.unclassified-definition:These outputs use script types the dashboard does not analyse.`,
      color: neutralColor, value: summary.otherValue ?? 0, outputs: summary.otherOutputs ?? 0, rows: [],
    },
  ];
}

export interface BucketData {
  labels: string[];
  axis: string;
  fundedValue?: number;
  series: { id: string; label: string; color: string; values: number[]; counts: number[] }[];
  countLabel: (count: string) => string;
}

function bucketSeries<Count extends 'outputs' | 'scripts'>(data: KeyExposureBuckets<Count>, count: Count): BucketData['series'] {
  return CATEGORIES.map(({ key, label, color }) => ({
    id: key, label, color, values: data.exposed[key].value.map(value => value / SATOSHIS_PER_BTC), counts: data.exposed[key][count],
  }));
}

export function dormancyData(summary: KeyExposureSummary, bySpend: boolean): BucketData | null {
  const { dormancy } = summary;
  if (!dormancy) {
    return null;
  }
  const labels = { lt1y: $localize`:@@pubkey.under-1-year:Under 1`, '1to5y': $localize`:@@pubkey.1-to-5-years:1–5`, '5to10y': $localize`:@@pubkey.5-to-10-years:5–10`, ge10y: $localize`:@@pubkey.10-or-more-years:10+` };
  const split = bySpend ? dormancy.spendBy : undefined;
  let fundedValue: number | undefined;
  if (split) {
    const funded = Object.values(split.funded.exposed);
    fundedValue = funded.flatMap(bucket => bucket.value).reduce((total, value) => total + value, 0);
  }
  return {
    labels: dormancy.buckets.map(bucket => labels[bucket]),
    axis: split
      ? $localize`:key-exposure.spend-dormancy-axis:Years since last spend`
      : $localize`:@@pubkey.activity-dormancy-axis:Years since last activity`,
    fundedValue,
    series: bucketSeries(split?.signed ?? dormancy, 'outputs'),
    countLabel: count => $localize`:@@pubkey.output-count:${count} outputs`,
  };
}

export function perScriptData(summary: KeyExposureSummary, format: KeyExposureFormatters): BucketData | null {
  const { perScript } = summary;
  if (!perScript) {
    return null;
  }
  const bounds = perScript.bounds.map(format.amount);
  const last = bounds.length - 1;
  const labels = bounds.map((bound, i) => {
    if (i === 0) {
      return $localize`:@@pubkey.balance-under:Under ${bounds[1]}`;
    }
    return i === last ? $localize`:@@pubkey.balance-at-least:${bound}+` : $localize`:@@pubkey.balance-range:${bound}–${bounds[i + 1]}`;
  });
  return {
    labels,
    axis: $localize`:@@pubkey.address-balance-axis:Unspent BTC per address`,
    series: bucketSeries(perScript, 'scripts'),
    countLabel: count => $localize`:@@pubkey.address-count:${count} addresses`,
  };
}

export function exposureSamples(exposure: KeyExposureHistory, months: number): number[] {
  if (!exposure.timestamp.length) {
    return [];
  }
  const tip = new Date(exposure.timestamp[exposure.timestamp.length - 1] * 1000);
  // Clamp the day when the target month is shorter.
  const day = tip.getUTCDate();
  tip.setUTCDate(1);
  tip.setUTCMonth(tip.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(tip.getUTCFullYear(), tip.getUTCMonth() + 1, 0)).getUTCDate();
  tip.setUTCDate(Math.min(day, lastDay));
  return exposure.timestamp.map((_, i) => i)
    .filter(i => !months || exposure.timestamp[i] * 1000 >= tip.getTime())
    .sort((a, b) => exposure.timestamp[a] - exposure.timestamp[b] || a - b);
}

export function exposureSeries(exposure: KeyExposureHistory, values: number[] | undefined, samples: number[], unit: ExposureUnit): [number, number | null][] {
  return values ? samples.map(i => [exposure.timestamp[i] * 1000, exposureValue(values[i], exposure.utxoValue[i], unit)]) : [];
}

export type ScatterPoint = [created: number, y: number, row: number];

interface ScatterBucket {
  coinbase: boolean;
  reused: boolean;
  unspent: boolean;
  size: number;
  points: Float64Array;
}

export interface ScatterData {
  outputs: KeyExposureP2pkOutputs;
  axisEnd: number;
  keyCounts: Uint32Array;
  buckets: ScatterBucket[];
  plotted: number;
  historicalTotal: number;
}

export function scatterData(outputs: KeyExposureP2pkOutputs): ScatterData {
  const targetTick = Math.max(1, Math.ceil(outputs.tipHeight / 4));
  const magnitude = 10 ** Math.floor(Math.log10(targetTick));
  const tick = Math.ceil([1, 2, 2.5, 5, 10].find(scale => scale * magnitude >= targetTick) * magnitude);
  const axisEnd = Math.max(tick, Math.ceil(outputs.tipHeight / tick) * tick);

  // Key IDs are allocated consecutively across the full set of outputs.
  const keyCounts = new Uint32Array(outputs.total);
  for (let row = 0; row < outputs.returned; row++) {
    if (outputs.created[row] > 0) {
      keyCounts[outputs.key[row]]++;
    }
  }

  const sizes = 7;
  const bucketIds = new Uint8Array(outputs.returned);
  const counts = new Uint32Array(sizes * 8);
  for (let row = 0; row < outputs.returned; row++) {
    if (outputs.created[row] === 0) {
      continue;
    }
    const size = Math.min(sizes - 1, Math.round(Math.log10(1 + outputs.value[row] / 1_000_000)));
    const id = size * 8 + Number(outputs.spent[row] < 0) * 4 + (outputs.flags[row] & COINBASE_FLAG) * 2 + Number(keyCounts[outputs.key[row]] > 1);
    bucketIds[row] = id;
    counts[id]++;
  }

  const buckets = Array.from(counts, (count, id): ScatterBucket => ({
    coinbase: Boolean(id & 2),
    reused: Boolean(id & 1),
    unspent: Boolean(id & 4),
    // ECharts draws symbols under 4 px with fillRect, bypassing path construction.
    size: 2 + Math.floor(id / 8) / 4,
    points: new Float64Array(count * 3),
  }));
  const offsets = new Uint32Array(buckets.length);
  for (let row = 0; row < outputs.returned; row++) {
    if (outputs.created[row] === 0) {
      continue;
    }
    const id = bucketIds[row];
    const { points } = buckets[id];
    const offset = offsets[id];
    points[offset] = outputs.created[row];
    points[offset + 1] = outputs.spent[row] < 0 ? 0.5 : outputs.spent[row];
    points[offset + 2] = row;
    offsets[id] += 3;
  }

  const populated = buckets.filter(bucket => bucket.points.length);
  return {
    outputs, axisEnd, keyCounts, buckets: populated,
    plotted: counts.reduce((total, count) => total + count, 0),
    // The scan's historical total includes the unspendable genesis output.
    historicalTotal: Math.max(0, outputs.total - 1),
  };
}

export function scatterSelection(data: ScatterData, row: number | null): {
  key: Float64Array; unspentKey: Float64Array; spend: ScatterPoint[]; selected: ScatterPoint[]; unspentSelected: ScatterPoint[];
} {
  if (row === null) {
    return { key: new Float64Array(0), unspentKey: new Float64Array(0), spend: [], selected: [], unspentSelected: [] };
  }
  const { outputs } = data;
  const point = (i: number): ScatterPoint => [outputs.created[i], outputs.spent[i] < 0 ? 0.5 : outputs.spent[i], i];
  const selectedKey = outputs.key[row];
  const key = new Float64Array(data.keyCounts[selectedKey] * 2);
  let keyOffset = 0;
  let unspentOffset = key.length;
  const spend: ScatterPoint[] = [];
  const spendingTx = outputs.flags[row] & OVERWRITTEN_FLAG ? -1 : outputs.spendTx[row];
  for (let i = 0; i < outputs.returned; i++) {
    if (outputs.created[i] === 0) {
      continue;
    }
    if (outputs.key[i] === selectedKey) {
      // Fill from both ends to keep spent and unspent coordinates in separate views.
      if (outputs.spent[i] < 0) {
        key[--unspentOffset] = 0.5;
        key[--unspentOffset] = outputs.created[i];
      } else {
        key[keyOffset++] = outputs.created[i];
        key[keyOffset++] = outputs.spent[i];
      }
    }
    if (spendingTx >= 0 && outputs.spendTx[i] === spendingTx && !(outputs.flags[i] & OVERWRITTEN_FLAG)) {
      spend.push(point(i));
    }
  }
  return {
    key: key.subarray(0, keyOffset), unspentKey: key.subarray(unspentOffset), spend,
    selected: outputs.created[row] !== 0 && outputs.spent[row] >= 0 ? [point(row)] : [],
    unspentSelected: outputs.created[row] !== 0 && outputs.spent[row] < 0 ? [point(row)] : [],
  };
}

export function shortenPubkey(key: string): string {
  return key.slice(0, 12) + '…' + key.slice(-8);
}
