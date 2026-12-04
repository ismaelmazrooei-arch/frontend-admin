import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import type { Page } from '../gis/zones-api';
import { FieldMember, FieldOption, FieldOptions, MemberSection, RosterApi, RosterSection, TeamDetail } from './roster-api';

type RosterRow = FieldMember | TeamDetail;

@Component({
  selector: 'app-roster-panel',
  imports: [ReactiveFormsModule],
  templateUrl: './roster-panel.html',
  styleUrl: './roster-panel.css',
})
export class RosterPanel implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(RosterApi);
  private readonly forms = inject(FormBuilder).nonNullable;
  private readonly destroyRef = inject(DestroyRef);
  protected readonly section = signal<RosterSection>(this.auth.can('Visitors.View') ? 'visitors' : 'teams');
  protected readonly page = signal<Page<RosterRow> | null>(null);
  protected readonly options = signal<FieldOptions>({ teams: [], supervisors: [], zones: [] });
  protected readonly selectedMember = signal<FieldMember | null>(null);
  protected readonly selectedTeam = signal<TeamDetail | null>(null);
  protected readonly visitorTeamZones = signal<string[]>([]);
  protected readonly editing = signal(false);
  protected readonly registering = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly filters = this.forms.group({ search: '', active: '', teamId: '' });
  protected readonly teamForm = this.forms.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    code: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]{1,48}$/)]],
    supervisorId: '', isActive: true,
  });
  protected readonly memberForm = this.forms.group({
    fullName: ['', [Validators.required, Validators.maxLength(150)]],
    phoneNumber: ['', Validators.maxLength(20)],
    teamId: '', isActive: true,
  });
  protected readonly zoneIds = this.forms.control<string[]>([]);
  protected readonly registration = this.forms.group({
    username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(100)]],
    password: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(100)]],
    fullName: ['', [Validators.required, Validators.maxLength(150)]],
    phoneNumber: ['', [Validators.required, Validators.maxLength(20)]],
  });

  ngOnInit(): void {
    this.load();
  }

  protected navigate(section: RosterSection): void {
    this.section.set(section);
    this.resetSelection();
    this.filters.reset();
    this.page.set(null);
    this.load();
  }

  protected load(page = 1, message = ''): void {
    const section = this.section();
    const filters = this.filters.getRawValue();
    const records: Observable<Page<RosterRow>> = section === 'teams'
      ? this.api.teams(filters, page) : this.api.members(section, filters, page);
    this.run(forkJoin({ records, options: this.auth.can('Teams.View') ? this.api.options() : of(this.options()) }), (data) => {
      this.page.set(data.records);
      this.options.set(data.options);
      this.message.set(message);
    });
  }

  protected open(id: string): void {
    const section = this.section();
    if (section === 'teams') {
      this.run(this.api.team(id), (team) => this.showTeam(team));
    } else {
      this.run(this.readMember(section, id), ({ member, zoneIds }) => this.showMember(member, zoneIds));
    }
  }

  protected canManage(): boolean {
    return !this.auth.isFieldScoped && this.auth.can('Teams.Manage') &&
      (this.section() !== 'visitors' || this.auth.can('Visitors.Manage'));
  }

  protected canAssignZones(): boolean {
    return this.canManage() && this.section() !== 'supervisors' && this.auth.can('Zones.Assign');
  }

  protected add(): void {
    this.resetSelection();
    if (this.section() === 'teams') this.editing.set(true);
    else this.registering.set(true);
  }

  protected saveTeam(): void {
    if (this.teamForm.invalid) return;
    const input = this.teamForm.getRawValue();
    this.run(this.api.saveTeam(this.selectedTeam()?.id, { ...input, supervisorId: input.supervisorId || null }), (team) => {
      this.showTeam(team);
      this.load(1, 'تیم ذخیره شد.');
    });
  }

  protected saveMember(): void {
    const section = this.section();
    const member = this.selectedMember();
    if (!member || section === 'teams' || this.memberForm.invalid) return;
    const input = this.memberForm.getRawValue();
    this.run(this.api.saveMember(section, member.id, {
      ...input, phoneNumber: input.phoneNumber.trim() || null,
      teamId: section === 'visitors' ? input.teamId || null : null,
    }).pipe(switchMap(() => this.readMember(section, member.id))), ({ member, zoneIds }) => {
      this.showMember(member, zoneIds);
      this.load(1, 'حساب به‌روز شد.');
    });
  }

  protected saveZones(): void {
    const section = this.section();
    if (section === 'supervisors') return;
    const id = section === 'teams' ? this.selectedTeam()?.id : this.selectedMember()?.id;
    if (!id) return;
    const zones = this.zoneIds.value;
    this.run(this.api.assignZones(section, id, zones), () => {
      if (section === 'teams') {
        this.selectedTeam.update((team) => team ? { ...team, zoneIds: zones } : null);
      } else {
        this.selectedMember.update((member) => member ? { ...member, zoneIds: zones } : null);
      }
      this.message.set('مناطق ذخیره شدند.');
    });
  }

  protected register(): void {
    const section = this.section();
    if (section === 'teams' || this.registration.invalid) return;
    this.run(this.api.register(section, this.registration.getRawValue()).pipe(
      switchMap(({ id }) => this.readMember(section, id)),
    ), ({ member, zoneIds }) => {
      this.registration.reset();
      this.showMember(member, zoneIds);
      this.load(1, 'حساب ایجاد شد.');
    });
  }

  protected zoneOptions(): FieldOption[] {
    const zones = this.options().zones;
    return this.section() === 'visitors' ? zones.filter((zone) => this.visitorTeamZones().includes(zone.id)) : zones;
  }

  protected zonesLabel(ids: string[]): string {
    const zones = this.options().zones;
    return ids.map((id) => zones.find((zone) => zone.id === id)?.name)
      .filter((name) => name !== undefined).join('، ') || '—';
  }

  protected isTeam(row: RosterRow): row is TeamDetail { return 'code' in row; }

  protected hasActiveSupervisor(id: string): boolean {
    return this.options().supervisors.some((supervisor) => supervisor.id === id);
  }

  protected resetSelection(): void {
    this.selectedMember.set(null);
    this.selectedTeam.set(null);
    this.editing.set(false);
    this.registering.set(false);
    this.teamForm.reset();
    this.memberForm.reset();
    this.registration.reset();
    this.zoneIds.reset();
    this.visitorTeamZones.set([]);
  }

  private readMember(section: MemberSection, id: string) {
    return this.api.member(section, id).pipe(
      switchMap((member) => section === 'visitors' && member.teamId && this.auth.can('Teams.View')
        ? this.api.team(member.teamId).pipe(map((team) => ({ member, zoneIds: team.zoneIds })))
        : of({ member, zoneIds: [] as string[] })),
    );
  }

  private showMember(member: FieldMember, zoneIds: string[]): void {
    this.resetSelection();
    this.selectedMember.set(member);
    this.visitorTeamZones.set(zoneIds);
    this.memberForm.setValue({
      fullName: member.fullName || member.username, phoneNumber: member.phoneNumber,
      teamId: member.teamId ?? '', isActive: member.isActive,
    });
    this.zoneIds.setValue([...member.zoneIds]);
  }

  private showTeam(team: TeamDetail): void {
    this.resetSelection();
    this.selectedTeam.set(team);
    this.teamForm.setValue({ name: team.name, code: team.code, supervisorId: team.supervisorId ?? '', isActive: team.isActive });
    this.zoneIds.setValue([...team.zoneIds]);
  }

  private run<T>(request: Observable<T>, success: (value: T) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set('');
    this.error.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (value) => {
        this.busy.set(false);
        success(value);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        this.error.set(status === 409 ? 'داده با یک رکورد موجود تداخل دارد.'
          : status === 400 ? 'مشخصات، تیم فعال و مناطق مجاز را بررسی کنید.'
          : 'عملیات انجام نشد. دسترسی و اتصال به سرور را بررسی کنید.');
      },
    });
  }
}
