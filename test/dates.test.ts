import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from '../src/core/dates.js';

describe('dates', () => {
  it('are shown day/month/year', () => {
    const at = new Date(2026, 0, 5, 9, 7).getTime();
    expect(formatDate(at)).toBe('05/01/2026');
    expect(formatDateTime(at)).toBe('05/01/2026 09:07');
    expect(formatDateTime(new Date(2026, 11, 31, 23, 59))).toBe('31/12/2026 23:59');
  });
});
