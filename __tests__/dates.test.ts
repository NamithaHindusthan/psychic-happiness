import { timeAgo, addDays, daysBetween, formatDay, monthGrid, parseISODate, shiftMonth, toISODate } from '@/lib/dates';

describe('dates', () => {
  it('round-trips ISO dates in local time', () => {
    expect(toISODate(parseISODate('2030-03-09'))).toBe('2030-03-09');
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2030-01-31', 1)).toBe('2030-02-01');
    expect(addDays('2030-12-31', 1)).toBe('2031-01-01');
    expect(addDays('2030-03-01', -1)).toBe('2030-02-28');
    expect(addDays('2032-03-01', -1)).toBe('2032-02-29');
  });
  it('counts days between, including over a daylight-saving change', () => {
    expect(daysBetween('2030-03-01', '2030-03-11')).toBe(10);
    expect(daysBetween('2030-03-30', '2030-04-02')).toBe(3);
    expect(daysBetween('2030-05-05', '2030-05-01')).toBe(-4);
  });
  it('formats friendly day names', () => {
    const today = '2030-06-10';
    expect(formatDay('2030-06-10', today)).toBe('Today');
    expect(formatDay('2030-06-11', today)).toBe('Tomorrow');
    expect(formatDay('2030-06-09', today)).toBe('Yesterday');
    expect(formatDay('2030-06-14', today)).toMatch(/^Fri 14 Jun$/);
    expect(formatDay('2031-01-02', today)).toMatch(/2031$/);
    expect(formatDay(null, today)).toBe('');
  });
  it('builds a 6x7 month grid that starts on Sunday and marks days outside the month', () => {
    const grid = monthGrid(2030, 0); // January 2030 starts on a Tuesday
    expect(grid).toHaveLength(6);
    grid.forEach((w) => expect(w).toHaveLength(7));
    expect(grid[0]![0]!.date).toBe('2029-12-30');
    expect(grid[0]![0]!.inMonth).toBe(false);
    expect(grid[0]![2]!.date).toBe('2030-01-01');
    expect(grid[0]![2]!.inMonth).toBe(true);
    const inMonth = grid.flat().filter((c) => c.inMonth);
    expect(inMonth).toHaveLength(31);
  });
  it('shifts months across years', () => {
    expect(shiftMonth(2030, 11, 1)).toEqual({ year: 2031, month: 0 });
    expect(shiftMonth(2030, 0, -1)).toEqual({ year: 2029, month: 11 });
  });
});

describe('timeAgo', () => {
  const now = new Date('2030-06-10T12:00:00Z');
  it('describes recent and older times', () => {
    expect(timeAgo('2030-06-10T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2030-06-10T11:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo('2030-06-10T09:00:00Z', now)).toBe('3 h ago');
    expect(timeAgo('2030-06-09T11:00:00Z', now)).toBe('1 day ago');
    expect(timeAgo('2030-06-07T09:00:00Z', now)).toBe('3 days ago');
  });
});
