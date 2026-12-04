import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, forkJoin } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import type { Page } from '../gis/zones-api';
import { CustomerLocationPicker } from './customer-location-picker';
import { CustomerVisitor } from './customer-visitor';
import { CustomerCategory, CustomerDetail, CustomerPosition, CustomerSummary, CustomersApi } from './customers-api';

@Component({
  selector: 'app-customers-panel',
  imports: [ReactiveFormsModule, CustomerLocationPicker, CustomerVisitor],
  templateUrl: './customers-panel.html',
  styleUrl: './customers-panel.css',
})
export class CustomersPanel implements OnInit {
  readonly initialPosition = input<CustomerPosition | null>(null);
  protected readonly auth = inject(AuthService);
  private readonly api = inject(CustomersApi);
  private readonly forms = inject(FormBuilder).nonNullable;
  private readonly destroyRef = inject(DestroyRef);
  protected readonly page = signal<Page<CustomerSummary> | null>(null);
  protected readonly categories = signal<CustomerCategory[]>([]);
  protected readonly zones = signal<CustomerCategory[]>([]);
  protected readonly selected = signal<CustomerDetail | null>(null);
  protected readonly editing = signal(false);
  protected readonly confirmDelete = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly categoryId = signal('');
  protected readonly categoryName = this.forms.control('', [Validators.required, Validators.maxLength(100)]);
  protected readonly filters = this.forms.group({ search: '', active: '', categoryId: '', zone: '', sort: 'code' });
  protected readonly form = this.forms.group({
    customerCode: ['', [Validators.required, Validators.pattern(/^[a-zA-Z0-9_-]{1,48}$/)]],
    firstName: ['', Validators.maxLength(80)],
    lastName: ['', Validators.maxLength(80)],
    businessName: ['', Validators.maxLength(200)],
    mobile: ['', Validators.maxLength(20)],
    phone: ['', Validators.maxLength(20)],
    address: ['', Validators.maxLength(500)],
    postalCode: ['', Validators.maxLength(20)],
    categoryId: '',
    description: ['', Validators.maxLength(1000)],
    latitude: this.forms.control<number | null>(null, [Validators.required, Validators.min(-90), Validators.max(90)]),
    longitude: this.forms.control<number | null>(null, [Validators.required, Validators.min(-180), Validators.max(180)]),
    isActive: true,
  });
  private readonly fields = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  protected readonly position = computed<CustomerPosition | null>(() => {
    const { latitude, longitude } = this.fields();
    return typeof latitude === 'number' && typeof longitude === 'number' &&
      Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
      ? { latitude, longitude } : null;
  });

  ngOnInit(): void {
    const position = this.initialPosition();
    if (position && this.auth.can('Customers.Create')) this.add(position);
    this.refresh();
  }

  protected load(page = 1): void {
    this.run(this.api.list(this.filters.getRawValue(), page), (data) => this.page.set(data));
  }

  protected open(id: string): void {
    this.run(this.api.details(id), (data) => this.show(data));
  }

  protected add(position?: CustomerPosition): void {
    this.reset();
    if (position) this.setPosition(position);
    this.editing.set(true);
    this.error.set('');
    this.message.set('');
  }

  protected setPosition(position: CustomerPosition): void {
    this.form.patchValue(position);
  }

  protected cancel(): void {
    const customer = this.selected();
    if (customer) this.show(customer);
    else this.reset();
  }

  protected save(): void {
    const position = this.position();
    if (!position || this.form.invalid) return;
    const values = this.form.getRawValue();
    this.run(this.api.save({
      ...values, ...position,
      mobile: values.mobile.trim() || null,
      phone: values.phone.trim() || null,
      categoryId: values.categoryId || null,
    }, this.selected()?.customer.id), (data) => {
      this.show(data);
      this.refresh('مشتری ذخیره شد.');
    });
  }

  protected remove(): void {
    const customer = this.selected();
    if (!customer || !this.confirmDelete()) return;
    this.run(this.api.delete(customer.customer.id), () => {
      this.reset();
      this.refresh('مشتری حذف شد.');
    });
  }

  protected editCategory(id: string): void {
    this.categoryId.set(id);
    this.categoryName.setValue(this.categories().find((item) => item.id === id)?.name ?? '');
  }

  protected saveCategory(): void {
    if (this.categoryName.invalid) return;
    this.run(this.api.saveCategory(this.categoryName.value, this.categoryId() || undefined), () => {
      this.editCategory('');
      this.refresh('دسته‌بندی ذخیره شد.');
    });
  }

  protected importFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 1_000_000) {
      this.error.set('حجم فایل CSV باید کمتر از ۱ مگابایت باشد.');
      return;
    }
    this.run(this.api.import(file), (data) => this.refresh(`${data.imported} مشتری وارد شد.`));
  }

  protected exportFile(): void {
    this.run(this.api.export(this.filters.getRawValue()), (file) => {
      const url = URL.createObjectURL(file);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'customers.csv';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  private refresh(message?: string): void {
    this.run(forkJoin({
      page: this.api.list(this.filters.getRawValue(), 1),
      categories: this.api.categories(),
      zones: this.api.zoneOptions(),
    }), (data) => {
      this.page.set(data.page);
      this.categories.set(data.categories);
      this.zones.set(data.zones);
      if (message) this.message.set(message);
    });
  }

  private show(customer: CustomerDetail): void {
    this.selected.set(customer);
    this.editing.set(false);
    this.confirmDelete.set(false);
    const { customerCode, isActive, name } = customer.customer;
    const { firstName, lastName, businessName, mobile, phone, address, postalCode, description, categoryId,
      latitude, longitude } = customer;
    this.form.setValue({
      customerCode, isActive, firstName, lastName, businessName: businessName || (!firstName && !lastName ? name : ''),
      mobile, phone, address, postalCode, description, categoryId: categoryId ?? '', latitude, longitude,
    });
  }

  private reset(): void {
    this.selected.set(null);
    this.editing.set(false);
    this.confirmDelete.set(false);
    this.form.reset();
  }

  private run<T>(request: Observable<T>, onSuccess: (value: T) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (value) => {
        this.busy.set(false);
        onSuccess(value);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        const detail: unknown = error instanceof HttpErrorResponse ? error.error?.message : undefined;
        this.error.set(status === 409
          ? 'این کد، دسته‌بندی یا تغییر با دادهٔ موجود تداخل دارد.'
          : status === 400
            ? this.validationMessage(detail)
            : 'عملیات انجام نشد. دسترسی و اتصال به سرور را بررسی کنید.');
      },
    });
  }

  private validationMessage(detail: unknown): string {
    if (typeof detail === 'string') {
      const row = /CSV row (\d+)/.exec(detail)?.[1];
      if (row) return `اطلاعات ردیف ${row} در فایل CSV معتبر نیست.`;
      if (detail.includes('CSV')) return 'ساختار فایل CSV را با الگوی خروجی مقایسه کنید.';
      if (detail.includes('category')) return 'دسته‌بندی انتخاب‌شده وجود ندارد.';
    }
    return 'نام، کد و مختصات مشتری یا اطلاعات فایل را بررسی کنید.';
  }
}
