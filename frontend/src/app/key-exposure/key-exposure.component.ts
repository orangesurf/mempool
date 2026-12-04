import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, LOCALE_ID, afterRenderEffect, computed, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import { LegendScrollComponent, ToolboxComponent } from 'echarts/components';
import type { EChartsType } from 'echarts/core';
import { BehaviorSubject, Observable, catchError, distinctUntilChanged, filter, map, of, startWith, switchMap, tap } from 'rxjs';
import { KEY_EXPOSURE_DASHBOARD_NAME } from '@app/app.constants';
import { ApiService } from '@app/services/api.service';
import { SeoService } from '@app/services/seo.service';
import { StateService } from '@app/services/state.service';
import { ThemeService } from '@app/services/theme.service';
import { isMobile } from '@app/shared/common.utils';
import { download } from '@app/shared/graphs.utils';
import { SharedModule } from '@app/shared/shared.module';
import { BreakdownUnit, ChartColors, breakdownChart, bucketChart, exposureChart, p2pkChart, p2pkHighlights } from './key-exposure-charts';
import {
  EXPOSURE_WINDOWS, MINIMUM_VALUES, OVERWRITTEN_FLAG, ExposureUnit, ScatterPoint,
  dormancyData, linkedOutputIndex, perScriptData, keyExposureFormatters, scatterData, shortenPubkey, summaryGroups,
} from './key-exposure-data';

type RequestState<T> =
  | { status: 'loading' }
  | { status: 'error'; scanPending: boolean }
  | { status: 'ready'; data: T };

const LOADING = { status: 'loading' } as const;
const DESCRIPTION = $localize`:@@pubkey.description:See when the spending keys of unspent bitcoin become visible.`;
const KEYWORDS = $localize`:@@pubkey.keywords:public key exposure, exposed public keys, key reuse, address reuse, quantum, quantum exposure, P2PK`;

type ZoomRange = { id: string; start: number; end: number };
const FULL_ZOOM: ZoomRange[] = ['x-inside', 'y-inside'].map(id => ({ id, start: 0, end: 100 }));

function requestState<T>(request: Observable<T>): Observable<RequestState<T>> {
  return request.pipe(
    map((data): RequestState<T> => ({ status: 'ready', data })),
    startWith(LOADING),
    catchError(error => of({ status: 'error', scanPending: error.status === 503 } as const)),
  );
}

@Component({
  selector: 'app-key-exposure',
  templateUrl: './key-exposure.component.html',
  styleUrls: ['./key-exposure.component.scss'],
  imports: [SharedModule, RouterLink, NgTemplateOutlet, NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts: () => import('@app/graphs/echarts').then(({ echarts }) => {
    echarts.use([LegendScrollComponent, ToolboxComponent]);
    return echarts;
  }) })],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KeyExposureComponent {
  private readonly api = inject(ApiService);
  private readonly document = inject(DOCUMENT);
  private readonly themeService = inject(ThemeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly locale = inject(LOCALE_ID);
  private readonly minimum = new BehaviorSubject(100_000_000);
  private readonly outputSelection = new BehaviorSubject<{ index: number; linked: boolean } | null>(null);
  private readonly selection = toSignal(this.outputSelection, { requireSync: true });
  private readonly scatterPanel = viewChild<ElementRef<HTMLElement>>('scatterPanel');
  private zoomHistory = [FULL_ZOOM];

  exposureInstance: EChartsType;
  breakdownInstance: EChartsType;
  dormancyInstance: EChartsType;
  perScriptInstance: EChartsType;
  scatterInstance: EChartsType;
  readonly isBrowser = inject(StateService).isBrowser;
  readonly boxZoomAvailable = this.isBrowser && this.document.defaultView.matchMedia('(hover: hover) and (pointer: fine)').matches;
  readonly boxZoom = signal(this.boxZoomAvailable);
  readonly canZoomBack = signal(false);
  readonly isZoomed = signal(false);
  readonly format = keyExposureFormatters(this.locale);
  readonly windows = EXPOSURE_WINDOWS;
  readonly minimumValues = MINIMUM_VALUES;
  readonly chartInitOptions = { renderer: 'canvas' as const };
  readonly exposureInitOptions = { renderer: 'svg' as const };
  readonly exposureBaseOptions = {};
  readonly title = KEY_EXPOSURE_DASHBOARD_NAME;
  readonly description = DESCRIPTION;
  readonly unit = signal<ExposureUnit>('btc');
  readonly breakdownExposedOnly = signal(false);
  readonly breakdownUnit = signal<BreakdownUnit>('value');
  readonly includeHistoryHidden = signal(false);
  readonly dormancyBySpend = signal(false);
  readonly exposureWindow = toSignal(this.route.fragment.pipe(
    map(fragment => this.windows.find(window => window.span === fragment) ?? this.windows[this.windows.length - 1]),
  ), { requireSync: true });
  readonly highlightReused = signal(false);
  readonly minValue = toSignal(this.minimum, { requireSync: true });
  readonly shortenPubkey = shortenPubkey;

  readonly summary = toSignal(requestState(this.api.getKeyExposureSummary$()), { initialValue: LOADING });
  readonly exposure = toSignal(requestState(this.api.getKeyExposureHistory$()), { initialValue: LOADING });
  readonly scatter = toSignal(this.minimum.pipe(switchMap(value =>
    requestState(this.api.getKeyExposureP2pkOutputs$(value).pipe(map(scatterData)))
  )), { initialValue: LOADING });
  readonly detail = toSignal(this.outputSelection.pipe(switchMap(selection => selection
    ? requestState(this.api.getKeyExposureP2pkOutput$(selection.index)).pipe(tap(detail => {
      if (selection.linked && detail.status === 'ready' && detail.data.value < this.minValue()) {
        this.minimum.next(Math.max(...this.minimumValues.map(option => option.value).filter(value => value <= detail.data.value)));
      }
    }))
    : of(null)
  )), { initialValue: null });

  private readonly selectedRow = computed(() => {
    const scatter = this.scatter();
    const selection = this.selection();
    const row = scatter.status === 'ready' && selection ? scatter.data.outputs.index.indexOf(selection.index) : -1;
    return row < 0 ? null : row;
  });

  private readonly colors = toSignal(this.themeService.themeState$.pipe(
    filter(state => !state.loading),
    map(() => this.readColors()),
  ), { initialValue: this.readColors() });

  private readonly snapshot = computed(() => {
    const summary = this.summary();
    return summary.status === 'ready' ? summary.data : null;
  });
  readonly groups = computed(() => this.snapshot() ? summaryGroups(this.snapshot(), this.colors().muted) : []);
  readonly breakdownGroups = computed(() => this.breakdownExposedOnly() ? this.groups().filter(group => group.exposed) : this.groups());
  readonly breakdownOptions = computed(() => breakdownChart(
    this.breakdownGroups().flatMap(group => group.rows.length ? group.rows : [group]),
    this.breakdownUnit(), this.format, this.colors(),
  ));
  readonly hasSpendDormancy = computed(() => Boolean(this.snapshot()?.dormancy?.spendBy));
  readonly dormancy = computed(() => this.snapshot()
    ? dormancyData(this.snapshot(), this.dormancyBySpend()) : null);
  readonly perScript = computed(() => this.snapshot() ? perScriptData(this.snapshot(), this.format) : null);
  readonly dormancyOptions = computed(() => this.dormancy() ? bucketChart(this.dormancy(), this.mobile, this.format, this.colors()) : null);
  readonly perScriptOptions = computed(() => this.perScript() ? bucketChart(this.perScript(), this.mobile, this.format, this.colors()) : null);

  readonly exposureOptions = computed(() => {
    const exposure = this.exposure();
    return exposure.status === 'ready' ? exposureChart(
      exposure.data, this.unit(), this.exposureWindow(), this.locale, this.mobile, this.format,
      this.includeHistoryHidden(), this.colors(),
    ) : null;
  });

  readonly scatterOptions = computed(() => {
    const scatter = this.scatter();
    return scatter.status === 'ready' ? p2pkChart(scatter.data, this.mobile, this.boxZoomAvailable, this.format, untracked(this.colors)) : null;
  });

  readonly scatterHighlights = computed(() => {
    const scatter = this.scatter();
    return this.scatterOptions() && scatter.status === 'ready'
      ? p2pkHighlights(scatter.data, this.colors(), this.mobile, this.highlightReused(), this.selectedRow())
      : null;
  });

  readonly overwritten = computed(() => {
    const scatter = this.scatter();
    const row = this.selectedRow();
    return scatter.status === 'ready' && row !== null && Boolean(scatter.data.outputs.flags[row] & OVERWRITTEN_FLAG);
  });

  constructor() {
    const seo = inject(SeoService);
    const meta = inject(Meta);
    seo.setTitle(KEY_EXPOSURE_DASHBOARD_NAME);
    seo.setDescription(DESCRIPTION);
    const keywords = meta.addTag({ name: 'keywords', content: KEYWORDS });
    inject(DestroyRef).onDestroy(() => meta.removeTagElement(keywords));
    this.route.queryParamMap.pipe(
      map(params => linkedOutputIndex(params.get('output'))),
      distinctUntilChanged(),
      takeUntilDestroyed(),
    ).subscribe(index => this.outputSelection.next(index === null ? null : { index, linked: true }));
    afterRenderEffect({ write: () => {
      if (this.selection()?.linked && this.detail()?.status !== 'loading' && this.scatter().status !== 'loading') {
        this.scatterPanel()?.nativeElement.scrollIntoView({ block: 'start' });
      }
    } });
  }

  setTimespan(span: string): void {
    this.router.navigate([], { relativeTo: this.route, fragment: span, queryParamsHandling: 'preserve' });
  }

  saveExposure(): void {
    if (!this.exposureInstance) {
      return;
    }
    const bottom = this.exposureOptions().grid.bottom;
    this.exposureInstance.setOption({ grid: { bottom: 32 }, backgroundColor: this.colors().background });
    download(this.exposureInstance.getDataURL({ excludeComponents: ['dataZoom'] }),
      `public-key-exposure-${this.exposureWindow().span}-${Math.round(Date.now() / 1000)}.svg`);
    this.exposureInstance.setOption({ grid: { bottom }, backgroundColor: 'none' });
  }

  saveChart(chart: EChartsType, name: string, type: 'svg' | 'png' = 'svg'): void {
    if (chart) {
      chart.setOption({ backgroundColor: this.colors().background });
      download(chart.getDataURL({ type, pixelRatio: 2, excludeComponents: ['dataZoom', 'toolbox'] }),
        `public-key-exposure-${name}-${Math.round(Date.now() / 1000)}.${type}`);
      chart.setOption({ backgroundColor: 'none' });
    }
  }

  initScatter(chart: EChartsType): void {
    this.scatterInstance = chart;
    this.zoomHistory = [FULL_ZOOM];
    this.canZoomBack.set(false);
    this.isZoomed.set(false);
    // ngx-echarts sets the chart options after emitting chartInit.
    if (this.boxZoom()) {
      queueMicrotask(() => !chart.isDisposed() && this.setBoxZoom(true));
    }
  }

  setBoxZoom(active: boolean): void {
    this.boxZoom.set(active);
    this.scatterInstance?.dispatchAction({ type: 'takeGlobalCursor', key: 'dataZoomSelect', dataZoomSelectActive: active });
  }

  recordZoom(): void {
    const { dataZoom } = this.scatterInstance.getOption() as { dataZoom: ZoomRange[] };
    const ranges = dataZoom.filter(({ id }) => id === 'x-inside' || id === 'y-inside');
    const previous = this.zoomHistory[this.zoomHistory.length - 1];
    if (ranges.some(({ start, end }, i) => start !== previous[i].start || end !== previous[i].end)) {
      this.zoomHistory.push(ranges);
      this.canZoomBack.set(true);
      this.isZoomed.set(ranges.some(({ start, end }) => start !== 0 || end !== 100));
    }
  }

  backZoom(): void {
    if (this.canZoomBack()) {
      this.zoomHistory.pop();
      this.applyZoom();
    }
  }

  resetZoom(): void {
    this.zoomHistory = [FULL_ZOOM];
    this.applyZoom();
  }

  private applyZoom(): void {
    const batch = this.zoomHistory[this.zoomHistory.length - 1].map(({ id, start, end }) => ({ dataZoomId: id, start, end }));
    this.scatterInstance?.dispatchAction({ type: 'dataZoom', batch }, { silent: true });
    this.canZoomBack.set(this.zoomHistory.length > 1);
    this.isZoomed.set(batch.some(({ start, end }) => start !== 0 || end !== 100));
  }

  setMinimum(value: number): void {
    if (value !== this.minValue()) {
      this.clearSelection();
      this.minimum.next(value);
    }
  }

  selectPoint(event: { seriesType?: string; value?: unknown }): void {
    const scatter = this.scatter();
    if (event.seriesType !== 'scatter' || scatter.status !== 'ready') {
      return;
    }
    const row = (event.value as ScatterPoint | undefined)?.[2];
    if (row !== undefined && scatter.data.outputs.created[row] > 0 && this.selectedRow() !== row) {
      this.outputSelection.next({ index: scatter.data.outputs.index[row], linked: false });
    }
  }

  clearSelection(): void {
    this.outputSelection.next(null);
  }

  private readColors(): ChartColors {
    const style = this.isBrowser ? this.document.defaultView.getComputedStyle(this.document.documentElement) : null;
    const getColor = (name: string): string => style?.getPropertyValue(name).trim() || `var(${name})`;
    return {
      background: getColor('--active-bg'),
      surface: getColor('--bg'),
      muted: getColor('--grey'),
      tooltip: getColor('--box-bg'),
      text: getColor('--fg'),
      mutedText: getColor('--transparent-fg'),
      border: getColor('--border-subtle'),
    };
  }

  private get mobile(): boolean {
    return this.isBrowser && isMobile();
  }
}
