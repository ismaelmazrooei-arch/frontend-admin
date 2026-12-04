import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MapComponent } from './components/map/map';
import { AuthService } from './auth/auth.service';
import { HttpErrorResponse } from '@angular/common/http';
import { SecurityPanel } from './auth/security-panel';
import { ZonesPanel } from './gis/zones-panel';
import { CustomersPanel } from './customers/customers-panel';
import { RosterPanel } from './roster/roster-panel';
import { ShiftsPanel } from './tracking/shifts-panel';
import { VisitsPanel } from './visits/visits-panel';
import { NotificationsPanel } from './notifications/notifications-panel';
import { ReportsPanel } from './reports/reports-panel';
import type { CustomerPosition } from './customers/customers-api';

type Panel = 'tracking' | 'security' | 'zones' | 'customers' | 'roster' | 'shifts' | 'visits' | 'notifications' | 'reports';


@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FormsModule, MapComponent, SecurityPanel, ZonesPanel, CustomersPanel, RosterPanel, ShiftsPanel, VisitsPanel, NotificationsPanel, ReportsPanel],
  templateUrl: './app.html', // به نام فایل html خودتان دقت کنید (ممکن است app.component.html باشد)
  styleUrl: './app.css'      // به نام فایل css خودتان دقت کنید
})
export class App {
  title = 'frontend-admin';

  readonly auth = inject(AuthService);
  username = '';
  password = '';
  errorMessage = '';
  isSubmitting = false;
  private panel: Panel = 'tracking';
  customerPosition: CustomerPosition | null = null;

  constructor() {
    this.auth.restore();
  }

  login(): void {
    this.errorMessage = '';
    this.isSubmitting = true;
    this.auth.login(this.username, this.password).subscribe({
      next: () => {
        this.password = '';
        this.isSubmitting = false;
      },
      error: (error: unknown) => {
        this.isSubmitting = false;
        if (error instanceof HttpErrorResponse) {
          this.errorMessage = error.status === 0
            ? 'اتصال به سرور برقرار نشد؛ API را اجرا و نشانی سرور را بررسی کنید.'
            : error.status === 429
              ? 'تعداد تلاش‌ها زیاد است. کمی بعد دوباره امتحان کنید.'
              : error.status === 401
              ? 'نام کاربری یا رمز عبور نادرست است، یا حساب غیرفعال شده است.'
              : error.status >= 500
                ? 'سرور نتوانست درخواست را پردازش کند؛ تنظیم اتصال دیتابیس را بررسی کنید.'
                : 'ورود انجام نشد. اطلاعات واردشده را بررسی کنید.';
        } else {
          this.errorMessage = error instanceof Error
            ? error.message
            : 'ورود انجام نشد.';
        }
      },
    });
  }

  logout(): void {
    this.openPanel('tracking');
    this.auth.logout();
  }

  activePanel(): Panel {
    if (this.panel === 'security' || (this.panel === 'tracking' && this.auth.can('Tracking.View')) ||
      (this.panel === 'zones' && this.auth.can('Zones.View')) ||
      (this.panel === 'roster' && (this.auth.can('Visitors.View') || this.auth.can('Teams.View'))) ||
      (this.panel === 'shifts' && this.auth.can('Shifts.View')) ||
      (this.panel === 'visits' && this.auth.can('Visits.View')) ||
      (this.panel === 'notifications' && this.auth.can('Notifications.View')) ||
      (this.panel === 'reports' && this.auth.can('Reports.View')) ||
      (this.panel === 'customers' && this.auth.can('Customers.View'))) return this.panel;
    if (this.auth.can('Tracking.View')) return 'tracking';
    if (this.auth.can('Customers.View')) return 'customers';
    if (this.auth.can('Zones.View')) return 'zones';
    if (this.auth.can('Visitors.View') || this.auth.can('Teams.View')) return 'roster';
    if (this.auth.can('Shifts.View')) return 'shifts';
    if (this.auth.can('Visits.View')) return 'visits';
    if (this.auth.can('Notifications.View')) return 'notifications';
    if (this.auth.can('Reports.View')) return 'reports';
    return 'security';
  }

  openPanel(panel: Panel): void {
    if (panel === this.activePanel() && panel === 'customers') return;
    this.customerPosition = null;
    this.panel = panel;
  }

  createCustomerAt(position: CustomerPosition): void {
    this.customerPosition = position;
    this.panel = 'customers';
  }
}
