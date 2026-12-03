import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MapComponent } from './components/map/map';


@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, MapComponent],
  templateUrl: './app.html', // به نام فایل html خودتان دقت کنید (ممکن است app.component.html باشد)
  styleUrl: './app.css'      // به نام فایل css خودتان دقت کنید
})
export class App {
  title = 'frontend-admin';
}