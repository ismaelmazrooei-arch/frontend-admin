import { Component, OnInit, OnDestroy } from '@angular/core';
import * as L from 'leaflet';
import * as signalR from '@microsoft/signalr';

@Component({
  selector: 'app-map',
  standalone: true,
  template: `
    <div style="position: relative;">
      <div id="map" style="height: 600px; width: 100%; border-radius: 10px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);"></div>
      
      @if (clickedLocation) {
        <div style="position: absolute; top: 10px; left: 10px; background: white; padding: 15px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.2); z-index: 1000; direction: rtl;">
          <p><strong>موقعیت انتخاب شده:</strong></p>
          <p>عرض: {{ clickedLocation.lat }}</p>
          <p>طول: {{ clickedLocation.lng }}</p>
          <button (click)="saveCustomer()" style="background: #3498db; color: white; border: none; padding: 8px 15px; border-radius: 5px; cursor: pointer;">ثبت مشتری در این نقطه</button>
        </div>
      }
    </div>
  `,
  styles: [`
    #map { border-radius: 10px; }
  `]
})
export class MapComponent implements OnInit, OnDestroy {
  private map!: L.Map;
  private hubConnection!: signalR.HubConnection;
  private markers = new Map<string, L.Marker>();
  
  clickedLocation: { lat: number, lng: number } | null = null;
  private tempMarker!: L.Marker;

  ngOnInit(): void {
    // رفع مشکل آیکون‌های Leaflet با استفاده از تصاویر لوکال
    const iconRetinaUrl = 'assets/marker-icon-2x.png';
    const iconUrl = 'assets/marker-icon.png';
    const shadowUrl = 'assets/marker-shadow.png';
  
   

    this.initMap();
    this.startSignalRConnection();
  }

  private initMap(): void {
    this.map = L.map('map').setView([35.6892, 51.3890], 12);

    // استفاده از سرور آینه برای لود شدن تصویر نقشه در ایران
  // استفاده از سرور CartoDB که در ایران قابل دسترسی است
// استفاده از نقشه نشان (قابل دسترسی در ایران)
L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(this.map);
    this.map.on('click', (e: L.LeafletMouseEvent) => {
      this.clickedLocation = { lat: e.latlng.lat, lng: e.latlng.lng };
      
      if (this.tempMarker) {
        this.map.removeLayer(this.tempMarker);
      }

      this.tempMarker = L.marker([e.latlng.lat, e.latlng.lng]).addTo(this.map)
        .bindPopup('ثبت مشتری جدید').openPopup();
    });
  }

  private startSignalRConnection(): void {
    this.hubConnection = new signalR.HubConnectionBuilder()
      .withUrl('http://localhost:5026/hubs/tracking')
      .withAutomaticReconnect()
      .build();

    this.hubConnection.on('ReceiveLocation', (userId: string, lat: number, lng: number) => {
      this.updateMarker(userId, lat, lng);
    });

    this.hubConnection.start()
      .then(() => console.log('SignalR Connected'))
      .catch(err => console.error('Error while starting connection: ' + err));
  }

private updateMarker(userId: string, lat: number, lng: number): void {
  if (this.markers.has(userId)) {
    this.markers.get(userId)!.setLatLng([lat, lng]);
  } else {
    // استفاده از آیکون آنلاین (مثلاً از CDN)
    const onlineIcon = L.icon({
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      iconSize: [25, 41],
      iconAnchor: [12, 41],
      popupAnchor: [1, -34],
      shadowSize: [41, 41]
    });

    const marker = L.marker([lat, lng], { icon: onlineIcon }).addTo(this.map)
      .bindPopup(`ویزیتور: ${userId}`);
    this.markers.set(userId, marker);
  }
}
  saveCustomer(): void {
    if (!this.clickedLocation) return;
    
    const lat = this.clickedLocation.lat;
    const lng = this.clickedLocation.lng;
    
    console.log('Saving customer at:', lat, lng);
    alert(`مشتری در مختصات ${lat}, ${lng} ثبت خواهد شد.`);
    
    this.clickedLocation = null;
    if (this.tempMarker) {
      this.map.removeLayer(this.tempMarker);
    }
  }

  ngOnDestroy(): void {
    if (this.hubConnection) {
      this.hubConnection.stop();
    }
  }
}