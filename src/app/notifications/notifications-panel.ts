import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HubConnection, HubConnectionBuilder } from '@microsoft/signalr';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
}

interface Feed { items: Notification[]; unreadCount: number; totalCount: number }

@Component({
  selector: 'app-notifications-panel',
  imports: [DatePipe, FormsModule],
  templateUrl: './notifications-panel.html',
  styleUrl: './notifications-panel.css',
})
export class NotificationsPanel implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly feed = signal<Feed>({ items: [], unreadCount: 0, totalCount: 0 });
  protected readonly busy = signal(false);
  protected readonly status = signal('');
  protected unread = false;
  protected page = 1;
  protected title = '';
  protected message = '';
  protected targetType: 'userId' | 'teamId' | 'role' = 'userId';
  protected target = '';
  protected type = 0;
  private requestId?: string;
  private connection?: HubConnection;
  private timer?: ReturnType<typeof setInterval>;
  private loadVersion = 0;

  ngOnInit(): void {
    void this.load();
    this.connection = new HubConnectionBuilder().withUrl('/hubs/notifications', {
      accessTokenFactory: () => firstValueFrom(this.auth.accessToken()),
    }).withAutomaticReconnect().build();
    this.connection.on('NotificationsChanged', () => this.load());
    this.connection.onreconnected(() => this.load());
    void this.connection.start().then(() => this.load()).catch(() => undefined);
    this.timer = setInterval(() => void this.load(), 30_000);
    window.addEventListener('online', this.refresh);
  }

  ngOnDestroy(): void {
    this.loadVersion++;
    window.removeEventListener('online', this.refresh);
    if (this.timer) clearInterval(this.timer);
    void this.connection?.stop();
  }

  private readonly refresh = () => void this.load();

  protected async load(): Promise<void> {
    const version = ++this.loadVersion;
    try {
      const feed = await firstValueFrom(this.auth.request<Feed>('GET', `/notifications?unread=${this.unread}&page=${this.page}`));
      if (version === this.loadVersion) this.feed.set(feed);
    } catch {
      if (version === this.loadVersion) this.status.set('اتصال به اعلان‌ها برقرار نشد.');
    }
  }

  protected async read(id?: string): Promise<void> {
    await this.change(async () => {
      await firstValueFrom(this.auth.request<void>('PUT', id ? `/notifications/${id}/read` : '/notifications/read-all'));
      this.page = 1;
      await this.load();
    });
  }

  protected async send(): Promise<void> {
    await this.change(async () => {
      this.requestId ??= crypto.randomUUID();
      const result = await firstValueFrom(this.auth.request<{ createdCount: number }>('POST', '/notifications', {
        requestId: this.requestId, type: this.type, title: this.title.trim(),
        message: this.message.trim(), [this.targetType]: this.target.trim(),
      }));
      this.status.set(result.createdCount ? 'اعلان ثبت شد.' : 'این درخواست قبلاً ثبت شده است.');
      this.title = this.message = '';
      this.requestId = undefined;
      await this.load();
    });
  }

  private async change(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.status.set('');
    try {
      await action();
    } catch {
      this.status.set('عملیات اعلان انجام نشد.');
    } finally {
      this.busy.set(false);
    }
  }
}
