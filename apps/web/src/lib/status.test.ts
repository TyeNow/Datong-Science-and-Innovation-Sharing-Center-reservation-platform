import { describe, expect, it } from 'vitest';
import { canSelfCancel, isBookable, mapUiReason, rejectedLabel, remainingSeats } from './status';

describe('status helpers', () => {
  it('maps UI reject reasons without calling safety a conflict', () => {
    expect(mapUiReason('safety')).toBe('SAFETY_REJECT');
    expect(rejectedLabel('SAFETY_REJECT')).toBe('已驳回-安全原因');
    expect(rejectedLabel('TIME_CONFLICT')).toBe('已驳回-时段冲突');
  });

  it('bookable requires open AND verified', () => {
    expect(isBookable({ open_status: 'open' })).toBe(true);
    expect(isBookable({ open_status: 'closed' })).toBe(false);
    expect(isBookable({ open_status: 'open', verification_status: 'pending_verification' })).toBe(true);
  });

  it('allows cancel at exactly 24h', () => {
    const start = new Date('2026-11-01T08:00:00+08:00');
    const now = new Date(start.getTime() - 24 * 60 * 60 * 1000);
    expect(canSelfCancel(start.toISOString(), now)).toBe(true);
    expect(canSelfCancel(start.toISOString(), new Date(now.getTime() + 1))).toBe(false);
  });

  it('does not invent remaining seats', () => {
    expect(remainingSeats({ capacity: 30, enrolled_count: 12 })).toBe(18);
    expect(remainingSeats({ capacity: 30, enrolled_count: 30, remaining: 0 })).toBe(0);
  });
});
