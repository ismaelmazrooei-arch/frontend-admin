import { Component, DestroyRef, ElementRef, OnDestroy, afterNextRender, effect, inject, input, output, signal, viewChild } from '@angular/core';
import * as L from 'leaflet';
import { MapBasemap } from '../gis/map-basemap';
import { defaultCenter, defaultZoom } from '../gis/map-provider.service';
import type { CustomerPosition } from './customers-api';

@Component({
  selector: 'app-customer-location-picker',
  imports: [MapBasemap],
  templateUrl: './customer-location-picker.html',
  styleUrl: './customer-location-picker.css',
})
export class CustomerLocationPicker implements OnDestroy {
  readonly position = input<CustomerPosition | null>(null);
  readonly editable = input(false);
  readonly positionChange = output<CustomerPosition>();
  protected readonly map = signal<L.Map | null>(null);
  protected readonly locating = signal(false);
  protected readonly error = signal('');
  private readonly canvas = viewChild.required<ElementRef<HTMLDivElement>>('canvas');
  private readonly destroyRef = inject(DestroyRef);
  private marker?: L.CircleMarker;

  constructor() {
    afterNextRender(() => {
      const map = L.map(this.canvas().nativeElement).setView(defaultCenter, defaultZoom);
      map.on('click', ({ latlng }: L.LeafletMouseEvent) => {
        if (this.editable()) this.changePosition(latlng.lat, latlng.wrap().lng);
      });
      this.map.set(map);
    });
    effect(() => {
      const map = this.map();
      const position = this.position();
      if (!map) return;
      if (!position) {
        this.marker?.remove();
        this.marker = undefined;
        return;
      }

      const point = L.latLng(position.latitude, position.longitude);
      if (!this.marker) {
        this.marker = L.circleMarker(point, {
          radius: 8, color: '#064f41', fillColor: '#28a486', fillOpacity: 0.9,
        }).addTo(map);
        map.setView(point, Math.max(defaultZoom, map.getZoom()));
      } else {
        this.marker.setLatLng(point);
        if (!map.getBounds().contains(point)) map.panTo(point);
      }
    });
  }

  protected locate(): void {
    this.error.set('');
    if (!navigator.geolocation) {
      this.error.set('دریافت موقعیت دستگاه در دسترس نیست.');
      return;
    }

    this.locating.set(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (this.destroyRef.destroyed) return;
      this.locating.set(false);
      if (this.editable()) this.changePosition(coords.latitude, coords.longitude);
    }, () => {
      if (this.destroyRef.destroyed) return;
      this.locating.set(false);
      this.error.set('موقعیت دستگاه دریافت نشد. نقطه را روی نقشه انتخاب کنید.');
    }, { enableHighAccuracy: true, timeout: 10000 });
  }

  private changePosition(latitude: number, longitude: number): void {
    this.error.set('');
    this.positionChange.emit({ latitude, longitude });
  }

  ngOnDestroy(): void {
    this.map()?.remove();
  }
}
