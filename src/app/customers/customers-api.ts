import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import type { Page } from '../gis/zones-api';
import type { FieldOption } from '../roster/roster-api';

export interface CustomerPosition {
  latitude: number;
  longitude: number;
}

export interface CustomerSummary {
  id: string;
  customerCode: string;
  name: string;
  categoryName: string | null;
  zoneName: string | null;
  isActive: boolean;
}

interface CustomerFields {
  firstName: string;
  lastName: string;
  businessName: string;
  address: string;
  postalCode: string;
  categoryId: string | null;
  description: string;
}

export interface CustomerDetail extends CustomerFields {
  customer: CustomerSummary;
  mobile: string;
  phone: string;
  zoneId: string | null;
  latitude: number | null;
  longitude: number | null;
  assignedVisitor: FieldOption | null;
}

export interface CustomerInput extends CustomerFields, CustomerPosition {
  customerCode: string;
  mobile: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface CustomerCategory { id: string; name: string }
export interface CustomerMarker extends CustomerPosition { id: string; name: string }

export interface CustomerFilters {
  search: string;
  active: string;
  categoryId: string;
  zone: string;
  sort: string;
}

export function customerQuery(filters: CustomerFilters, page = 1): URLSearchParams {
  const query = new URLSearchParams({ page: page.toString(), search: filters.search, sort: filters.sort });
  if (filters.active) query.set('active', filters.active);
  if (filters.categoryId) query.set('categoryId', filters.categoryId);
  if (filters.zone === 'unassigned') query.set('unassigned', 'true');
  else if (filters.zone) query.set('zoneId', filters.zone);
  return query;
}

@Injectable({ providedIn: 'root' })
export class CustomersApi {
  private readonly auth = inject(AuthService);

  list(filters: CustomerFilters, page: number) {
    return this.auth.request<Page<CustomerSummary>>('GET', '/customers?' + customerQuery(filters, page));
  }

  details(id: string) {
    return this.auth.request<CustomerDetail>('GET', '/customers/' + id);
  }

  save(input: CustomerInput, id?: string) {
    return this.auth.request<CustomerDetail>(id ? 'PUT' : 'POST',
      id ? '/customers/' + id : '/customers', input);
  }

  delete(id: string) {
    return this.auth.request<void>('DELETE', '/customers/' + id);
  }

  visitorAssignment(id: string) {
    return this.auth.request<{ visitorId: string | null; eligibleVisitors: FieldOption[] }>('GET', `/customers/${id}/visitor`);
  }

  assignVisitor(id: string, visitorId: string | null) {
    return this.auth.request<void>('PUT', `/customers/${id}/visitor`, { visitorId });
  }

  categories() {
    return this.auth.request<CustomerCategory[]>('GET', '/customer-categories');
  }

  saveCategory(name: string, id?: string) {
    return this.auth.request<CustomerCategory>(id ? 'PUT' : 'POST',
      id ? '/customer-categories/' + id : '/customer-categories', { name });
  }

  zoneOptions() {
    return this.auth.request<CustomerCategory[]>('GET', '/customers/zones');
  }

  import(file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.auth.request<{ imported: number }>('POST', '/customers/import', body);
  }

  export(filters: CustomerFilters) {
    return this.auth.download('/customers/export?' + customerQuery(filters));
  }

  markers(west: number, south: number, east: number, north: number) {
    const query = new URLSearchParams({
      west: west.toString(), south: south.toString(), east: east.toString(), north: north.toString(),
    });
    return this.auth.request<{ items: CustomerMarker[]; truncated: boolean }>('GET', '/customers/map?' + query);
  }
}
