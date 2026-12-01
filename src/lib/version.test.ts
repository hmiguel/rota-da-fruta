import { expect, test } from 'vitest';
import { calver } from './version.ts';

test('formats the commit time as a calendar version in Lisbon time', () => {
	expect(calver('2026-12-01T13:56:12Z')).toBe('2026.12.01-1356');
	// Summer time: UTC+1, and the day can roll over.
	expect(calver('2026-07-14T23:30:00Z')).toBe('2026.07.15-0030');
	expect(calver('2026-03-05T09:05:00+00:00')).toBe('2026.03.05-0905');
});

test('an unknown time gives no version rather than a wrong one', () => {
	expect(calver('')).toBe('');
	expect(calver('not a date')).toBe('');
});
