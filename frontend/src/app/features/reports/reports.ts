import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideRefreshCw } from '@ng-icons/lucide';
import { Subscription } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { DailyReport } from '../../core/models';
import { errorMessage } from '../../core/error';
import { formatCurrency, formatDate, formatDuration, normalizePlate } from '../../core/format';
import { t } from '../../core/i18n';
import { EmptyState } from '../../shared/empty-state';
import { MetricStrip, Metric } from '../../shared/metric-strip';
import { PageHeader } from '../../shared/page-header';

const DEFAULT_RANGE_DAYS = 7;
const MAX_RANGE_DAYS = 90;
const DAY_MS = 86_400_000;
/** Keeps a day with very little revenue visible next to a large one. */
const MIN_BAR_PERCENT = 2;

interface ReportFilters {
  from: string;
  to: string;
  licensePlate: string;
}

interface ValidationError {
  key: 'reports.dateRequired' | 'reports.dateError' | 'reports.rangeError';
  from: boolean;
  to: boolean;
}

/** Local calendar date as YYYY-MM-DD (toISOString would shift it to UTC). */
function toDateInput(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function defaultFilters(): ReportFilters {
  const today = new Date();
  const start = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - (DEFAULT_RANGE_DAYS - 1),
  );
  return { from: toDateInput(start), to: toDateInput(today), licensePlate: '' };
}

function isDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function utcTime(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

function nextDay(day: string): string {
  return new Date(utcTime(day) + DAY_MS).toISOString().slice(0, 10);
}

/** A bare YYYY-MM-DD is parsed as UTC, which shows the previous day west of Greenwich. */
function formatDay(day: string): string {
  return formatDate(`${day}T00:00:00`);
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

function csvNumber(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

/** Quotes a field only when it holds the separator, a quote or a line break. */
function csvField(value: string | number): string {
  const text = String(value);
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

@Component({
  selector: 'app-reports',
  imports: [FormsModule, NgIcon, EmptyState, MetricStrip, PageHeader],
  providers: [provideIcons({ lucideRefreshCw })],
  templateUrl: './reports.html',
})
export class ReportsPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;
  /** Filters behind the data on screen; refresh, retry and export use these. */
  private applied = defaultFilters();

  protected from = this.applied.from;
  protected to = this.applied.to;
  protected plate = '';
  protected readonly rows = signal<DailyReport[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly invalid = signal<ValidationError | null>(null);

  protected readonly fmt = { formatCurrency, formatDay, formatDuration };
  protected readonly t = t;

  /** Skeletons only when there is nothing to keep on screen; a refresh keeps the current data. */
  protected readonly pending = computed(() => this.loading() && this.rows().length === 0);

  protected readonly totals = computed(() => {
    let checkouts = 0;
    let revenue = 0;
    let minutes = 0;
    for (const row of this.rows()) {
      checkouts += row.spotsPerDay;
      revenue += row.amount;
      minutes += row.averageMinutes * row.spotsPerDay;
    }
    return {
      checkouts,
      revenue: roundCents(revenue),
      avgMinutes: checkouts ? roundCents(minutes / checkouts) : null,
    };
  });

  protected readonly metrics = computed<Metric[]>(() => {
    const { checkouts, revenue, avgMinutes } = this.totals();
    return [
      { label: t('metric.revenuePeriod'), value: formatCurrency(revenue) },
      { label: t('metric.checkoutsPeriod'), value: String(checkouts) },
      {
        label: t('metric.avgTicket'),
        value: checkouts ? formatCurrency(revenue / checkouts) : '—',
      },
      {
        label: t('metric.avgStayPeriod'),
        value: avgMinutes === null ? '—' : formatDuration(avgMinutes),
      },
    ];
  });

  protected readonly bars = computed(() => {
    const rows = this.rows();
    const max = Math.max(0, ...rows.map((row) => row.amount));
    return rows.map((row) => ({
      date: row.date,
      height: row.amount > 0 ? Math.max(MIN_BAR_PERCENT, (row.amount / max) * 100) : 0,
      label: t('reports.barLabel', {
        date: formatDay(row.date),
        amount: formatCurrency(row.amount),
        count: row.spotsPerDay,
      }),
    }));
  });

  protected readonly chartSummary = computed(() => {
    const rows = this.rows();
    if (rows.length === 0) {
      return '';
    }
    const peak = rows.reduce((best, row) => (row.amount > best.amount ? row : best));
    return t('reports.chartSummary', {
      from: formatDay(rows[0].date),
      to: formatDay(rows[rows.length - 1].date),
      total: formatCurrency(this.totals().revenue),
      peakDate: formatDay(peak.date),
      peak: formatCurrency(peak.amount),
    });
  });

  protected readonly canExport = computed(
    () => !this.loading() && !this.error() && this.totals().checkouts > 0,
  );

  ngOnInit(): void {
    this.load(this.applied);
  }

  protected submit(): void {
    const invalid = this.validate();
    this.invalid.set(invalid);
    if (invalid) {
      return;
    }
    this.load({ from: this.from, to: this.to, licensePlate: normalizePlate(this.plate) });
  }

  protected reset(): void {
    const filters = defaultFilters();
    this.from = filters.from;
    this.to = filters.to;
    this.plate = filters.licensePlate;
    this.invalid.set(null);
    this.load(filters);
  }

  protected refresh(): void {
    this.load(this.applied);
  }

  protected exportCsv(): void {
    if (!this.canExport()) {
      return;
    }
    const header = [
      t('reports.csvDate'),
      t('reports.csvMovements'),
      t('reports.csvAvgMinutes'),
      t('reports.csvAmount'),
    ];
    const lines = this.rows().map((row) => [
      row.date,
      row.spotsPerDay,
      csvNumber(row.averageMinutes),
      csvNumber(row.amount),
    ]);
    const content = [header, ...lines].map((line) => line.map(csvField).join(';')).join('\r\n');
    const url = URL.createObjectURL(
      new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `report_${this.applied.from}_${this.applied.to}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Revoking in the same tick can abort the download before the browser has read the blob.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private validate(): ValidationError | null {
    const hasFrom = isDay(this.from);
    const hasTo = isDay(this.to);
    if (!hasFrom || !hasTo) {
      return { key: 'reports.dateRequired', from: !hasFrom, to: !hasTo };
    }
    if (this.from > this.to) {
      return { key: 'reports.dateError', from: true, to: true };
    }
    // Both ends are inclusive, so 90 days means a difference of at most 89.
    if ((utcTime(this.to) - utcTime(this.from)) / DAY_MS >= MAX_RANGE_DAYS) {
      return { key: 'reports.rangeError', from: true, to: true };
    }
    return null;
  }

  private load(filters: ReportFilters): void {
    const { from, to, licensePlate } = this.applied;
    if (filters.from !== from || filters.to !== to || filters.licensePlate !== licensePlate) {
      this.rows.set([]);
    }
    this.applied = filters;
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api
      .getDailyReport({
        licensePlate: filters.licensePlate || undefined,
        from: `${filters.from}T00:00:00`,
        // The API end is exclusive; the "to" input is inclusive.
        to: `${nextDay(filters.to)}T00:00:00`,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows);
          this.loading.set(false);
        },
        error: (error) => {
          this.rows.set([]);
          this.error.set(errorMessage(error));
          this.loading.set(false);
        },
      });
  }
}
