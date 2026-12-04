import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AuthService, UserSummary } from './auth.service';

interface AccountPage {
  items: UserSummary[];
  pageNumber: number;
  totalPages: number;
}

interface RoleAccess {
  role: string;
  permissions: string[];
}

@Component({
  selector: 'app-security-panel',
  imports: [ReactiveFormsModule],
  templateUrl: './security-panel.html',
  styleUrl: './security-panel.css',
})
export class SecurityPanel implements OnInit {
  readonly auth = inject(AuthService);
  private readonly forms = inject(FormBuilder).nonNullable;
  readonly accounts = signal<AccountPage | null>(null);
  readonly roles = signal<RoleAccess[]>([]);
  readonly permissions = signal<string[]>([]);
  readonly busy = signal(false);
  readonly message = signal('');
  readonly error = signal('');
  readonly selectedUser = signal<UserSummary | null>(null);
  readonly search = this.forms.control('');
  readonly roleNames: Record<string, string> = {
    SuperAdmin: 'مدیر ارشد', Admin: 'مدیر', SalesManager: 'مدیر فروش',
    Supervisor: 'سرپرست', Visitor: 'ویزیتور', Viewer: 'مشاهده‌گر',
  };
  readonly permissionNames: Record<string, string> = {
    'Customers.View': 'مشاهده مشتریان', 'Customers.Create': 'ثبت مشتری',
    'Customers.Update': 'ویرایش مشتری', 'Customers.Delete': 'حذف مشتری',
    'Customers.Assign': 'تخصیص مشتری', 'Visitors.View': 'مشاهده ویزیتورها',
    'Visitors.Manage': 'مدیریت ویزیتورها', 'Teams.View': 'مشاهده تیم‌ها',
    'Teams.Manage': 'مدیریت تیم‌ها', 'Zones.Assign': 'تخصیص مناطق',
    'Zones.View': 'مشاهده مناطق', 'Zones.Create': 'ثبت منطقه',
    'Zones.Update': 'ویرایش منطقه', 'Zones.Delete': 'حذف منطقه',
    'Tracking.View': 'مشاهده موقعیت', 'Tracking.Submit': 'ارسال موقعیت',
  };
  readonly accountRoles = Object.keys(this.roleNames).filter((role) => !this.isAdministrator(role));
  readonly staffRoles = ['Admin', ...this.accountRoles];
  readonly accountForm = this.forms.group({ role: ['', Validators.required], isActive: true });
  readonly resetForm = this.forms.group({ newPassword: ['', [Validators.required, Validators.minLength(12)]] });
  readonly passwordForm = this.forms.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(12)]],
  });
  readonly createForm = this.forms.group({
    username: ['', [Validators.required, Validators.minLength(3)]],
    fullName: ['', Validators.required],
    phoneNumber: ['', Validators.required],
    password: ['', [Validators.required, Validators.minLength(12)]],
    role: ['Visitor', Validators.required],
  });

  ngOnInit(): void {
    if (this.auth.can('Users.Manage')) this.loadUsers();
    if (this.auth.can('Permissions.Manage')) {
      this.auth.request<string[]>('GET', '/permissions').subscribe({
        next: (permissions) => this.permissions.set(permissions.filter((name) => name in this.permissionNames)),
        error: () => this.showError(),
      });
      this.loadRoles();
    }
  }

  loadUsers(page = 1): void {
    const query = new URLSearchParams({ page: page.toString(), search: this.search.value.trim() });
    this.run(this.auth.request<AccountPage>('GET', '/users?' + query), (result) => this.accounts.set(result));
  }

  select(user: UserSummary): void {
    this.selectedUser.set(user);
    this.accountForm.setValue({ role: user.role, isActive: user.isActive });
    this.resetForm.reset();
  }

  saveUser(): void {
    const user = this.selectedUser();
    if (!user || this.accountForm.invalid) return;
    this.run(this.auth.request<void>('PUT', '/users/' + user.id, this.accountForm.getRawValue()), () => {
      this.selectedUser.set(null);
      this.loadUsers(this.accounts()?.pageNumber);
    }, 'حساب به‌روز شد.');
  }

  resetPassword(): void {
    const user = this.selectedUser();
    if (!user || this.resetForm.invalid) return;
    this.run(this.auth.request<void>('POST', '/users/' + user.id + '/reset-password', this.resetForm.getRawValue()),
      () => this.resetForm.reset(), 'رمز عبور بازنشانی شد.');
  }

  createUser(): void {
    if (this.createForm.invalid) return;
    this.run(this.auth.request<unknown>('POST', '/auth/staff', this.createForm.getRawValue()), () => {
      this.createForm.reset();
      this.loadUsers();
    }, 'حساب ایجاد شد.');
  }

  changePassword(): void {
    if (this.passwordForm.invalid) return;
    const { currentPassword, newPassword } = this.passwordForm.getRawValue();
    this.run(this.auth.changePassword(currentPassword, newPassword), () => this.passwordForm.reset());
  }

  changePermission(role: RoleAccess, permission: string): void {
    this.run(this.auth.request<void>('PUT', `/roles/${role.role}/permissions/${permission}`, {
      allowed: !role.permissions.includes(permission),
    }), () => this.loadRoles(), 'دسترسی به‌روز شد.');
  }

  isAdministrator(role: string): boolean {
    return role === 'Admin' || role === 'SuperAdmin';
  }

  private loadRoles(): void {
    this.auth.request<RoleAccess[]>('GET', '/roles').subscribe({
      next: (roles) => this.roles.set(roles),
      error: () => this.showError(),
    });
  }

  private run<T>(request: Observable<T>, onSuccess: (value: T) => void, message = ''): void {
    if (this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    request.subscribe({
      next: (value) => {
        this.busy.set(false);
        onSuccess(value);
        this.message.set(message);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.showError(error);
      },
    });
  }

  private showError(error?: unknown): void {
    this.message.set('');
    this.error.set(error instanceof HttpErrorResponse && error.status === 403
      ? 'اجازه انجام این عملیات را ندارید.'
      : 'عملیات انجام نشد. اطلاعات ورودی یا اتصال را بررسی کنید.');
  }
}
