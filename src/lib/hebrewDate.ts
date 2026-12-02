// Hebrew calendar dates, computed by the browser itself (Intl, "hebrew" calendar) - no library needed.

const enParts = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric' });
const heDayMonth = new Intl.DateTimeFormat('he-u-ca-hebrew', { day: 'numeric', month: 'long' });
const heMonth = new Intl.DateTimeFormat('he-u-ca-hebrew', { month: 'long' });

export interface HebrewDay {
  day: number;
  /** English month name as Intl gives it, e.g. "Kislev", "Adar", "Adar I", "Adar II" */
  month: string;
  year: number;
}

/** Hebrew day / month / year of a (local) date. */
export const hebrewDayOf = (date: Date): HebrewDay => {
  const parts = enParts.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return { day: Number(get('day')), month: get('month'), year: Number(get('year')) };
};

/** e.g. "23 בכסלו" */
export const hebrewLabel = (date: Date) => heDayMonth.format(date);

/** e.g. "כסלו" */
export const hebrewMonthLabel = (date: Date) => heMonth.format(date);

/** In a leap year Adar becomes Adar I + Adar II; the birthday of someone born in Adar is in Adar II. */
const sameHebrewMonth = (birthMonth: string, month: string, leapYear: boolean) => {
  if (birthMonth === month) return true;
  if (leapYear) return birthMonth === 'Adar' && month === 'Adar II';
  return (birthMonth === 'Adar I' || birthMonth === 'Adar II') && month === 'Adar';
};

/**
 * Days (1-31) of a Gregorian month (year, month 0-11) on which a Hebrew birthday falls.
 * `days` = hebrewDaysOfMonth(year, month), computed once per month.
 * If the birth day is the 30th and this year's month has only 29 days, it is celebrated on the 29th.
 */
export const hebrewBirthdayDays = (
  birth: Pick<HebrewDay, 'day' | 'month'>,
  year: number,
  month: number,
  days: HebrewDay[]
): number[] => {
  const result: number[] = [];
  days.forEach((d, i) => {
    if (!sameHebrewMonth(birth.month, d.month, isHebrewLeapYear(d.year))) return;
    if (d.day === birth.day) result.push(i + 1);
    else if (birth.day === 30 && d.day === 29 && hebrewDayOf(new Date(year, month, i + 2)).day !== 30) result.push(i + 1);
  });
  return result;
};

/** Leap years in the 19-year cycle: 3, 6, 8, 11, 14, 17, 19. */
export const isHebrewLeapYear = (year: number) => ((7 * year + 1) % 19) < 7;

/** hebrewDayOf() for every day of a Gregorian month (month 0-11). */
export const hebrewDaysOfMonth = (year: number, month: number): HebrewDay[] => {
  const count = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: count }, (_, i) => hebrewDayOf(new Date(year, month, i + 1)));
};
