import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import type { Polygon } from 'geojson';
import { AuthService } from '../auth/auth.service';
import { Page, ZoneCustomer, ZoneDetail, ZoneSummary, ZonesApi } from './zones-api';
import { ZoneMap } from './zone-map';

@Component({
  selector: 'app-zones-panel',
  imports: [ReactiveFormsModule, DecimalPipe, ZoneMap],
  templateUrl: './zones-panel.html',
  styleUrl: './zones-panel.css',
})
export class ZonesPanel implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ZonesApi);
  private readonly forms = inject(FormBuilder).nonNullable;
  private readonly destroyRef = inject(DestroyRef);
  protected readonly page = signal<Page<ZoneSummary> | null>(null);
  protected readonly detail = signal<ZoneDetail | null>(null);
  protected readonly customers = signal<Page<ZoneCustomer> | null>(null);
  protected readonly boundary = signal<Polygon | null>(null);
  protected readonly editing = signal(false);
  protected readonly confirmDelete = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly filters = this.forms.group({ search: '', active: '', sort: 'code' });
  protected readonly form = this.forms.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    code: ['', [Validators.required, Validators.pattern(/^[a-zA-Z0-9_-]{1,48}$/)]],
    color: ['#3498db', Validators.required],
    isActive: true,
  });

  ngOnInit(): void {
    this.load();
  }

  protected load(page = 1): void {
    const { search, active, sort } = this.filters.getRawValue();
    this.run(this.api.list(page, search, active, sort), (result) => this.page.set(result));
  }

  protected open(id: string): void {
    this.run(this.api.detail(id), (result) => {
      this.show(result);
      this.loadCustomers();
    });
  }

  protected loadCustomers(page = 1): void {
    const detail = this.detail();
    if (detail && this.auth.can('Customers.View'))
      this.run(this.api.customers(detail.zone.id, page), (result) => this.customers.set(result));
  }

  protected add(): void {
    this.detail.set(null);
    this.customers.set(null);
    this.boundary.set(null);
    this.form.reset();
    this.confirmDelete.set(false);
    this.editing.set(true);
    this.error.set('');
    this.message.set('');
  }

  protected cancel(): void {
    const detail = this.detail();
    if (detail) this.show(detail, false);
    else this.add();
    this.editing.set(false);
    this.error.set('');
  }

  protected save(): void {
    const boundary = this.boundary();
    if (!boundary || this.form.invalid) return;
    this.run(this.api.save(this.form.getRawValue(), boundary, this.detail()?.zone.id), (result) => {
      this.show(result);
      this.load();
    }, 'منطقه ذخیره شد.');
  }

  protected remove(): void {
    const detail = this.detail();
    if (!detail || !this.confirmDelete()) return;
    this.run(this.api.delete(detail.zone.id), () => {
      this.add();
      this.editing.set(false);
      this.load();
    }, 'منطقه حذف شد.');
  }

  protected async importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error();
      const collection: unknown = JSON.parse(await file.text());
      if (this.destroyRef.destroyed) return;
      this.run(this.api.import(collection), (result) => {
        this.load();
        this.message.set(`${result.imported} منطقه وارد شد.`);
      });
    } catch {
      this.error.set('فایل GeoJSON معتبر نیست یا بیش از ۲ مگابایت است.');
    }
  }

  protected exportFile(id?: string): void {
    this.run(this.api.export(id), (blob) => {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'zones.geojson';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  private show(result: ZoneDetail, clearCustomers = true): void {
    this.detail.set(result);
    this.boundary.set(result.boundary);
    if (clearCustomers) this.customers.set(null);
    this.confirmDelete.set(false);
    this.editing.set(false);
    const { name, code, color, isActive } = result.zone;
    this.form.setValue({ name, code, color, isActive });
  }

  private run<T>(request: Observable<T>, onSuccess: (result: T) => void, message?: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        this.busy.set(false);
        onSuccess(result);
        if (message) this.message.set(message);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(error instanceof HttpErrorResponse && error.status === 409
          ? error.error?.message?.includes('overlaps')
            ? 'محدوده با منطقه‌ای دیگر همپوشانی دارد.'
            : error.error?.message?.includes('already exists')
              ? 'این کد منطقه قبلاً ثبت شده است.'
              : error.error?.message?.includes("team's zone")
                ? 'ابتدا تخصیص این منطقه به تیم‌ها را بردارید.'
                : 'ابتدا مشتریان وابسته را تعیین تکلیف کنید.'
          : error instanceof HttpErrorResponse && error.status === 400
            ? 'نام، کد و محدودهٔ بسته و معتبر منطقه را بررسی کنید.'
            : 'عملیات انجام نشد. دسترسی و اتصال به سرور را بررسی کنید.');
      },
    });
  }
}
