import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { MapComponent } from '../components/map/map';
import type { Page } from '../gis/zones-api';
import { RouteMap, RoutePoint } from '../gis/route-map';

interface Group {
  key: string;
  planned: number;
  completed: number;
  failed: number;
  averageMinutes: number | null;
  completionPercent: number;
}

interface Dashboard {
  visitors: number;
  online: number;
  offline: number;
  activeShifts: number;
  customers: number;
  zones: number;
  today: Group;
  daily: Group[];
  teams: Group[];
  visitorPerformance: Group[];
  supervisorPerformance: Group[];
  zonePerformance: Group[];
  coverage: { name: string; customers: number }[];
  recent: { id: string; title: string; createdAt: string }[];
}

interface VisitRow {
  id: string;
  date: string;
  visitorName: string;
  customerName: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  notes: string | null;
}
interface CustomerRow {
  id: string;
  name: string;
  completedVisits: number;
  lastVisitAt: string | null;
  latitude: number | null;
  longitude: number | null;
}

@Component({
  selector: 'app-reports-panel',
  imports: [DatePipe, DecimalPipe, FormsModule, MapComponent, RouteMap],
  templateUrl: './reports-panel.html',
  styleUrl: './reports-panel.css',
})
export class ReportsPanel implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly dashboard = signal<Dashboard | null>(null);
  protected readonly report = signal<Page<VisitRow> | null>(null);
  protected readonly customerReport = signal<Page<CustomerRow> | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly today = new Date().toLocaleDateString('sv-SE');
  protected filters = {
    from: this.today, to: this.today, teamId: '', visitorId: '', supervisorId: '', zoneId: '', customerId: '', status: '',
  };
  protected page = 1;
  protected customerPage = 1;
  protected visited = '';
  protected showCoverage = false;
  protected points: RoutePoint[] = [];
  protected showMap = false;
  protected readonly statuses: Record<string, string> = {
    Pending: 'در انتظار', InProgress: 'در حال انجام', Completed: 'انجام‌شده',
    Failed: 'ناموفق', Cancelled: 'لغوشده', Skipped: 'ردشده',
  };
  protected readonly dimensions = [
    { key: 'teams', label: 'عملکرد تیم‌ها' },
    { key: 'visitorPerformance', label: 'عملکرد ویزیتورها' },
    { key: 'supervisorPerformance', label: 'عملکرد سرپرستان' },
    { key: 'zonePerformance', label: 'عملکرد مناطق' },
  ] as const;
  protected dimension: typeof this.dimensions[number]['key'] = 'teams';

  ngOnInit(): void {
    void this.load();
    void firstValueFrom(this.auth.request<Dashboard>('GET', '/dashboard?today=' + this.today))
      .then(data => this.dashboard.set(data), () => this.error.set('دریافت داشبورد انجام نشد.'));
  }

  protected async load(): Promise<void> {
    await this.run(async () => this.report.set(await firstValueFrom(this.auth.request<Page<VisitRow>>(
      'GET', `/reports/visits?${this.query()}&page=${this.page}`,
    ))));
  }

  protected async download(format: 'csv' | 'xlsx'): Promise<void> {
    await this.run(async () => {
      const file = await firstValueFrom(this.auth.download(`/reports/visits/export?${this.query()}&format=${format}`));
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'visits.' + format;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  protected async loadCustomers(): Promise<void> {
    await this.run(async () => {
      const data = await firstValueFrom(this.auth.request<Page<CustomerRow>>(
        'GET', `/reports/customers?${this.query()}&page=${this.customerPage}` +
        (this.visited ? '&visited=' + this.visited : ''),
      ));
      this.customerReport.set(data);
      this.points = data.items.flatMap(row => row.latitude == null || row.longitude == null
        ? [] : [{ latitude: row.latitude, longitude: row.longitude, label: row.name }]);
    });
  }

  private query(): URLSearchParams {
    return new URLSearchParams(Object.entries(this.filters).filter(([, value]) => value.trim()));
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try { await action(); }
    catch { this.error.set('دریافت گزارش انجام نشد. بازهٔ زمانی و فیلترها را بررسی کنید.'); }
    finally { this.busy.set(false); }
  }
}
