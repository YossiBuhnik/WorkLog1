'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { collection, getDocs } from 'firebase/firestore';
import { Cake, ChevronLeft, ChevronRight, Plus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { db } from '@/lib/firebase/firebase';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTranslation } from '@/lib/hooks/useTranslation';
import { useLanguage } from '@/lib/contexts/LanguageContext';
import { getBirthdays, Birthday } from '@/lib/firebase/birthdays';
import {
  getReinforcementsBetween, getSignupsBetween, coverageFor, dateKey, daysOf, Reinforcement, Signup,
} from '@/lib/firebase/reinforcements';
import { hebrewBirthdayDays, hebrewDaysOfMonth, hebrewLabel, hebrewMonthLabel } from '@/lib/hebrewDate';

const localeOf = (language: string) => (language === 'he' ? 'he-IL' : language === 'ar' ? 'ar' : 'en-GB');

interface DayEvents {
  birthdays: { userId: string; name: string; hebrew: boolean }[];
  reinforcements: { r: Reinforcement; missingHours: number }[];
}

export default function CalendarPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const { t } = useTranslation();
  const { language, dir } = useLanguage();
  const locale = localeOf(language);
  const today = new Date();

  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [selected, setSelected] = useState(today.getDate());
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [birthdays, setBirthdays] = useState<Birthday[]>([]);
  const [reinforcements, setReinforcements] = useState<Reinforcement[]>([]);
  const [signups, setSignups] = useState<Signup[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login');
  }, [loading, user, router]);

  // Names + birthdays: once
  useEffect(() => {
    if (!user) return;
    Promise.all([getDocs(collection(db, 'users')), getBirthdays()])
      .then(([usersSnap, list]) => {
        setNames(new Map(usersSnap.docs.map((d) => [d.id, (d.data().displayName || d.data().email || '') as string])));
        setBirthdays(list);
      })
      .catch((error) => console.error('Error loading birthdays:', error));
  }, [user]);

  // Reinforcements of the shown month
  useEffect(() => {
    if (!user) return;
    const first = dateKey(new Date(year, month, 1));
    const last = dateKey(new Date(year, month + 1, 0));
    setLoadingData(true);
    Promise.all([getReinforcementsBetween(first, last), getSignupsBetween(first, last)])
      .then(([rs, ss]) => {
        setReinforcements(rs);
        setSignups(ss);
      })
      .catch((error) => {
        console.error('Error loading calendar:', error);
        toast.error(t('calendar.load.failed'));
      })
      .finally(() => setLoadingData(false));
  }, [user, year, month, t]);

  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Events by day of the month (1-31)
  const events = useMemo(() => {
    const map = new Map<number, DayEvents>();
    const at = (day: number) => {
      if (!map.has(day)) map.set(day, { birthdays: [], reinforcements: [] });
      return map.get(day)!;
    };
    const hebrewDays = hebrewDaysOfMonth(year, month);
    birthdays.forEach((b) => {
      const name = names.get(b.userId);
      if (!name) return; // deleted user
      if (b.month === month + 1 && b.day <= daysInMonth) at(b.day).birthdays.push({ userId: b.userId, name, hebrew: false });
      hebrewBirthdayDays({ day: b.hebrewDay, month: b.hebrewMonth }, year, month, hebrewDays)
        .forEach((day) => at(day).birthdays.push({ userId: b.userId, name, hebrew: true }));
    });
    reinforcements.forEach((r) => {
      daysOf(r).forEach((key) => {
        const [y, m, d] = key.split('-').map(Number);
        if (y !== year || m !== month + 1) return;
        const daySignups = signups.filter((s) => s.reinforcementId === r.id && s.date === key);
        at(d).reinforcements.push({ r, missingHours: coverageFor(r, daySignups).missingHours });
      });
    });
    return map;
  }, [birthdays, names, reinforcements, signups, year, month, daysInMonth]);

  const moveMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
    const isThisMonth = next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth();
    setSelected(isThisMonth ? today.getDate() : 1);
  };

  // Sunday-first week, like the Israeli work week
  const firstWeekday = new Date(year, month, 1).getDay();
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 7 + i).toLocaleDateString(locale, { weekday: 'narrow' })
  );
  const selectedDate = new Date(year, month, selected);
  const selectedEvents = events.get(selected) || { birthdays: [], reinforcements: [] };
  const isToday = (day: number) =>
    day === today.getDate() && month === today.getMonth() && year === today.getFullYear();
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;

  const openThisMonth = useMemo(() => {
    const todayKey = dateKey(today);
    return reinforcements
      .filter((r) => r.status === 'open' && r.endDate >= todayKey)
      .map((r) => {
        const missing = daysOf(r)
          .filter((key) => key >= todayKey)
          .reduce((sum, key) => sum + coverageFor(r, signups.filter((s) => s.reinforcementId === r.id && s.date === key)).missingHours, 0);
        return { r, missing: Math.round(missing * 10) / 10 };
      })
      .filter((x) => x.missing > 0)
      .sort((a, b) => a.r.startDate.localeCompare(b.r.startDate));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reinforcements, signups]);

  if (loading || !user) {
    return <div className="h-96 rounded-3xl bg-slate-200/70 animate-pulse" />;
  }

  const fmtShort = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t('calendar.title')}</h1>
          <p className="text-sm text-slate-500">{t('calendar.subtitle')}</p>
        </div>
        <Link
          href={`/calendar/reinforcement/new?date=${dateKey(selectedDate)}`}
          className="hidden sm:inline-flex btn-brand"
        >
          <Plus className="h-4 w-4" />
          {t('reinforcement.new')}
        </Link>
      </div>

      {/* Month grid */}
      <section className="rounded-3xl bg-white p-4 sm:p-6 shadow-soft ring-1 ring-slate-100">
        <div className="flex items-center justify-between">
          <button onClick={() => moveMonth(-1)} className="p-2 rounded-xl text-slate-500 hover:bg-slate-100" aria-label={t('calendar.prev')}>
            <Prev className="h-5 w-5" />
          </button>
          <div className="text-center">
            <p className="text-lg font-semibold text-slate-900">
              {new Date(year, month, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
            </p>
            <p className="text-xs text-slate-500">
              {hebrewMonthLabel(new Date(year, month, 1))} – {hebrewMonthLabel(new Date(year, month, daysInMonth))}
            </p>
          </div>
          <button onClick={() => moveMonth(1)} className="p-2 rounded-xl text-slate-500 hover:bg-slate-100" aria-label={t('calendar.next')}>
            <Next className="h-5 w-5" />
          </button>
        </div>

        <div className={`mt-4 grid grid-cols-7 gap-1 text-center ${loadingData ? 'opacity-60' : ''}`}>
          {weekdays.map((w, i) => (
            <div key={i} className="pb-1 text-xs font-medium text-slate-400">{w}</div>
          ))}
          {Array.from({ length: firstWeekday }, (_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const ev = events.get(day);
            const sel = day === selected;
            const hasBirthday = !!ev?.birthdays.length;
            const help = ev?.reinforcements || [];
            const needsHelp = help.some((x) => x.r.status === 'open' && x.missingHours > 0);
            const covered = help.length > 0 && !needsHelp;
            return (
              <button
                key={day}
                onClick={() => setSelected(day)}
                className={`relative h-12 sm:h-16 rounded-xl text-sm font-medium transition-colors ${
                  sel ? 'bg-brand-navy text-white shadow-sm' : 'text-slate-700 hover:bg-brand-blue-light'
                } ${isToday(day) && !sel ? 'ring-2 ring-brand-blue' : ''}`}
              >
                <span className="block pt-1.5 sm:pt-2.5">{day}</span>
                <span className="absolute inset-x-0 bottom-1.5 flex justify-center gap-1">
                  {hasBirthday && <span className={`h-1.5 w-1.5 rounded-full ${sel ? 'bg-pink-300' : 'bg-pink-500'}`} />}
                  {needsHelp && <span className={`h-1.5 w-1.5 rounded-full ${sel ? 'bg-orange-300' : 'bg-orange-500'}`} />}
                  {covered && <span className={`h-1.5 w-1.5 rounded-full ${sel ? 'bg-emerald-300' : 'bg-emerald-500'}`} />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-pink-500" />{t('calendar.legend.birthday')}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-orange-500" />{t('calendar.legend.needs.help')}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />{t('calendar.legend.covered')}</span>
        </div>
      </section>

      {/* Selected day */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-500">
          {selectedDate.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
          <span className="font-normal"> · {hebrewLabel(selectedDate)}</span>
        </h2>

        {selectedEvents.birthdays.length === 0 && selectedEvents.reinforcements.length === 0 && (
          <p className="rounded-2xl bg-white/60 p-4 text-sm text-slate-500 ring-1 ring-slate-100">{t('calendar.day.empty')}</p>
        )}

        {selectedEvents.birthdays.map((b) => (
          <div key={`${b.userId}-${b.hebrew}`} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-soft ring-1 ring-slate-100">
            <span className="h-11 w-11 shrink-0 rounded-xl bg-pink-50 text-pink-600 flex items-center justify-center">
              <Cake className="h-5 w-5" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-slate-900" dir="auto">{t('birthday.of').replace('{name}', b.name)}</p>
              <p className="text-sm text-slate-500">{t('birthday.wish')}</p>
            </div>
            <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ring-1 bg-pink-50 text-pink-700 ring-pink-200">
              {t(b.hebrew ? 'birthday.hebrew' : 'birthday.gregorian')}
            </span>
          </div>
        ))}

        {selectedEvents.reinforcements.map(({ r, missingHours }) => (
          <ReinforcementRow key={r.id} r={r} missingHours={missingHours} t={t} />
        ))}

        <Link
          href={`/calendar/reinforcement/new?date=${dateKey(selectedDate)}`}
          className="sm:hidden flex items-center justify-center gap-2 rounded-2xl bg-brand-navy px-4 py-3.5 font-medium text-white shadow-sm active:scale-[0.99]"
        >
          <Plus className="h-5 w-5" />
          {t('reinforcement.new')}
        </Link>
      </section>

      {/* Open requests that still need people */}
      {openThisMonth.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-orange-700">{t('calendar.open.title')}</h2>
          {openThisMonth.map(({ r, missing }) => (
            <ReinforcementRow
              key={r.id}
              r={r}
              missingHours={missing}
              t={t}
              dates={r.startDate === r.endDate ? fmtShort(r.startDate) : `${fmtShort(r.startDate)} – ${fmtShort(r.endDate)}`}
            />
          ))}
        </section>
      )}
    </div>
  );
}

function ReinforcementRow({
  r, missingHours, t, dates,
}: { r: Reinforcement; missingHours: number; t: (key: string) => string; dates?: string }) {
  const closed = r.status === 'closed';
  return (
    <Link
      href={`/calendar/reinforcement/${r.id}`}
      className="flex items-start gap-3 rounded-2xl bg-white p-4 shadow-soft ring-1 ring-slate-100 hover:ring-brand-blue/30 transition"
    >
      <span className="h-11 w-11 shrink-0 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center">
        <Users className="h-5 w-5" />
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className="font-semibold text-slate-900" dir="auto">{t('reinforcement.title')} · {r.projectName}</p>
          {closed ? (
            <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ring-1 bg-slate-100 text-slate-600 ring-slate-200">{t('reinforcement.closed')}</span>
          ) : missingHours > 0 ? (
            <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ring-1 bg-red-50 text-red-700 ring-red-200">
              {t('reinforcement.missing.hours').replace('{n}', String(missingHours))}
            </span>
          ) : (
            <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ring-1 bg-emerald-50 text-emerald-800 ring-emerald-200">{t('reinforcement.covered')}</span>
          )}
        </div>
        <p className="text-sm text-slate-600 mt-0.5">
          {dates ? `${dates} · ` : ''}{t(r.shift === 'night' ? 'reinforcement.night' : 'reinforcement.day')} <bdi dir="ltr">{r.from}–{r.to}</bdi> · {t('reinforcement.people.short').replace('{n}', String(r.people))}
        </p>
        <p className="text-sm text-slate-500 truncate" dir="auto">{t('reinforcement.asked.by').replace('{name}', r.createdByName)}</p>
      </div>
    </Link>
  );
}
