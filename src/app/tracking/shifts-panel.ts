import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin, of } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import type { Page } from '../gis/zones-api';
import { RouteMap } from '../gis/route-map';

interface Shift {
  id: string;
  visitorName: string;
  startedAt: string;
  endedAt: string | null;
}

interface Sample { latitude: number; longitude: number; recordedAt: string; accuracy: number | null }

@Component({
  selector: 'app-shifts-panel',
  imports: [DatePipe, DecimalPipe, RouteMap],
  templateUrl: './shifts-panel.html',
  styleUrl: './shifts-panel.css',
})
export class ShiftsPanel implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly page = signal<Page<Shift> | null>(null);
  protected readonly active = signal<Shift | null>(null);
  protected readonly samples = signal<Sample[] | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  private readonly deviceKey = 'visitor-tracking-browser-device';

  ngOnInit(): void { this.load(); }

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
      let device = sessionStorage.getItem(this.deviceKey);
      if (!device) {
        device = crypto.randomUUID();
        sessionStorage.setItem(this.deviceKey, device);
      }
      this.run(this.auth.request('POST', '/tracking/locations', {
        latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy,
        speed: position.coords.speed, heading: position.coords.heading, altitude: position.coords.altitude,
        timestamp: new Date(position.timestamp).toISOString(), deviceId: device, sequenceNumber: Math.floor(position.timestamp),
      }), () => this.message.set('موقعیت ثبت شد.'));
    }, () => {
      if (this.destroyRef.destroyed) return;
      this.busy.set(false);
      this.error.set('موقعیت دستگاه دریافت نشد.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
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
