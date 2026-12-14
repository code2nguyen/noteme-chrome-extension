import { describe, expect, it } from 'vitest';
import { formatAgendaTime } from './today-agenda';

describe('formatAgendaTime', () => {
  it('keeps the end of day as 24:00 instead of wrapping to midnight', () => {
    expect(formatAgendaTime('24:00', '2026-11-20', '12h', 'en-US')).toBe('24:00');
  });

  it('formats ordinary times using the selected clock', () => {
    expect(formatAgendaTime('19:30', '2026-11-20', '24h', 'en')).toBe('19:30');
  });
});
