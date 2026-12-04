import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { LatLngTuple, TileLayer, tileLayer } from 'leaflet';
import { catchError, map, of, shareReplay } from 'rxjs';

export interface TileProvider {
  id: string;
  name: string;
  type: 'raster' | 'vector' | 'none';
  tileUrl?: string;
  styleUrl?: string;
  attribution?: string;
  attributionUrl?: string;
  minZoom?: number;
  maxZoom?: number;
}

interface MapConfiguration {
  defaultProvider: string;
  defaultLatitude: number;
  defaultLongitude: number;
  defaultZoom: number;
  providers: TileProvider[];
}

const blankProvider: TileProvider = { id: 'none', name: 'بدون نقشهٔ زمینه', type: 'none' };
export const defaultCenter: LatLngTuple = [35.6892, 51.389];
export const defaultZoom = 12;

@Injectable({ providedIn: 'root' })
export class MapProviderService {
  private readonly http = inject(HttpClient);
  readonly configuration = this.http.get<MapConfiguration>('map-providers.json').pipe(
    map((config) => {
      const providers = config.providers.filter(validProvider);
      if (!providers.some((provider) => provider.type === 'none')) providers.push(blankProvider);
      return { ...config, providers };
    }),
    catchError(() => of({
      defaultProvider: 'none', defaultLatitude: defaultCenter[0], defaultLongitude: defaultCenter[1],
      defaultZoom, providers: [blankProvider],
    })),
    shareReplay({ bufferSize: 1, refCount: false }),
  );

  createLayer(provider: TileProvider): TileLayer | undefined {
    if (provider.type !== 'raster' || !provider.tileUrl) return undefined;
    const text = escapeText(provider.attribution ?? '');
    const url = provider.attributionUrl && /^https?:\/\//i.test(provider.attributionUrl)
      ? escapeText(provider.attributionUrl)
      : undefined;
    return tileLayer(provider.tileUrl, {
      minZoom: provider.minZoom ?? 0,
      maxZoom: provider.maxZoom ?? 19,
      attribution: url ? `<a href="${url}">${text}</a>` : text,
    });
  }

  async createVectorLayer(provider: TileProvider) {
    const { maplibreGL } = await import('@maplibre/maplibre-gl-leaflet');
    const layer = maplibreGL({
      style: new URL(provider.styleUrl!, document.baseURI).href,
      minZoom: provider.minZoom ?? 0,
      maxZoom: provider.maxZoom ?? 19,
    });
    const remove = layer.onRemove.bind(layer);
    // The adapter can append its container before WebGL initialization throws.
    layer.onRemove = (map) => {
      if (layer.getMaplibreMap()) return remove(map);
      layer.getContainer()?.remove();
      return layer;
    };
    return layer;
  }
}

function validProvider(provider: TileProvider): boolean {
  if (!provider.id || !provider.name) return false;
  if (provider.type === 'none') return true;
  if (provider.type === 'vector') return validUrl(provider.styleUrl);
  return provider.type === 'raster' && typeof provider.tileUrl === 'string' &&
    validUrl(provider.tileUrl) &&
    ['{x}', '{y}', '{z}'].every((token) => provider.tileUrl!.includes(token));
}

function validUrl(url: unknown): url is string {
  return typeof url === 'string' && /^(https?:\/\/|\/(?!\/))/i.test(url);
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
