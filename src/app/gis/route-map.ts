import { AfterViewInit, Component, DestroyRef, ElementRef, effect, inject, input, signal, viewChild } from '@angular/core';
import * as L from 'leaflet';
import { MapBasemap } from './map-basemap';
import { defaultCenter, defaultZoom } from './map-provider.service';

export interface RoutePoint { latitude: number; longitude: number; label?: string }

@Component({
  selector: 'app-route-map',
  imports: [MapBasemap],
  templateUrl: './route-map.html',
  styleUrl: './route-map.css',
})
export class RouteMap implements AfterViewInit {
  readonly points = input.required<readonly RoutePoint[]>();
  readonly actual = input<readonly RoutePoint[]>([]);
  readonly replay = input(false);
  readonly connectPoints = input(true);
  protected readonly index = signal(0);
  protected readonly map = signal<L.Map | null>(null);
  private readonly root = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private readonly layers = L.layerGroup();
  private replayPoint?: L.CircleMarker;

  constructor() {
    effect(() => {
      const map = this.map();
      const points = this.points();
      const actual = this.actual();
      if (!map) return;
      this.layers.clearLayers();
      const planned = this.draw(points, '#215d88', Boolean(actual.length), this.connectPoints());
      const completed = this.draw(actual, '#973b8d', false, true);
      if (planned.length || completed.length) {
        map.fitBounds(L.latLngBounds([...planned, ...completed]), { padding: [30, 30], maxZoom: 16 });
      }
      this.replayPoint = undefined;
      this.index.set(0);
    });
    inject(DestroyRef).onDestroy(() => this.map()?.remove());
  }

  ngAfterViewInit(): void {
    const map = L.map(this.root().nativeElement).setView(defaultCenter, defaultZoom);
    this.layers.addTo(map);
    this.map.set(map);
  }

  protected seek(index: number): void {
    const point = this.points()[index];
    if (!point) return;
    this.index.set(index);
    const position: L.LatLngTuple = [point.latitude, point.longitude];
    this.replayPoint ??= L.circleMarker(position, { radius: 11, color: '#b34524' }).addTo(this.layers);
    this.replayPoint.setLatLng(position);
    this.map()?.panTo(position);
  }

  private draw(points: readonly RoutePoint[], color: string, dashed: boolean, connect: boolean): L.LatLngTuple[] {
    const positions = points.map(({latitude, longitude}): L.LatLngTuple => [latitude, longitude]);
    if (positions.length > 1 && connect) {
      L.polyline(positions, { color, dashArray: dashed ? '7 6' : undefined }).addTo(this.layers);
    }
    positions.forEach((position, index) => {
      const marker = L.circleMarker(position, { radius: 4, color }).addTo(this.layers);
      if (!points[index].label) return;
      const label = document.createElement('span');
      label.textContent = points[index].label!;
      marker.bindTooltip(label);
    });
    return positions;
  }
}
