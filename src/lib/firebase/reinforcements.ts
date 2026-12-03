import { db } from './firebase';
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, Timestamp, arrayUnion,
} from 'firebase/firestore';
import { createNotification, notifyManagers } from './firebaseUtils';
import { canSubmitRequests } from '../roles';

// "Reinforcement" (תגבור): an employee asks colleagues for help on a project for one or more days,
// within an hour range (e.g. a night shift 22:00-06:00) and with N people at every moment.
// Colleagues sign up for some days and hours. No manager approval - but managers and the office see it all.
// Signing up for hours that touch 18:00-06:00 creates a pending extra shift for the manager to approve.

export type ShiftKind = 'day' | 'night';

export interface Reinforcement {
  id: string;
  createdBy: string;
  createdByName: string;
  projectName: string;
  startDate: string; // yyyy-mm-dd
  endDate: string; // yyyy-mm-dd
  shift: ShiftKind;
  from: string; // HH:MM
  to: string; // HH:MM (earlier than `from` = ends the next morning)
  people: number;
  description: string;
  contact: string;
  /** Optional: address, coordinates or a Waze / Google Maps link */
  location?: string;
  /** Days inside the range that are not needed after all (yyyy-mm-dd), removed after publishing */
  skipDays?: string[];
  status: 'open' | 'closed';
  createdAt?: any;
}

export interface Signup {
  id: string;
  reinforcementId: string;
  userId: string;
  userName: string;
  date: string; // yyyy-mm-dd - the day of the shift (its start)
  from: string;
  to: string;
  extraShiftId: string | null;
  createdAt?: any;
}

// ---------- time helpers ----------

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
export const fromMinutes = (minutes: number) => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Length of the shift in minutes (a shift that ends at or before it starts runs past midnight). */
export const shiftLength = (r: Pick<Reinforcement, 'from' | 'to'>) => {
  const len = toMinutes(r.to) - toMinutes(r.from);
  return len <= 0 ? len + 1440 : len;
};

/** A signup's hours as minutes from the start of the requested shift: [start, end]. */
export const signupOffsets = (r: Pick<Reinforcement, 'from' | 'to'>, s: Pick<Signup, 'from' | 'to'>) => {
  const base = toMinutes(r.from);
  let start = toMinutes(s.from) - base;
  if (start < 0) start += 1440;
  let end = toMinutes(s.to) - base;
  if (end <= 0) end += 1440;
  if (end <= start) end += 1440;
  return { start, end: Math.min(end, shiftLength(r)) };
};

/** Every day of the request, as yyyy-mm-dd, without the days that were removed. */
export const daysOf = (r: Pick<Reinforcement, 'startDate' | 'endDate'> & { skipDays?: string[] }) => {
  const skip = new Set(r.skipDays || []);
  const days: string[] = [];
  const [y, m, d] = r.startDate.split('-').map(Number);
  const cur = new Date(y, m - 1, d);
  for (let i = 0; i < 62; i++) {
    const key = dateKey(cur);
    if (key > r.endDate) break;
    if (!skip.has(key)) days.push(key);
    cur.setDate(cur.getDate() + 1);
  }
  return days;
};

export const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const parseKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

// ---------- coverage ----------

export interface Coverage {
  /** one row per needed person ("seat"), each with the signups placed on it */
  seats: { signup: Signup; start: number; end: number }[][];
  /** stretches (minutes from shift start) where fewer people than needed signed up */
  gaps: { start: number; end: number; missing: number }[];
  /** person-hours still missing (e.g. 4 = one person for 4 hours, or two for 2) */
  missingHours: number;
  length: number;
}

export const coverageFor = (r: Reinforcement, signups: Signup[]): Coverage => {
  const length = shiftLength(r);
  const placed = signups
    .map((signup) => ({ signup, ...signupOffsets(r, signup) }))
    .filter((p) => p.end > p.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);

  // Put each signup on the first seat that is free at its start time
  const seats: Coverage['seats'] = Array.from({ length: Math.max(1, r.people) }, () => []);
  placed.forEach((p) => {
    let seat = seats.find((row) => row.every((q) => q.end <= p.start || q.start >= p.end));
    if (!seat) {
      seat = [];
      seats.push(seat); // more volunteers than needed - shown as an extra row
    }
    seat.push(p);
  });

  // Sweep through the shift to find what is still missing
  const points = Array.from(new Set([0, length, ...placed.flatMap((p) => [p.start, p.end])]))
    .filter((x) => x >= 0 && x <= length)
    .sort((a, b) => a - b);
  const gaps: Coverage['gaps'] = [];
  let missingMinutes = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const count = placed.filter((p) => p.start <= a && p.end >= b).length;
    const missing = Math.max(0, r.people - count);
    if (missing > 0) {
      missingMinutes += missing * (b - a);
      const last = gaps[gaps.length - 1];
      if (last && last.end === a && last.missing === missing) last.end = b;
      else gaps.push({ start: a, end: b, missing });
    }
  }
  return { seats, gaps, missingHours: Math.round((missingMinutes / 60) * 10) / 10, length };
};

/**
 * True when the hours touch the evening/night (after 18:00 or before 06:00):
 * such hours count as an extra shift.
 */
export const isNightHours = (from: string, to: string) => {
  const start = toMinutes(from);
  let end = toMinutes(to);
  if (end <= start) end += 1440;
  // Night windows, in minutes from the signup day's midnight
  const windows = [[-360, 360], [1080, 1800], [2520, 3240]];
  return windows.some(([a, b]) => start < b && end > a);
};

// ---------- reads ----------

const R = 'reinforcements';
const S = 'reinforcementSignups';

/** Requests that touch the given range of days (yyyy-mm-dd). */
export const getReinforcementsBetween = async (fromKey: string, toKey: string) => {
  const snapshot = await getDocs(query(collection(db, R), where('endDate', '>=', fromKey)));
  return snapshot.docs
    .map((d) => ({ ...d.data(), id: d.id }) as Reinforcement)
    .filter((r) => r.startDate <= toKey);
};

export const getSignupsBetween = async (fromKey: string, toKey: string) => {
  const snapshot = await getDocs(query(collection(db, S), where('date', '>=', fromKey), where('date', '<=', toKey)));
  return snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as Signup);
};

export const getReinforcement = async (id: string) => {
  const snapshot = await getDoc(doc(db, R, id));
  return snapshot.exists() ? ({ ...snapshot.data(), id: snapshot.id } as Reinforcement) : null;
};

export const getSignupsFor = async (reinforcementId: string) => {
  const snapshot = await getDocs(query(collection(db, S), where('reinforcementId', '==', reinforcementId)));
  return snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as Signup);
};

// ---------- writes ----------

type NewReinforcement = Omit<Reinforcement, 'id' | 'status' | 'createdAt'>;

/** Creates the request and lets every other employee know (a failed notification does not fail it). */
export const createReinforcement = async (data: NewReinforcement) => {
  const ref = doc(collection(db, R));
  const now = Timestamp.now();
  await setDoc(ref, { ...data, id: ref.id, status: 'open', createdAt: now, updatedAt: now });
  try {
    const users = await getDocs(collection(db, 'users'));
    const recipients = users.docs
      .filter((u) => u.id !== data.createdBy && canSubmitRequests(u.data().roles))
      .map((u) => u.id);
    await Promise.all(recipients.map((userId) => createNotification({
      userId,
      title: 'Reinforcement needed',
      message: `${data.projectName} · ${data.startDate}`,
      relatedRequestId: ref.id,
      kind: 'reinforcement_new',
      params: { project: data.projectName, employeeName: data.createdByName, date: shortDate(data.startDate), from: data.from, to: data.to },
    })));
  } catch (error) {
    console.error('Error notifying employees:', error);
  }
  return ref.id;
};

export const setReinforcementStatus = (id: string, status: 'open' | 'closed') =>
  updateDoc(doc(db, R, id), { status, updatedAt: Timestamp.now() });

/**
 * Removes one day from a request (the requester, a manager or the office).
 * Anyone signed up for that day loses the signup (and its pending extra shift) and gets a notification.
 */
export const removeReinforcementDay = async (r: Reinforcement, date: string, daySignups: Signup[]) => {
  await updateDoc(doc(db, R, r.id), { skipDays: arrayUnion(date), updatedAt: Timestamp.now() });
  await Promise.all(daySignups.map(async (signup) => {
    await deleteDoc(doc(db, S, signup.id));
    if (signup.extraShiftId) {
      try {
        await updateDoc(doc(db, 'requests', signup.extraShiftId), { status: 'cancelled', updatedAt: Timestamp.now() });
      } catch (error) {
        console.error('Error cancelling the extra shift:', error);
      }
    }
    createNotification({
      userId: signup.userId,
      title: 'Reinforcement day removed',
      message: `${r.projectName} · ${signup.date}`,
      relatedRequestId: r.id,
      kind: 'reinforcement_day_removed',
      params: { project: r.projectName, date: shortDate(signup.date) },
    }).catch((error) => console.error('Error notifying worker:', error));
  }));
};

/**
 * Signs the user up for one day. Night hours first create a pending extra shift (the manager approves it),
 * so the signup can point to it. Returns the new signup.
 */
export const signUp = async (
  r: Reinforcement,
  user: { id: string; name: string },
  date: string,
  from: string,
  to: string
): Promise<Signup> => {
  let extraShiftId: string | null = null;
  if (isNightHours(from, to)) {
    const managers = await getDocs(query(collection(db, 'users'), where('roles', 'array-contains', 'manager')));
    const managerId = managers.docs.map((d) => d.id).find((id) => id !== user.id) || managers.docs[0]?.id || '';
    const shiftRef = doc(collection(db, 'requests'));
    const now = Timestamp.now();
    await setDoc(shiftRef, {
      id: shiftRef.id,
      type: 'extra_shift',
      employeeId: user.id,
      managerId,
      startDate: Timestamp.fromDate(parseKey(date)),
      projectName: `${r.projectName} · ${from}–${to}`,
      reinforcementId: r.id,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
    extraShiftId = shiftRef.id;
    try {
      await notifyManagers({
        title: 'New request',
        message: `${user.name}: extra_shift`,
        relatedRequestId: shiftRef.id,
        kind: 'request_submitted',
        params: { type: 'extra_shift', employeeName: user.name, date: shortDate(date) },
      }, user.id);
    } catch (error) {
      console.error('Error notifying manager:', error);
    }
  }

  const ref = doc(collection(db, S));
  const signup: Signup = {
    id: ref.id, reinforcementId: r.id, userId: user.id, userName: user.name, date, from, to, extraShiftId,
  };
  await setDoc(ref, { ...signup, createdAt: Timestamp.now() });

  if (r.createdBy !== user.id) {
    createNotification({
      userId: r.createdBy,
      title: 'Signed up',
      message: `${user.name}: ${from}-${to}`,
      relatedRequestId: r.id,
      kind: 'reinforcement_signup',
      params: { project: r.projectName, employeeName: user.name, date: shortDate(date), from, to },
    }).catch((error) => console.error('Error notifying requester:', error));
  }
  return signup;
};

/** Removes a signup, cancels its automatic extra shift and tells the requester. */
export const cancelSignup = async (r: Reinforcement, signup: Signup) => {
  await deleteDoc(doc(db, S, signup.id));
  if (signup.extraShiftId) {
    try {
      await updateDoc(doc(db, 'requests', signup.extraShiftId), { status: 'cancelled', updatedAt: Timestamp.now() });
    } catch (error) {
      console.error('Error cancelling the extra shift:', error);
    }
  }
  if (r.createdBy !== signup.userId) {
    createNotification({
      userId: r.createdBy,
      title: 'Signup cancelled',
      message: `${signup.userName}: ${signup.from}-${signup.to}`,
      relatedRequestId: r.id,
      kind: 'reinforcement_signoff',
      params: { project: r.projectName, employeeName: signup.userName, date: shortDate(signup.date), from: signup.from, to: signup.to },
    }).catch((error) => console.error('Error notifying requester:', error));
  }
};

/** yyyy-mm-dd -> 10.12 */
export const shortDate = (key: string) => {
  const [, m, d] = key.split('-').map(Number);
  return `${d}.${m}`;
};
