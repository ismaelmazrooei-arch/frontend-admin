import { Component, DestroyRef, OnDestroy, OnInit, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Layer, Map } from 'leaflet';
import { MapProviderService, TileProvider, defaultCenter, defaultZoom } from './map-provider.service';

@Component({
  selector: 'app-map-basemap',
  templateUrl: './map-basemap.html',
  styleUrl: './map-basemap.css',
})
export class MapBasemap implements OnInit, OnDestroy {
  readonly map = input.required<Map>();
  readonly providers = signal<TileProvider[]>([]);
  readonly selected = signal('');
  readonly unavailable = signal(false);
  private readonly catalog = inject(MapProviderService);
  private readonly destroyRef = inject(DestroyRef);
  private layer?: Layer;
  private selection = 0;

  ngOnInit(): void {
    this.catalog.configuration.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((config) => {
      this.providers.set(config.providers);
      const saved = localStorage.getItem('visitor-basemap');
      const initial = config.providers.find((provider) => provider.id === saved)
        ?? config.providers.find((provider) => provider.id === config.defaultProvider)
        ?? config.providers[0];
      if (Number.isFinite(config.defaultLatitude) && Math.abs(config.defaultLatitude) <= 90 &&
          Number.isFinite(config.defaultLongitude) && Math.abs(config.defaultLongitude) <= 180 &&
          Number.isFinite(config.defaultZoom) && config.defaultZoom >= 0 && config.defaultZoom <= 22 &&
          this.map().getCenter().equals(defaultCenter) && this.map().getZoom() === defaultZoom) {
        this.map().setView([config.defaultLatitude, config.defaultLongitude], config.defaultZoom);
      }
      this.select(initial.id);
    });
  }

  select(id: string): void {
    const provider = this.providers().find((item) => item.id === id);
    if (!provider) return;
    const selection = ++this.selection;
    this.layer?.remove();
    this.layer = undefined;
    this.unavailable.set(false);
    this.selected.set(id);
    localStorage.setItem('visitor-basemap', id);
    if (provider.type === 'vector') {
      void this.selectVector(provider, selection);
      return;
    }

    this.layer = this.catalog.createLayer(provider)?.on('loading', () => this.unavailable.set(false))
      .on('tileerror', () => this.unavailable.set(true))
      .addTo(this.map());
  }

  private async selectVector(provider: TileProvider, selection: number): Promise<void> {
    try {
      const layer = await this.catalog.createVectorLayer(provider);
      if (this.selection !== selection) return;
      this.layer = layer;
      layer.addTo(this.map());
      layer.getMaplibreMap().on('error', () => this.unavailable.set(true));
    } catch {
      if (this.selection === selection) {
        this.layer?.remove();
        this.layer = undefined;
        this.unavailable.set(true);
      }
    }
  }

  ngOnDestroy(): void {
    this.selection++;
    this.layer?.remove();
  }
}
