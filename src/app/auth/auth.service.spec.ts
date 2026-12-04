import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  it('uses the cookie session and derives panel access from the API profile', () => {
    auth.login('admin', 'password').subscribe();
    const login = http.expectOne({ method: 'POST', url: '/api/v1/auth/login' });
    expect(login.request.headers.get('X-Session-Mode')).toBe('cookie');
    login.flush({ data: { token: 'access-token' } });

    const profile = http.expectOne('/api/v1/auth/me');
    expect(profile.request.headers.get('Authorization')).toBe('Bearer access-token');
    profile.flush({ data: { permissions: ['Users.Manage'] } });
    expect(auth.isManager).toBe(true);
    expect(auth.can('Tracking.View')).toBe(false);
    expect(sessionStorage.getItem('visitor-tracking-token')).toBe('access-token');
  });

  it('shares an in-flight refresh across callers', () => {
    const first = vi.fn();
    const second = vi.fn();
    auth.accessToken().subscribe(first);
    auth.accessToken().subscribe(second);

    const refresh = http.expectOne({ method: 'POST', url: '/api/v1/auth/refresh' });
    expect(refresh.request.body).toEqual({});
    refresh.flush({ data: { token: 'replacement-token' } });

    expect(first).toHaveBeenCalledWith('replacement-token');
    expect(second).toHaveBeenCalledWith('replacement-token');
  });

  it('clears local access and requests server revocation on logout', () => {
    sessionStorage.setItem('visitor-tracking-token', 'previous-token');
    auth.logout();
    const logout = http.expectOne({ method: 'POST', url: '/api/v1/auth/logout' });
    expect(logout.request.headers.get('X-Session-Mode')).toBe('cookie');
    expect(auth.token).toBeNull();
    logout.flush(null, { status: 204, statusText: 'No Content' });
  });
});
