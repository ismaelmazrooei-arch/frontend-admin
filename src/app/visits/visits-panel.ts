import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import type { Page } from '../gis/zones-api';
import { CustomersApi, CustomerSummary } from '../customers/customers-api';
import { FieldMember, RosterApi } from '../roster/roster-api';
import { RouteMap, RoutePoint } from '../gis/route-map';

interface Stop {
  id: string;
  customerId: string;
  customerName: string;
  status: string;
  latitude: number;
  longitude: number;
  startedAt: string | null;
  endedAt: string | null;
  checkInLatitude: number | null;
  checkInLongitude: number | null;
}

interface Plan {
  id: string;
  visitorId: string;
  visitorName: string;
  date: string;
  approximateDistanceMetres: number;
  stops: Stop[];
}

@Component({
  selector: 'app-visits-panel',
  imports: [DatePipe, DecimalPipe, FormsModule, RouteMap],
  templateUrl: './visits-panel.html',
  styleUrl: './visits-panel.css',
})
export class VisitsPanel implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly roster = inject(RosterApi);
  private readonly customersApi = inject(CustomersApi);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly visitors = signal<FieldMember[]>([]);
  protected readonly customers = signal<CustomerSummary[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly labels: Record<string, string> = {
    Pending: 'در انتظار', InProgress: 'در حال انجام', Completed: 'انجام‌شده',
    Failed: 'ناموفق', Cancelled: 'لغوشده', Skipped: 'ردشده',
  };
  protected from = new Date().toLocaleDateString('sv-SE');
  protected to = this.from;
  protected date = this.from;
  protected page = 1;
  protected total = 0;
  protected visitor = '';
  protected customer = '';
  protected visitorSearch = '';
  protected customerSearch = '';
  protected ordered: { id: string; name: string }[] = [];
  protected editId: string | null = null;
  protected notes = '';
  protected failed = false;
  protected expandedRoute: string | null = null;
  protected plannedPoints: RoutePoint[] = [];
  protected actualPoints: RoutePoint[] = [];
  private dragged = -1;
  private readonly requests = new Map<string, { requestId: string; latitude: number; longitude: number; accuracy: number; timestamp: string }>();

  ngOnInit(): void {
    void this.load();
    if (this.auth.can('Visits.Manage')) void this.loadOptions();
  }

  protected async load(): Promise<void> {
    await this.run(() => this.fetchPlans());
  }

  private async fetchPlans(): Promise<void> {
    const query = new URLSearchParams({ from: this.from, to: this.to, page: String(this.page) });
    const data = await firstValueFrom(this.auth.request<Page<Plan>>('GET', '/visit-plans?' + query));
    this.plans.set(data.items);
    this.total = data.totalCount;
  }

  protected async loadOptions(): Promise<void> {
    try {
      const [visitors, customers] = await Promise.all([
        firstValueFrom(this.roster.members('visitors', { search: this.visitorSearch, active: 'true', teamId: '' }, 1)),
        firstValueFrom(this.customersApi.list({ search: this.customerSearch, active: 'true', categoryId: '', zone: '', sort: 'name' }, 1)),
      ]);
      this.visitors.set(visitors.items);
      this.customers.set(customers.items);
    } catch {
      this.error.set('دریافت ویزیتورها و مشتریان ناموفق بود.');
    }
  }

  protected async week(): Promise<void> {
    const end = new Date(this.from + 'T00:00:00Z');
    end.setUTCDate(end.getUTCDate() + 6);
    this.to = end.toISOString().slice(0, 10);
    this.page = 1;
    await this.load();
  }

  protected addCustomer(): void {
    const customer = this.customers().find(c => c.id === this.customer);
    if (customer && !this.ordered.some(c => c.id === customer.id)) this.ordered.push(customer);
  }

  protected drag(index: number, event: DragEvent): void {
    this.dragged = index;
    event.dataTransfer?.setData('text/plain', String(index));
  }

  protected drop(index: number, event: DragEvent): void {
    event.preventDefault();
    this.move(this.dragged, index);
    this.dragged = -1;
  }

  protected move(from: number, to: number): void {
    if (from < 0 || to < 0 || to >= this.ordered.length || from === to) return;
    const [item] = this.ordered.splice(from, 1);
    this.ordered.splice(to, 0, item);
  }

  protected edit(plan: Plan): void {
    this.editId = plan.id;
    this.visitor = plan.visitorId;
    this.date = plan.date;
    this.ordered = plan.stops.map(stop => ({ id: stop.customerId, name: stop.customerName }));
  }

  protected showRoute(plan: Plan): void {
    if (this.expandedRoute === plan.id) {
      this.expandedRoute = null;
      return;
    }
    this.plannedPoints = plan.stops.map(stop => ({ ...stop, label: stop.customerName }));
    this.actualPoints = plan.stops.filter(stop => stop.startedAt && stop.checkInLatitude != null && stop.checkInLongitude != null)
      .sort((a, b) => Date.parse(a.startedAt!) - Date.parse(b.startedAt!))
      .map(stop => ({ latitude: stop.checkInLatitude!, longitude: stop.checkInLongitude!, label: stop.customerName }));
    this.expandedRoute = plan.id;
  }

  protected reset(): void {
    this.editId = null;
    this.ordered = [];
  }

  protected async save(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.auth.request<Plan>(this.editId ? 'PUT' : 'POST',
        this.editId ? '/visit-plans/' + this.editId : '/visit-plans',
        { visitorId: this.visitor, date: this.date, customerIds: this.ordered.map(c => c.id) }));
      if (this.date < this.from || this.date > this.to) this.from = this.to = this.date;
      this.reset();
      await this.fetchPlans();
    });
  }

  protected async progress(stop: Stop, action: 'check-in' | 'check-out'): Promise<void> {
    const key = stop.id + action;
    await this.run(async () => {
      let payload = this.requests.get(key);
      if (!payload || Date.now() - Date.parse(payload.timestamp) > 90_000) {
        const gps = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 }));
        payload = {
          requestId: crypto.randomUUID(), latitude: gps.coords.latitude, longitude: gps.coords.longitude,
          accuracy: gps.coords.accuracy, timestamp: new Date(gps.timestamp).toISOString(),
        };
        this.requests.set(key, payload);
      }
      await firstValueFrom(this.auth.request<Stop>('POST', '/visits/' + stop.id + '/' + action, {
        ...payload, failed: action === 'check-out' && this.failed, notes: this.notes,
      }));
      this.failed = false;
      this.notes = '';
      this.requests.delete(key);
      await this.fetchPlans();
    }, key);
  }

  protected async dispose(stop: Stop, status: 'Cancelled' | 'Skipped'): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.auth.request('PUT', '/visits/' + stop.id + '/disposition',
        { status: status === 'Cancelled' ? 4 : 5 }));
      await this.fetchPlans();
    });
  }

  private async run(action: () => Promise<void>, requestKey?: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await action();
    } catch (error: unknown) {
      const response = error as { status?: number; error?: { message?: string } };
      if (requestKey && response.status && response.status < 500) this.requests.delete(requestKey);
      this.error.set(response.error?.message ?? 'عملیات ویزیت انجام نشد. مجوز مکان و اتصال را بررسی کنید.');
    } finally {
      this.busy.set(false);
    }
  }
}
