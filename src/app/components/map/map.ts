import { Component, DestroyRef, OnInit, OnDestroy, computed, inject, output, signal, viewChild, ElementRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import * as L from 'leaflet';
import * as signalR from '@microsoft/signalr';
import { AuthService } from '../../auth/auth.service';
import { firstValueFrom, Subscription } from 'rxjs';
import { MapBasemap } from '../../gis/map-basemap';
import { defaultCenter, defaultZoom } from '../../gis/map-provider.service';
import { ZonesApi } from '../../gis/zones-api';
import { CustomerPosition, CustomersApi } from '../../customers/customers-api';

@Component({
  selector: 'app-map',
  standalone: true,
  imports: [MapBasemap, FormsModule],
  templateUrl: './map.html',
  styleUrl: './map.css',
})
export class MapComponent implements OnInit, OnDestroy {
  readonly createCustomer = output<CustomerPosition>();
  protected map!: L.Map;
  private hubConnection!: signalR.HubConnection;
  private readonly markers = new Map<string, L.CircleMarker>();
  private refreshTimer?: ReturnType<typeof setInterval>;
  private signalTimer?: ReturnType<typeof setTimeout>;
  private snapshotInFlight = false;
  protected readonly locations = signal<TrackedLocation[]>([]);
  protected readonly search = signal('');
  protected readonly team = signal('');
  protected readonly supervisor = signal('');
  protected readonly zone = signal('');
  protected readonly status = signal('');
  protected readonly follow = signal<string | null>(null);
  protected readonly updatedAt = signal<string | null>(null);
  protected readonly teams = computed(() => this.options('teamName'));
  protected readonly supervisors = computed(() => this.options('supervisorName'));
  protected readonly zoneNames = computed(() => this.options('zoneName'));
  protected readonly measuring = signal(false);
  protected readonly measured = signal('');
  private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');
  private readonly measurePath = L.polyline([], { color: '#b04e1f', dashArray: '5 5' });
  private measurePoints: L.LatLng[] = [];
  private readonly clusters = L.layerGroup();
  protected readonly filtered = computed(() => this.locations().filter(item =>
    (!this.team() || item.teamName === this.team()) &&
    (!this.supervisor() || item.supervisorName === this.supervisor()) &&
    (!this.zone() || item.zoneName === this.zone()) &&
    (!this.status() || item.isOnline === (this.status() === 'online')) &&
    ((item.visitorName || item.visitorId).toLocaleLowerCase().includes(this.search().trim().toLocaleLowerCase()))));
  private destroyed = false;
  protected readonly showZones = signal(false);
  protected readonly loadingZones = signal(false);
  protected readonly zoneError = signal('');
  protected readonly showCustomers = signal(false);
  protected readonly customerError = signal('');
  protected readonly customerTruncated = signal(false);
  private readonly zones = inject(ZonesApi);
  private readonly customers = inject(CustomersApi);
  private readonly destroyRef = inject(DestroyRef);
  private zoneLayer?: L.GeoJSON;
  private readonly customerLayer = L.layerGroup();
  private customerRequest?: Subscription;
  
  protected readonly clickedLocation = signal<CustomerPosition | null>(null);
  protected readonly trackingError = signal('');
  private tempMarker!: L.Marker;

  constructor(protected readonly authService: AuthService) {}

  ngOnInit(): void {
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'assets/marker-icon-2x.png',
      iconUrl: 'assets/marker-icon.png',
      shadowUrl: 'assets/marker-shadow.png',
    });
    this.initMap();
    this.startSignalRConnection();
  }

  private initMap(): void {
    this.map = L.map('map').setView(defaultCenter, defaultZoom);
    this.customerLayer.addTo(this.map);
    this.clusters.addTo(this.map);
    this.map.on('moveend', () => {
      this.refreshCustomers();
      this.renderClusters();
    });
    this.map.on('locationfound', (event: L.LocationEvent) => this.map.setView(event.latlng, 15));
    this.map.on('locationerror', () => this.trackingError.set('دریافت موقعیت دستگاه ناموفق بود.'));
    this.map.on('click', (e: L.LeafletMouseEvent) => {
      if (this.measuring()) {
        this.measurePoints.push(e.latlng);
        this.measurePath.setLatLngs(this.measurePoints);
        const total = this.measurePoints.slice(1).reduce((sum, point, index) =>
          sum + this.map.distance(this.measurePoints[index], point), 0);
        this.measured.set(`${Math.round(total).toLocaleString('fa-IR')} متر`);
        return;
      }
      if (!this.authService.can('Customers.View') || !this.authService.can('Customers.Create')) return;
      this.clickedLocation.set({ latitude: e.latlng.lat, longitude: e.latlng.wrap().lng });
      
      if (this.tempMarker) {
        this.map.removeLayer(this.tempMarker);
      }

      this.tempMarker = L.marker([e.latlng.lat, e.latlng.lng]).addTo(this.map)
        .bindPopup('ثبت مشتری جدید').openPopup();
    });
  }

  protected toggleCustomers(): void {
    this.showCustomers.update((shown) => !shown);
    this.refreshCustomers();
  }

  private refreshCustomers(): void {
    this.customerRequest?.unsubscribe();
    this.customerError.set('');
    this.customerTruncated.set(false);
    if (!this.showCustomers()) {
      this.customerLayer.clearLayers();
      return;
    }

    const bounds = this.map.getBounds();
    const wholeWorld = bounds.getEast() - bounds.getWest() >= 360;
    const west = wholeWorld ? -180 : bounds.getSouthWest().wrap().lng;
    const east = wholeWorld ? 180 : bounds.getNorthEast().wrap().lng;
    this.customerRequest = this.customers.markers(west, Math.max(-90, bounds.getSouth()), east, Math.min(90, bounds.getNorth()))
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: ({ items, truncated }) => {
          this.customerLayer.clearLayers();
          this.customerTruncated.set(truncated);
          for (const customer of items) {
            const label = document.createElement('span');
            label.textContent = customer.name;
            L.circleMarker([customer.latitude, customer.longitude], { radius: 5, color: '#143963' })
              .bindTooltip(label).addTo(this.customerLayer);
          }
        },
        error: () => this.customerError.set('دریافت مشتریان نقشه ناموفق بود.'),
      });
  }

  protected toggleZones(): void {
    this.zoneError.set('');
    if (this.showZones()) {
      this.zoneLayer?.remove();
      this.showZones.set(false);
      return;
    }

    this.loadingZones.set(true);
    this.zones.overlay().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (features) => {
        this.zoneLayer = L.geoJSON(features, {
          interactive: false,
          style: (feature) => ({ color: feature?.properties.color ?? '#3498db', fillOpacity: 0.1 }),
        }).addTo(this.map);
        this.loadingZones.set(false);
        this.showZones.set(true);
      },
      error: () => {
        this.loadingZones.set(false);
        this.zoneError.set('دریافت محدودهٔ مناطق ناموفق بود.');
      },
    });
  }

  private startSignalRConnection(): void {
    this.hubConnection = new signalR.HubConnectionBuilder()
      .withUrl('/hubs/tracking', {
        accessTokenFactory: () => firstValueFrom(this.authService.accessToken()),
      })
      .withAutomaticReconnect()
      .build();

    for (const event of ['VisitorLocationUpdated', 'ShiftStarted', 'ShiftEnded']) {
      this.hubConnection.on(event, () => {
        this.signalTimer ??= setTimeout(() => {
          this.signalTimer = undefined;
          void this.refreshTrackedLocations();
        }, 400);
      });
    }
    this.hubConnection.onreconnected(() => this.refreshTrackedLocations());
    this.hubConnection.onclose(() => {
      if (this.destroyed) return;
      this.trackingError.set('اتصال رهگیری قطع شد. دوباره وارد شوید یا اتصال سرور را بررسی کنید.');
    });

    this.hubConnection.start()
      .then(() => {
        if (this.destroyed) return;
        this.refreshTrackedLocations();
        this.refreshTimer = setInterval(() => this.refreshTrackedLocations(), 15000);
      })
      .catch(() => this.trackingError.set('اتصال رهگیری برقرار نشد. دوباره وارد شوید یا اتصال سرور را بررسی کنید.'));
  }

  private async refreshTrackedLocations(): Promise<void> {
    if (this.snapshotInFlight || this.hubConnection.state !== signalR.HubConnectionState.Connected) return;
    this.snapshotInFlight = true;
    try {
      const locations = await this.hubConnection.invoke<TrackedLocation[]>('GetTrackedLocations');
      if (this.destroyed) return;
      this.locations.set(locations);
      this.updatedAt.set(new Date().toLocaleTimeString('fa-IR'));
      this.renderVisitors();
      this.trackingError.set('');
    } catch {
      this.trackingError.set('دریافت موقعیت ویزیتورها ناموفق بود.');
    } finally {
      this.snapshotInFlight = false;
    }
  }

  protected renderVisitors(): void {
    const filtered = this.filtered();
    const visibleVisitors = new Set(filtered.map(location => location.visitorId));
    filtered.forEach(location => this.updateMarker(location));
    for (const [visitorId, marker] of this.markers) {
      if (!visibleVisitors.has(visitorId)) {
        marker.remove();
        this.markers.delete(visitorId);
      }
    }
    const selected = this.follow();
    if (selected) {
      const marker = this.markers.get(selected);
      if (marker) this.map.panTo(marker.getLatLng());
      else this.follow.set(null);
    }
    this.renderClusters();
  }

  protected toggleMeasure(): void {
    this.measuring.update(active => !active);
    this.measurePoints = [];
    this.measured.set('');
    this.measurePath.setLatLngs([]);
    if (this.measuring()) this.measurePath.addTo(this.map);
    else this.measurePath.remove();
  }

  protected centerOnDevice(): void {
    this.follow.set(null);
    this.map.locate({ enableHighAccuracy: true, timeout: 10000 });
  }

  protected async fullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await this.frame().nativeElement.requestFullscreen();
      this.map.invalidateSize();
    } catch { this.trackingError.set('نمایش تمام‌صفحه در دسترس نیست.'); }
  }

  private renderClusters(): void {
    this.clusters.clearLayers();
    const groups = new Map<string, L.CircleMarker[]>();
    for (const [id, marker] of this.markers) {
      if (!this.map.hasLayer(marker)) marker.addTo(this.map);
      if (this.markers.size < 30 || this.map.getZoom() >= 16 || id === this.follow()) continue;
      const position = marker.getLatLng();
      if (!this.map.getBounds().contains(position)) continue;
      const screen = this.map.latLngToContainerPoint(position);
      const cell = `${Math.floor(screen.x / 48)}:${Math.floor(screen.y / 48)}`;
      const group = groups.get(cell) ?? [];
      group.push(marker);
      groups.set(cell, group);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const bounds = L.latLngBounds(group.map(marker => marker.getLatLng()));
      group.forEach(marker => marker.remove());
      const label = document.createElement('span');
      label.textContent = String(group.length);
      L.marker(bounds.getCenter(), { icon: L.divIcon({ html: label, className: 'visitor-cluster', iconSize: [32, 32] }) })
        .on('click', (event: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(event);
          this.map.fitBounds(bounds, { maxZoom: 16, padding: [40, 40] });
        }).addTo(this.clusters);
    }
  }

  protected fitVisitors(): void {
    this.follow.set(null);
    const points = [...this.markers.values()].map(marker => marker.getLatLng());
    if (points.length) this.map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
  }

  protected followVisitor(visitorId: string): void {
    this.follow.set(visitorId === this.follow() ? null : visitorId);
    this.renderVisitors();
    if (this.follow()) this.markers.get(visitorId)?.openPopup();
  }

  private options(key: 'teamName' | 'supervisorName' | 'zoneName'): string[] {
    return [...new Set(this.locations().map(location => location[key]).filter((name): name is string => Boolean(name)))].sort();
  }

  private updateMarker(location: TrackedLocation): void {
    const position: L.LatLngTuple = [location.latitude, location.longitude];
    let marker = this.markers.get(location.visitorId);
    if (!marker) {
      marker = L.circleMarker(position, { radius: 8 }).addTo(this.map);
      this.markers.set(location.visitorId, marker);
    }
    const color = !location.isOnline ? '#687584' : (location.speed ?? 0) > 1 ? '#215d88' : '#08785a';
    marker.setLatLng(position).setStyle({ color, fillOpacity: 0.8 });
    const details = document.createElement('div');
    for (const value of [
      location.visitorName ?? location.visitorId,
      location.teamName,
      location.supervisorName,
      location.zoneName,
      location.isOnline ? 'آنلاین' : 'آفلاین',
      new Date(location.recordedAt).toLocaleString('fa-IR'),
      location.receivedAt ? 'آخرین اتصال: ' + new Date(location.receivedAt).toLocaleString('fa-IR') : null,
      location.accuracy == null ? null : `دقت: ${location.accuracy} متر`,
      location.speed == null ? null : `سرعت: ${location.speed} متر بر ثانیه`,
      location.batteryLevel == null ? null : `باتری: ${location.batteryLevel}٪`,
    ]) {
      if (!value) continue;
      const line = document.createElement('div');
      line.textContent = value;
      details.append(line);
    }
    if (marker.getPopup()) marker.setPopupContent(details);
    else marker.bindPopup(details);
  }
  protected saveCustomer(): void {
    const position = this.clickedLocation();
    if (position) this.createCustomer.emit(position);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    if (this.signalTimer) clearTimeout(this.signalTimer);
    if (this.hubConnection) {
      this.hubConnection.stop();
    }
    this.map?.remove();
  }
}

interface TrackedLocation {
  visitorId: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
  receivedAt?: string;
  isOnline: boolean;
  accuracy?: number;
  speed?: number;
  batteryLevel?: number;
  visitorName?: string;
  teamName?: string;
  supervisorName?: string;
  zoneName?: string;
}
