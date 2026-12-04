import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import {
  catchError, defer, finalize, firstValueFrom, from, map, Observable, of, shareReplay,
  switchMap, tap, throwError, timeout,
} from 'rxjs';

export interface ApiResponse<T> {
  data: T;
}

export interface UserSummary {
  id: string;
  username: string;
  fullName: string;
  role: string;
  isActive: boolean;
}

interface CurrentUser {
  user: UserSummary;
  permissions: string[];
}

interface LoginResponse {
  token: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly storageKey = 'visitor-tracking-token';
  private readonly cookieHeaders = new HttpHeaders({ 'X-Session-Mode': 'cookie' });
  private readonly profile = signal<CurrentUser | null>(null);
  private refreshRequest?: Observable<string>;
  private sessionGeneration = 0;
  readonly ready = signal(false);

  get token(): string | null {
    return sessionStorage.getItem(this.storageKey);
  }

  get isManager(): boolean {
    return this.can('Tracking.View') || this.can('Users.Manage') || this.can('Zones.View') || this.can('Customers.View')
      || this.can('Visitors.View') || this.can('Teams.View') || this.can('Shifts.View') || this.can('Visits.View')
      || this.can('Notifications.View') || this.can('Reports.View');
  }

  get isFieldScoped(): boolean {
    const role = this.profile()?.user?.role;
    return role === 'Supervisor' || role === 'Visitor';
  }

  can(permission: string): boolean {
    return this.profile()?.permissions.includes(permission) ?? false;
  }

  restore(): void {
    this.accessToken().pipe(
      switchMap((token) => this.loadProfile(token)),
      catchError(() => {
        this.clearSession();
        return of(undefined);
      }),
      finalize(() => this.ready.set(true)),
    ).subscribe();
  }

  login(username: string, password: string): Observable<void> {
    return this.cookieRequest<LoginResponse>('login', { username, password }).pipe(
      map(({ data }) => data.token),
      tap((token) => sessionStorage.setItem(this.storageKey, token)),
      switchMap((token) => this.loadProfile(token)),
      switchMap(() => {
        if (this.isManager) return of(undefined);
        this.logout();
        return throwError(() => new Error('این حساب اجازه ورود به پنل مدیریت را ندارد.'));
      }),
    );
  }

  logout(): void {
    this.clearSession();
    this.cookieRequest<never>('logout', {}).pipe(catchError(() => of(null))).subscribe();
  }

  accessToken(): Observable<string> {
    const token = this.token;
    if (token && this.expiresSoon(token) === false) return of(token);
    if (this.refreshRequest) return this.refreshRequest;

    const generation = this.sessionGeneration;
    this.refreshRequest = this.cookieRequest<LoginResponse>('refresh', {}).pipe(
      map(({ data }) => {
        if (generation !== this.sessionGeneration) throw new Error('نشست تغییر کرده است.');
        sessionStorage.setItem(this.storageKey, data.token);
        return data.token;
      }),
      catchError((error: unknown) => {
        if (generation === this.sessionGeneration && error instanceof HttpErrorResponse && error.status === 401)
          this.clearSession();
        return throwError(() => error);
      }),
      finalize(() => { this.refreshRequest = undefined; }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.refreshRequest;
  }

  request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Observable<T> {
    return this.accessToken().pipe(
      switchMap((token) => this.http.request<ApiResponse<T> | null>(method, '/api/v1' + path, {
        body,
        headers: { Authorization: `Bearer ${token}` },
      })),
      map((response) => response?.data as T),
    );
  }

  download(path: string): Observable<Blob> {
    return this.accessToken().pipe(switchMap((token) => this.http.get('/api/v1' + path, {
      responseType: 'blob',
      headers: { Authorization: `Bearer ${token}` },
    })));
  }

  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.request<void>('POST', '/auth/change-password', { currentPassword, newPassword })
      .pipe(tap(() => this.logout()));
  }

  private loadProfile(token: string): Observable<void> {
    return this.http.get<ApiResponse<CurrentUser>>('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    }).pipe(tap(({ data }) => this.profile.set(data)), map(() => undefined));
  }

  private cookieRequest<T>(action: string, body: unknown): Observable<ApiResponse<T>> {
    return defer(() => {
      const request = this.http.post<ApiResponse<T>>('/api/v1/auth/' + action, body, {
        headers: this.cookieHeaders,
      }).pipe(timeout({ first: 15000 }));
      // The refresh cookie is shared by tabs. Serialize operations that can rotate it.
      if (!navigator.locks) return request;
      const lockedRequest = async () =>
        await navigator.locks.request('visitor-tracking-session', () => firstValueFrom(request));
      return from(lockedRequest());
    });
  }

  private clearSession(): void {
    this.sessionGeneration++;
    sessionStorage.removeItem(this.storageKey);
    this.profile.set(null);
  }

  private expiresSoon(token: string): boolean {
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
      return typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now() + 60_000;
    } catch {
      return true;
    }
  }
}
