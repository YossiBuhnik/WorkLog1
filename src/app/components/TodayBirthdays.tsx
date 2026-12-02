'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { collection, getDocs } from 'firebase/firestore';
import { Cake, ChevronLeft, ChevronRight } from 'lucide-react';
import { db } from '@/lib/firebase/firebase';
import { getBirthdays } from '@/lib/firebase/birthdays';
import { hebrewBirthdayDays, hebrewDaysOfMonth } from '@/lib/hebrewDate';
import { useTranslation } from '@/lib/hooks/useTranslation';
import { useLanguage } from '@/lib/contexts/LanguageContext';

/** Home page card: whose birthday is today (Gregorian or Hebrew date). Hidden when there is none. */
export default function TodayBirthdays() {
  const { t } = useTranslation();
  const { dir } = useLanguage();
  const [people, setPeople] = useState<{ name: string; hebrew: boolean }[]>([]);
  const Chevron = dir === 'rtl' ? ChevronLeft : ChevronRight;

  useEffect(() => {
    const today = new Date();
    Promise.all([getBirthdays(), getDocs(collection(db, 'users'))])
      .then(([list, usersSnap]) => {
        const names = new Map(usersSnap.docs.map((d) => [d.id, (d.data().displayName || '') as string]));
        const days = hebrewDaysOfMonth(today.getFullYear(), today.getMonth());
        const result: { name: string; hebrew: boolean }[] = [];
        list.forEach((b) => {
          const name = names.get(b.userId);
          if (!name) return;
          if (b.month === today.getMonth() + 1 && b.day === today.getDate()) result.push({ name, hebrew: false });
          if (hebrewBirthdayDays({ day: b.hebrewDay, month: b.hebrewMonth }, today.getFullYear(), today.getMonth(), days).includes(today.getDate())) {
            result.push({ name, hebrew: true });
          }
        });
        setPeople(result);
      })
      .catch((error) => console.error('Error loading birthdays:', error));
  }, []);

  if (people.length === 0) return null;

  return (
    <Link
      href="/calendar"
      className="flex items-center gap-3 rounded-2xl bg-pink-50 ring-1 ring-pink-200 p-4 hover:bg-pink-100/70 transition-colors"
    >
      <span className="h-11 w-11 shrink-0 rounded-xl bg-white text-pink-600 flex items-center justify-center ring-1 ring-pink-200">
        <Cake className="h-5 w-5" />
      </span>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-slate-900">{t('birthday.today.title')} 🎉</p>
        <p className="text-sm text-pink-900/80" dir="auto">
          {people.map((p) => `${p.name}${p.hebrew ? ` (${t('birthday.hebrew')})` : ''}`).join(' · ')}
        </p>
      </div>
      <Chevron className="h-5 w-5 text-pink-600" />
    </Link>
  );
}
