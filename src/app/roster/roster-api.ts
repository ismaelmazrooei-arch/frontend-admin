import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import type { Page } from '../gis/zones-api';

export type RosterSection = 'visitors' | 'supervisors' | 'teams';
export type MemberSection = Exclude<RosterSection, 'teams'>;
export interface FieldOption { id: string; name: string }
export interface FieldOptions { teams: FieldOption[]; supervisors: FieldOption[]; zones: FieldOption[] }
export interface TeamDetail {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  supervisorId: string | null;
  supervisorName: string | null;
  visitorCount: number;
  zoneIds: string[];
}
export interface FieldMember {
  id: string;
  username: string;
  fullName: string;
  phoneNumber: string;
  isActive: boolean;
  teamId: string | null;
  teamName: string | null;
  zoneIds: string[];
}
export interface RosterFilters { search: string; active: string; teamId: string }
interface MemberInput { fullName: string; phoneNumber: string | null; isActive: boolean; teamId: string | null }
interface TeamInput { name: string; code: string; isActive: boolean; supervisorId: string | null }
interface Registration { username: string; password: string; fullName: string; phoneNumber: string }

export function rosterQuery(filters: RosterFilters, page: number): URLSearchParams {
  const query = new URLSearchParams({ page: page.toString() });
  if (filters.search.trim()) query.set('search', filters.search.trim());
  if (filters.active) query.set('active', filters.active);
  if (filters.teamId) query.set('teamId', filters.teamId);
  return query;
}

@Injectable({ providedIn: 'root' })
export class RosterApi {
  private readonly auth = inject(AuthService);

  members(section: MemberSection, filters: RosterFilters, page: number) {
    return this.auth.request<Page<FieldMember>>('GET', `/${section}?${rosterQuery(filters, page)}`);
  }

  teams(filters: RosterFilters, page: number) {
    return this.auth.request<Page<TeamDetail>>('GET', '/teams?' + rosterQuery(filters, page));
  }

  member(section: MemberSection, id: string) {
    return this.auth.request<FieldMember>('GET', `/${section}/${id}`);
  }

  team(id: string) {
    return this.auth.request<TeamDetail>('GET', '/teams/' + id);
  }

  options() {
    return this.auth.request<FieldOptions>('GET', '/teams/options');
  }

  saveMember(section: MemberSection, id: string, input: MemberInput) {
    return this.auth.request<FieldMember>('PUT', `/${section}/${id}`, input);
  }

  saveTeam(id: string | undefined, input: TeamInput) {
    return this.auth.request<TeamDetail>(id ? 'PUT' : 'POST', id ? '/teams/' + id : '/teams', input);
  }

  assignZones(section: 'teams' | 'visitors', id: string, zoneIds: string[]) {
    return this.auth.request<void>('PUT', `/${section}/${id}/zones`, { zoneIds });
  }

  register(section: MemberSection, input: Registration) {
    return this.auth.request<{ id: string }>('POST', '/auth/staff', {
      ...input, role: section === 'visitors' ? 'Visitor' : 'Supervisor',
    });
  }
}
