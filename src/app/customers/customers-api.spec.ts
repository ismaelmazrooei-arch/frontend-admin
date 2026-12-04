import { describe, expect, it } from 'vitest';
import { customerQuery } from './customers-api';

describe('customerQuery', () => {
  const filters = { search: 'آزمایش + مشتری', active: 'false', categoryId: 'category', zone: 'unassigned', sort: '-name' };

  it('preserves search text and sends unassigned as a separate filter', () => {
    const query = customerQuery(filters, 2);
    expect(query.get('search')).toBe(filters.search);
    expect(query.get('active')).toBe('false');
    expect(query.get('page')).toBe('2');
    expect(query.get('categoryId')).toBe('category');
    expect(query.get('sort')).toBe('-name');
    expect(query.get('unassigned')).toBe('true');
    expect(query.has('zoneId')).toBe(false);
  });

  it('sends an explicit zone id without also requesting unassigned customers', () => {
    const query = customerQuery({ ...filters, zone: 'zone', active: '', categoryId: '' });
    expect(query.get('zoneId')).toBe('zone');
    expect(query.has('unassigned')).toBe(false);
    expect(query.has('active')).toBe(false);
    expect(query.has('categoryId')).toBe(false);
  });
});
