import { Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import type { FieldOption } from '../roster/roster-api';
import { CustomersApi } from './customers-api';

@Component({
  selector: 'app-customer-visitor',
  imports: [ReactiveFormsModule],
  templateUrl: './customer-visitor.html',
  styleUrl: './customer-visitor.css',
})
export class CustomerVisitor {
  readonly customerId = input.required<string>();
  readonly saved = output<void>();
  protected readonly options = signal<FieldOption[]>([]);
  protected readonly visitor = new FormControl('', { nonNullable: true });
  protected readonly busy = signal(false);
  protected readonly loaded = signal(false);
  protected readonly error = signal('');
  private readonly api = inject(CustomersApi);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    effect((onCleanup) => {
      const id = this.customerId();
      this.visitor.setValue('');
      this.options.set([]);
      this.loaded.set(false);
      this.error.set('');
      const subscription = this.api.visitorAssignment(id).subscribe({
        next: (assignment) => {
          this.options.set(assignment.eligibleVisitors);
          this.visitor.setValue(assignment.visitorId ?? '');
          this.loaded.set(true);
        },
        error: () => this.error.set('فهرست ویزیتورهای مجاز در دسترس نیست.'),
      });
      onCleanup(() => subscription.unsubscribe());
    });
  }

  protected assign(): void {
    if (this.busy() || !this.loaded()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.assignVisitor(this.customerId(), this.visitor.value || null)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.busy.set(false);
          this.saved.emit();
        },
        error: () => {
          this.busy.set(false);
          this.error.set('تخصیص ذخیره نشد. منطقه و تیم ویزیتور را بررسی کنید.');
        },
      });
  }
}
