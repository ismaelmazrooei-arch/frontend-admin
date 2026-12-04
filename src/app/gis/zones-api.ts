import { Injectable, inject } from '@angular/core';
import type { FeatureCollection, Polygon } from 'geojson';
import { AuthService } from '../auth/auth.service';

export interface ZoneSummary {
  id: string;
  name: string;
  code: string;
  color: string;
  isActive: boolean;
  areaSquareMeters: number | null;
  customerCount: number;
}

export interface ZoneDetail {
  zone: ZoneSummary;
  boundary: Polygon | null;
}

export interface ZoneCustomer {
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
}

export interface Page<T> {
  items: T[];
  totalCount: number;
  pageNumber: number;
  totalPages: number;
}

export type ZoneFeatureCollection = FeatureCollection<Polygon, {
  name: string; code: string; color: string; isActive: boolean;
}>;

@Injectable({ providedIn: 'root' })
export class ZonesApi {
  private readonly auth = inject(AuthService);

  list(page: number, search: string, active: string, sort: string) {
    const query = new URLSearchParams({ page: page.toString(), search, sort });
    if (active) query.set('active', active);
    return this.auth.request<Page<ZoneSummary>>('GET', '/zones?' + query);
  }

  detail(id: string) {
    return this.auth.request<ZoneDetail>('GET', '/zones/' + id);
  }

  customers(id: string, page: number) {
    return this.auth.request<Page<ZoneCustomer>>('GET', `/zones/${id}/customers?page=${page}`);
  }

  overlay() {
    return this.auth.request<ZoneFeatureCollection>('GET', '/zones/overlay');
  }

  save(zone: Omit<ZoneSummary, 'id' | 'areaSquareMeters' | 'customerCount'>, boundary: Polygon, id?: string) {
    return this.auth.request<ZoneDetail>(id ? 'PUT' : 'POST', id ? '/zones/' + id : '/zones', { ...zone, boundary });
  }

  delete(id: string) {
    return this.auth.request<void>('DELETE', '/zones/' + id);
  }

  import(collection: unknown) {
    return this.auth.request<{ imported: number }>('POST', '/zones/import', collection);
  }

  export(id?: string) {
    return this.auth.download(id ? '/zones/export?id=' + encodeURIComponent(id) : '/zones/export');
  }
}
