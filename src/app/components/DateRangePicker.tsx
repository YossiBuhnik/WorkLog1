'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTranslation } from '@/lib/hooks/useTranslation';
import { useLanguage } from '@/lib/contexts/LanguageContext';
import { hebrewDayOf, hebrewMonthLabel } from '@/lib/hebrewDate';

/** yyyy-mm-dd <-> local Date */
const toKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const dayCount = (from: string, to: string) =>
  Math.round((fromKey(to).getTime() - fromKey(from).getTime()) / 86400000) + 1;
const localeOf = (language: string) => (language === 'he' ? 'he-IL' : language === 'ar' ? 'ar' : 'en-GB');

/** Hebrew day of the month in letters (1-30): א׳ … ט״ו … ל׳ */
const ONES = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
const TENS = ['', 'י', 'כ', 'ל'];
const hebrewDayLetters = (n: number) => {
  if (n === 15) return 'ט״ו';
  if (n === 16) return 'ט״ז';
  const s = TENS[Math.floor(n / 10)] + ONES[n % 10];
  return s.length === 1 ? `${s}׳` : `${s.slice(0, -1)}״${s.slice(-1)}`;
};

interface Props {
  /** 'range' (default): first and last day. 'single': one day, the sheet closes on tap. */
  mode?: 'range' | 'single';
  start: string; // yyyy-mm-dd or ''
  /** Last day (range mode) */
  end?: string;
  onChange: (start: string, end: string) => void;
  /** Earliest / latest day that can be picked (yyyy-mm-dd) */
  min?: string;
  max?: string;
  /** Longest range in days */
  maxDays?: number;
  /** Show "n days" under the chosen range (default true) */
  showCount?: boolean;
  /** Month and year lists in the header, for dates far away (e.g. a date of birth) */
  yearSelect?: boolean;
  placeholder?: string;
  /** Classes for the field itself (default: the regular form field) */
  className?: string;
  ariaLabel?: string;
}

/**
 * A date field in the app's design: tap it, then tap the day (or the first and last day)
 * in a month grid - Sunday first, Hebrew dates under each day. Opens as a sheet on phones.
 */
export default function DateRangePicker({
  mode = 'range', start, end = '', onChange, min, max, maxDays, showCount = true, yearSelect, placeholder, className, ariaLabel,
}: Props) {
  const { t } = useTranslation();
  const { language, dir } = useLanguage();
  const locale = localeOf(language);
  const [open, setOpen] = useState(false);
  const single = mode === 'single';

  const fmt = (key: string) =>
    fromKey(key).toLocaleDateString(locale, yearSelect
      ? { day: 'numeric', month: 'numeric', year: 'numeric' }
      : { weekday: 'short', day: 'numeric', month: 'short' });
  const days = start && end ? dayCount(start, end) : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${className || 'field-input'} flex items-center gap-3 text-start`}
        aria-label={ariaLabel}
      >
        <CalendarDays className="h-5 w-5 shrink-0 text-brand-blue" />
        {start ? (
          <span className="flex-1 min-w-0 leading-snug">
            <span className="block font-medium text-slate-900">
              {single || start === end || !end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`}
            </span>
            {!single && showCount && days > 0 && (
              <span className="block text-xs text-slate-500">{days === 1 ? t('picker.one.day') : t('picker.days').replace('{n}', String(days))}</span>
            )}
          </span>
        ) : (
          <span className="flex-1 text-slate-400">{placeholder || t(single ? 'picker.placeholder.single' : 'picker.placeholder')}</span>
        )}
      </button>
      {open && (
        <DateSheet
          single={single}
          start={start}
          end={end || start}
          min={min}
          max={max}
          maxDays={maxDays}
          yearSelect={!!yearSelect}
          locale={locale}
          dir={dir}
          onClose={() => setOpen(false)}
          onDone={(s, e) => { onChange(s, e); setOpen(false); }}
        />
      )}
    </>
  );
}

function DateSheet({
  single, start, end, min, max, maxDays, yearSelect, locale, dir, onClose, onDone,
}: {
  single: boolean; start: string; end: string; min?: string; max?: string; maxDays?: number; yearSelect: boolean;
  locale: string; dir: string; onClose: () => void; onDone: (start: string, end: string) => void;
}) {
  const { t } = useTranslation();
  const todayKey = toKey(new Date());
  const anchor = start || (max && todayKey > max ? max : min && todayKey < min ? min : todayKey);
  const initial = fromKey(anchor);
  const [year, setYear] = useState(initial.getFullYear());
  const [month, setMonth] = useState(initial.getMonth());
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);
  // true while waiting for the second tap (the last day)
  const [pickingEnd, setPickingEnd] = useState(false);

  // Close with Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const moveMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  };

  const tap = (key: string) => {
    if (single) {
      onDone(key, key);
      return;
    }
    if (!pickingEnd || !from || key < from) {
      setFrom(key);
      setTo(key);
      setPickingEnd(true);
      return;
    }
    setTo(key);
    setPickingEnd(false);
  };

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay(); // Sunday first
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 7 + i).toLocaleDateString(locale, { weekday: 'narrow' }));
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;
  const canGoBack = !min || new Date(year, month, 1) > fromKey(min);
  const canGoForward = !max || new Date(year, month + 1, 1) <= fromKey(max);
  const count = from && to ? dayCount(from, to) : 0;
  const lastAllowed = pickingEnd && from && maxDays ? toKey(new Date(fromKey(from).getTime() + (maxDays - 1) * 86400000)) : '';
  // Short form (no weekday) so the summary fits next to the button on a phone
  const fmt = (key: string) => fromKey(key).toLocaleDateString(locale, { day: 'numeric', month: 'short' });

  // Year list for dates of birth: from 80 years back to the latest allowed year
  const lastYear = max ? fromKey(max).getFullYear() : new Date().getFullYear() + 2;
  const firstYear = min ? fromKey(min).getFullYear() : lastYear - 80;
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => lastYear - i);
  const months = Array.from({ length: 12 }, (_, i) => new Date(2024, i, 1).toLocaleDateString(locale, { month: 'long' }));

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40" onClick={onClose}>
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 pb-8 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto text-start"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t(single ? 'picker.title.single' : 'picker.title')}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">{t(single ? 'picker.title.single' : 'picker.title')}</h2>
          <button type="button" onClick={onClose} className="p-2 -m-2 rounded-xl text-slate-400 hover:bg-slate-100" aria-label={t('close')}>
            <X className="h-5 w-5" />
          </button>
        </div>

        {!single && (
          <p className="rounded-2xl bg-brand-blue-light/60 px-4 py-2.5 text-sm text-brand-navy">
            {pickingEnd ? t('picker.pick.end') : t('picker.pick.start')}
          </p>
        )}

        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => moveMonth(-1)} disabled={!canGoBack} className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label={t('calendar.prev')}>
            <Prev className="h-5 w-5" />
          </button>
          {yearSelect ? (
            <div className="flex flex-1 justify-center gap-2">
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="select-input" aria-label={t('picker.month')}>
                {months.map((name, i) => <option key={i} value={i}>{name}</option>)}
              </select>
              <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="select-input" aria-label={t('picker.year')}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          ) : (
            <div className="text-center">
              <p className="font-semibold text-slate-900">{new Date(year, month, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</p>
              <p className="text-xs text-slate-500">
                {hebrewMonthLabel(new Date(year, month, 1))} – {hebrewMonthLabel(new Date(year, month, daysInMonth))}
              </p>
            </div>
          )}
          <button type="button" onClick={() => moveMonth(1)} disabled={!canGoForward} className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label={t('calendar.next')}>
            <Next className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-y-1 text-center">
          {weekdays.map((w, i) => (
            <div key={i} className="pb-1 text-xs font-medium text-slate-400">{w}</div>
          ))}
          {Array.from({ length: firstWeekday }, (_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const date = new Date(year, month, i + 1);
            const key = toKey(date);
            const disabled = (!!min && key < min) || (!!max && key > max) || (!!lastAllowed && key > lastAllowed);
            const isStart = key === from;
            const isEnd = key === to;
            const inRange = !single && !!from && !!to && key >= from && key <= to;
            const edge = isStart || isEnd;
            return (
              <div
                key={key}
                className={`${inRange ? 'bg-brand-blue-light' : ''} ${inRange && isStart ? 'rounded-s-xl' : ''} ${inRange && isEnd ? 'rounded-e-xl' : ''}`}
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => tap(key)}
                  className={`w-full h-12 rounded-xl flex flex-col items-center justify-center leading-tight transition-colors ${
                    edge
                      ? 'bg-brand-navy text-white shadow-sm'
                      : disabled
                        ? 'text-slate-300'
                        : 'text-slate-700 hover:bg-brand-blue-light'
                  } ${key === todayKey && !edge ? 'ring-2 ring-inset ring-brand-blue' : ''}`}
                >
                  <span className="text-sm font-medium">{i + 1}</span>
                  <span className={`text-[10px] ${edge ? 'text-white/70' : disabled ? 'text-slate-300' : 'text-slate-400'}`}>
                    {hebrewDayLetters(hebrewDayOf(date).day)}
                  </span>
                </button>
              </div>
            );
          })}
        </div>

        {single ? (!yearSelect && (
          <button
            type="button"
            onClick={() => tap(todayKey)}
            disabled={(!!min && todayKey < min) || (!!max && todayKey > max)}
            className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-40"
          >
            {t('picker.today')}
          </button>
        )) : (
          <div className="flex items-center gap-3 pt-1">
            <p className="flex-1 min-w-0 text-sm text-slate-600">
              {from && (
                <>
                  <span className="font-medium text-slate-900">{from === to ? fmt(from) : `${fmt(from)} – ${fmt(to)}`}</span>
                  <span> · {count === 1 ? t('picker.one.day') : t('picker.days').replace('{n}', String(count))}</span>
                </>
              )}
            </p>
            <button
              type="button"
              disabled={!from}
              onClick={() => onDone(from, to || from)}
              className="rounded-2xl bg-brand-navy px-6 py-3 font-medium text-white shadow-sm hover:bg-brand-navy-dark disabled:opacity-40"
            >
              {t('picker.confirm')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
