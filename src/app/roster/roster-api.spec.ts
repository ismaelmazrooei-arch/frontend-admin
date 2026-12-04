import { describe, expect, it } from 'vitest';
import { rosterQuery } from './roster-api';

describe('rosterQuery', () => {
  it('keeps the active, team and name filters with the requested page', () => {
    const query = rosterQuery({ search: ' ویزیتور ', active: 'false', teamId: 'team-one' }, 3);
    expect(query.get('search')).toBe('ویزیتور');
    expect(query.get('active')).toBe('false');
    expect(query.get('teamId')).toBe('team-one');
    expect(query.get('page')).toBe('3');
  });

  it('omits empty optional filters', () => {
    expect(rosterQuery({ search: ' ', active: '', teamId: '' }, 1).toString()).toBe('page=1');
  });
});
