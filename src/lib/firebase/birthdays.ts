import { db } from './firebase';
import { collection, doc, getDocs, setDoc, deleteDoc, Timestamp } from 'firebase/firestore';
import { hebrewDayOf } from '../hebrewDate';

// Birthdays are kept in two collections so the year of birth stays private:
// - birthdays/{userId}  - day + month only (Gregorian and Hebrew). Every employee can read it (calendar).
// - birthdates/{userId} - the full date incl. year. Only the office can read or write it.

export interface Birthday {
  userId: string;
  month: number; // 1-12
  day: number;
  hebrewMonth: string; // English Hebrew-calendar month name, e.g. "Kislev" (see hebrewDate.ts)
  hebrewDay: number;
}

export const getBirthdays = async (): Promise<Birthday[]> => {
  const snapshot = await getDocs(collection(db, 'birthdays'));
  return snapshot.docs.map((d) => d.data() as Birthday);
};

/** Office only: full dates of birth (yyyy-mm-dd) by user id. */
export const getBirthdates = async (): Promise<Map<string, string>> => {
  const snapshot = await getDocs(collection(db, 'birthdates'));
  return new Map(snapshot.docs.map((d) => [d.id, d.data().date as string]));
};

/** Office: sets (yyyy-mm-dd) or removes (null) an employee's date of birth. */
export const setBirthdate = async (userId: string, date: string | null, officeUserId: string) => {
  if (!date) {
    await Promise.all([deleteDoc(doc(db, 'birthdays', userId)), deleteDoc(doc(db, 'birthdates', userId))]);
    return;
  }
  const [y, m, d] = date.split('-').map(Number);
  const hebrew = hebrewDayOf(new Date(y, m - 1, d));
  const meta = { updatedAt: Timestamp.now(), updatedBy: officeUserId };
  await Promise.all([
    setDoc(doc(db, 'birthdates', userId), { userId, date, ...meta }),
    setDoc(doc(db, 'birthdays', userId), {
      userId, month: m, day: d, hebrewMonth: hebrew.month, hebrewDay: hebrew.day, ...meta,
    }),
  ]);
};
