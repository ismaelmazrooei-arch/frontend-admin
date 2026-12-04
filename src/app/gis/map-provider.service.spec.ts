import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapProviderService } from './map-provider.service';

describe('MapProviderService', () => {
  let providers: MapProviderService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    providers = TestBed.inject(MapProviderService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('loads one catalog with local tiles and a blank background', () => {
    const first = vi.fn();
    const second = vi.fn();
    providers.configuration.subscribe(first);
    providers.configuration.subscribe(second);
    http.expectOne('map-providers.json').flush({
      defaultProvider: 'local',
      defaultLatitude: 30,
      defaultLongitude: 51,
      defaultZoom: 12,
      providers: [
        { id: 'local', name: 'Local', type: 'raster', tileUrl: '/tiles/{z}/{x}/{y}.png' },
        { id: 'vector', name: 'Vector', type: 'vector', styleUrl: '/styles/local.json' },
        { id: 'malformed', name: 'Invalid', type: 'raster', tileUrl: '/tiles.png' },
      ],
    });

    const config = first.mock.calls[0][0];
    expect(config.providers.map(({ id }: { id: string }) => id)).toEqual(['local', 'vector', 'none']);
    expect(second).toHaveBeenCalledWith(config);
    expect(providers.createLayer(config.providers[2])).toBeUndefined();
  });

  it('offers a blank map if the catalog is unavailable', () => {
    const done = vi.fn();
    providers.configuration.subscribe(done);
    http.expectOne('map-providers.json').flush(null, { status: 404, statusText: 'Not Found' });
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ defaultProvider: 'none' }));
  });
});
