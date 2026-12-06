import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin, of } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import type { Page } from '../gis/zones-api';
import { RouteMap } from '../gis/route-map';
import { FieldMember, RosterApi } from '../roster/roster-api';

interface Shift {
  id: string;
  visitorName: string;
  startedAt: string;
  endedAt: string | null;
}

interface Sample { latitude: number; longitude: number; recordedAt: string; accuracy: number | null }
interface Schedule { id: string; visitorId: string; visitorName: string; startsAt: string; endsAt: string }

@Component({
  selector: 'app-shifts-panel',
  imports: [DatePipe, DecimalPipe, FormsModule, RouteMap],
  templateUrl: './shifts-panel.html',
  styleUrl: './shifts-panel.css',
})
export class ShiftsPanel implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly roster = inject(RosterApi);
  protected readonly page = signal<Page<Shift> | null>(null);
  protected readonly active = signal<Shift | null>(null);
  protected readonly samples = signal<Sample[] | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly gpsOn = signal(false);
  protected readonly schedulePage = signal<Page<Schedule> | null>(null);
  protected readonly staff = signal<FieldMember[]>([]);
  protected scheduleId: string | null = null;
  protected visitor = '';
  protected from = '';
  protected to = '';
  protected visitorSearch = '';
  private readonly deviceKey = 'visitor-tracking-browser-device';
  private watchId?: number;
  private lastGpsSent = 0;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopGps());
  }

  ngOnInit(): void {
    this.load();
    this.loadSchedules();
    if (this.auth.can('Shifts.Manage')) this.loadStaff();
  }

  protected loadSchedules(page = 1): void {
    this.auth.request<Page<Schedule>>('GET', '/shift-schedules?page=' + page).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (data) => this.schedulePage.set(data),
      error: () => this.error.set('دریافت زمان‌بندی شیفت‌ها ناموفق بود.'),
    });
  }

  protected loadStaff(): void {
    this.roster.members('visitors', { teamId: '', active: 'true', search: this.visitorSearch }, 1)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (data) => this.staff.set(data.items),
        error: () => this.error.set('دریافت ویزیتورها ناموفق بود.'),
      });
  }

  protected saveSchedule(): void {
    if (!this.from || !this.to) return;
    this.run(this.auth.request<Schedule>(this.scheduleId ? 'PUT' : 'POST',
      this.scheduleId ? '/shift-schedules/' + this.scheduleId : '/shift-schedules', {
        visitorId: this.visitor, startsAt: new Date(this.from).toISOString(), endsAt: new Date(this.to).toISOString(),
      }), () => {
      this.resetSchedule();
      this.loadSchedules();
    });
  }

  protected editSchedule(row: Schedule): void {
    this.scheduleId = row.id;
    this.visitor = row.visitorId;
    this.from = this.localInput(row.startsAt);
    this.to = this.localInput(row.endsAt);
  }

  protected resetSchedule(): void {
    this.scheduleId = null;
    this.from = this.to = '';
  }

  protected cancelSchedule(row: Schedule): void {
    this.run(this.auth.request<void>('DELETE', '/shift-schedules/' + row.id), () => this.loadSchedules());
  }

  protected future(start: string): boolean {
    return Date.parse(start) > Date.now();
  }

  private localInput(value: string): string {
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }

  protected load(page = 1): void {
    this.run(forkJoin({
      page: this.auth.request<Page<Shift>>('GET', `/shifts?page=${page}`),
      active: this.auth.can('Shifts.Self')
        ? this.auth.request<Page<Shift>>('GET', '/shifts?active=true&pageSize=1') : of(null),
    }), (data) => {
      this.page.set(data.page);
      this.active.set(data.active?.items[0] ?? null);
    });
  }

  protected shift(start: boolean): void {
    if (!start) this.stopGps();
    this.run(this.auth.request<Shift>('POST', start ? '/shifts/start' : '/shifts/end', {}), () => this.load());
  }

  protected history(id: string): void {
    this.run(this.auth.request<Sample[]>('GET', `/shifts/${id}/locations`), (data) => this.samples.set(data));
  }

  protected sendGps(): void {
    if (this.busy() || !this.active()) return;
    this.error.set('');
    if (!navigator.geolocation) {
      this.error.set('دریافت موقعیت دستگاه در دسترس نیست.');
      return;
    }

    this.busy.set(true);
    navigator.geolocation.getCurrentPosition((position) => {
      if (this.destroyRef.destroyed) return;
      this.busy.set(false);
      if (this.active()) this.submitGps(position);
    }, () => {
      if (this.destroyRef.destroyed) return;
      this.busy.set(false);
      this.error.set('موقعیت دستگاه دریافت نشد.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
  }

  protected toggleGps(): void {
    if (this.gpsOn()) {
      this.stopGps();
      return;
    }
    if (!this.active() || !navigator.geolocation) return;
    this.error.set('');
    this.gpsOn.set(true);
    this.watchId = navigator.geolocation.watchPosition((position) => {
      if (!this.gpsOn() || !this.active() || this.busy() || Date.now() - this.lastGpsSent < 10000) return;
      this.submitGps(position);
    }, () => {
      this.stopGps();
      this.error.set('ارسال خودکار متوقف شد. مجوز مکان دستگاه را بررسی کنید.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }

  private stopGps(): void {
    if (this.watchId !== undefined) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = undefined;
    this.gpsOn.set(false);
    this.lastGpsSent = 0;
  }

  private submitGps(position: GeolocationPosition): void {
    let device = sessionStorage.getItem(this.deviceKey);
    if (!device) {
      device = crypto.randomUUID();
      sessionStorage.setItem(this.deviceKey, device);
    }
    this.lastGpsSent = Date.now();
    this.run(this.auth.request('POST', '/tracking/locations', {
      latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy,
      speed: position.coords.speed, heading: position.coords.heading, altitude: position.coords.altitude,
      timestamp: new Date(position.timestamp).toISOString(), deviceId: device, sequenceNumber: Math.floor(position.timestamp),
    }), () => this.message.set('موقعیت ثبت شد.'));
  }

  protected duration(shift: Shift): number {
    return Math.max(0, ((shift.endedAt ? Date.parse(shift.endedAt) : Date.now()) - Date.parse(shift.startedAt)) / 60000);
  }

  private run<T>(request: Observable<T>, success: (value: T) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (value) => { this.busy.set(false); success(value); },
      error: () => { this.busy.set(false); this.error.set('عملیات انجام نشد. شیفت، دقت موقعیت و اتصال را بررسی کنید.'); },
    });
  }
}
