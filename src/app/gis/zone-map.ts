import { Component, ElementRef, OnDestroy, afterNextRender, effect, input, output, signal, viewChild } from '@angular/core';
import * as L from 'leaflet';
import '@geoman-io/leaflet-geoman-free';
import type { Polygon } from 'geojson';
import { MapBasemap } from './map-basemap';
import { defaultCenter, defaultZoom } from './map-provider.service';
import { ZoneCustomer } from './zones-api';

@Component({
  selector: 'app-zone-map',
  imports: [MapBasemap],
  templateUrl: './zone-map.html',
  styleUrl: './zone-map.css',
})
export class ZoneMap implements OnDestroy {
  readonly boundary = input<Polygon | null>(null);
  readonly color = input('#3498db');
  readonly editable = input(false);
  readonly customers = input<ZoneCustomer[]>([]);
  readonly boundaryChange = output<Polygon>();
  protected readonly map = signal<L.Map | null>(null);
  protected readonly mode = signal<'draw' | 'edit' | null>(null);
  protected readonly canvas = viewChild.required<ElementRef<HTMLDivElement>>('canvas');
  private polygon?: L.Polygon;
  private represented: Polygon | null = null;
  private readonly customerMarkers = L.layerGroup();

  constructor() {
    afterNextRender(() => this.initMap());
    effect(() => {
      const map = this.map();
      const boundary = this.boundary();
      if (!map || this.represented === boundary) return;
      this.finish();
      this.polygon?.remove();
      this.polygon = undefined;
      this.represented = boundary;
      if (!boundary) return;

      const polygon = L.geoJSON(boundary).getLayers()[0];
      if (polygon instanceof L.Polygon) {
        this.usePolygon(polygon);
        map.fitBounds(polygon.getBounds(), { padding: [24, 24], maxZoom: 17 });
      }
    });

    effect(() => {
      const color = this.color();
      this.polygon?.setStyle({ color });
    });

    effect(() => {
      const customers = this.customers();
      this.customerMarkers.clearLayers();
      for (const customer of customers) {
        if (customer.latitude === null || customer.longitude === null) continue;
        const label = document.createElement('span');
        label.textContent = customer.name;
        L.circleMarker([customer.latitude, customer.longitude], { radius: 5, color: '#143963' })
          .bindTooltip(label).addTo(this.customerMarkers);
      }
    });
  }

  private initMap(): void {
    const map = L.map(this.canvas().nativeElement).setView(defaultCenter, defaultZoom);
    this.customerMarkers.addTo(map);
    map.pm.setLang('fa');
    map.on('pm:create', ({ layer }) => {
      if (!(layer instanceof L.Polygon)) return;
      this.polygon?.remove();
      this.usePolygon(layer);
      this.emitBoundary(layer);
    });
    map.on('pm:drawend', () => this.mode.set(null));
    this.map.set(map);
  }

  protected draw(): void {
    this.finish();
    this.map()?.pm.enableDraw('Polygon', { allowSelfIntersection: false, snappable: true });
    this.mode.set('draw');
  }

  protected edit(): void {
    this.finish();
    this.polygon?.pm.enable({ allowSelfIntersection: false, snappable: true });
    this.mode.set('edit');
  }

  protected finish(): void {
    if (this.mode() === 'draw')
      this.map()?.pm.disableDraw();
    else if (this.mode() === 'edit')
      this.polygon?.pm.disable();
    this.mode.set(null);
  }

  private usePolygon(polygon: L.Polygon): void {
    this.polygon = polygon.setStyle({ color: this.color() }).addTo(this.map()!);
    polygon.on('pm:edit', () => this.emitBoundary(polygon));
  }

  private emitBoundary(polygon: L.Polygon): void {
    const geometry = polygon.toGeoJSON(false).geometry;
    if (geometry.type !== 'Polygon') return;
    this.represented = geometry;
    this.boundaryChange.emit(geometry);
  }

  ngOnDestroy(): void {
    this.map()?.remove();
  }
}
