'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import {
  ArrowLeft, ArrowRight, Check, ExternalLink, Hand, Loader2, Lock, MapPin, Moon, Navigation, Phone, Sun, Unlock, Users, X,
} from 'lucide-react';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTranslation } from '@/lib/hooks/useTranslation';
import { useLanguage } from '@/lib/contexts/LanguageContext';
import {
  getReinforcement, getSignupsFor, coverageFor, daysOf, fromMinutes, isNightHours, parseKey, shiftLength,
  signupOffsets, setReinforcementStatus, signUp, cancelSignup, removeReinforcementDay, toMinutes, dateKey, Reinforcement, Signup,
} from '@/lib/firebase/reinforcements';
import { locationLabel, locationLinks } from '@/lib/location';

// Unicode "left-to-right isolate" marks: keep a time range like 02:00–06:00 in order inside Hebrew text
const LRI = String.fromCharCode(0x2066);
const PDI = String.fromCharCode(0x2069);

const localeOf = (language: string) => (language === 'he' ? 'he-IL' : language === 'ar' ? 'ar' : 'en-GB');

export default function ReinforcementPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading } = useAuth();
  const { t } = useTranslation();
  const { language, dir } = useLanguage();
  const locale = localeOf(language);
  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft;

  const [r, setR] = useState<Reinforcement | null>(null);
  const [signups, setSignups] = useState<Signup[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [day, setDay] = useState<string>('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login');
  }, [loading, user, router]);

  const load = useCallback(async () => {
    const [request, list] = await Promise.all([getReinforcement(id), getSignupsFor(id)]);
    setR(request);
    setSignups(list);
    if (request) {
      setDay((current) => {
        if (current) return current;
        const todayKey = dateKey(new Date());
        return daysOf(request).find((d) => d >= todayKey) || request.startDate;
      });
    }
  }, [id]);

  useEffect(() => {
    if (!user) return;
    load()
      .catch((error) => {
        console.error('Error loading reinforcement:', error);
        toast.error(t('calendar.load.failed'));
      })
      .finally(() => setLoadingData(false));
  }, [user, load, t]);

  const days = useMemo(() => (r ? daysOf(r) : []), [r]);
  const coverageByDay = useMemo(() => {
    const map = new Map<string, ReturnType<typeof coverageFor>>();
    if (r) days.forEach((d) => map.set(d, coverageFor(r, signups.filter((s) => s.date === d))));
    return map;
  }, [r, days, signups]);

  if (loading || loadingData || !user) {
    return <div className="h-96 rounded-3xl bg-slate-200/70 animate-pulse" />;
  }
  if (!r) {
    return <p className="rounded-3xl bg-white p-10 text-center text-slate-500 shadow-soft">{t('reinforcement.not.found')}</p>;
  }

  const coverage = coverageByDay.get(day)!;
  const isOwner = r.createdBy === user.id;
  const isStaff = !!(user.roles?.includes('manager') || user.roles?.includes('office'));
  // The requester (or a manager / the office) may close the request; a signup is removed by its owner or by staff
  const canManage = isOwner || isStaff;
  const open = r.status === 'open';
  const totalMissing = Math.round(days.reduce((sum, d) => sum + (coverageByDay.get(d)?.missingHours || 0), 0) * 10) / 10;
  const daySignups = signups.filter((s) => s.date === day).sort((a, b) => signupOffsets(r, a).start - signupOffsets(r, b).start);
  const fmtDay = (key: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'numeric' }) =>
    parseKey(key).toLocaleDateString(locale, opts);
  const clock = (offset: number) => fromMinutes(toMinutes(r.from) + offset);

  // Hour marks on the coverage bar: start, every 2 hours (4 for long shifts), end
  const step = coverage.length > 720 ? 240 : 120;
  const ticks = Array.from({ length: Math.floor(coverage.length / step) + 1 }, (_, i) => i * step);
  if (ticks[ticks.length - 1] !== coverage.length) ticks.push(coverage.length);
  const pct = (minutes: number) => `${(minutes / coverage.length) * 100}%`;

  const toggleStatus = async () => {
    setBusy(true);
    try {
      await setReinforcementStatus(r.id, open ? 'closed' : 'open');
      setR({ ...r, status: open ? 'closed' : 'open' });
    } catch (error) {
      console.error('Error updating reinforcement:', error);
      toast.error(t('report.update.failed'));
    } finally {
      setBusy(false);
    }
  };

  // Days that can still be removed: open request, today or later, and never the last day left
  const canRemoveDays = canManage && open && days.length > 1;
  const todayKey = dateKey(new Date());

  const removeDay = async (d: string) => {
    const onDay = signups.filter((s) => s.date === d);
    let question = t('reinforcement.remove.day.confirm').replace('{day}', fmtDay(d));
    if (onDay.length) question += '\n' + t('reinforcement.remove.day.confirm.signups').replace('{n}', String(onDay.length));
    if (!window.confirm(question)) return;
    setBusy(true);
    try {
      await removeReinforcementDay(r, d, onDay);
      const skipDays = [...(r.skipDays || []), d];
      setR({ ...r, skipDays });
      setSignups((list) => list.filter((s) => s.date !== d));
      if (d === day) setDay(daysOf({ ...r, skipDays }).find((x) => x >= todayKey) || daysOf({ ...r, skipDays })[0]);
      toast.success(t('reinforcement.day.removed'));
    } catch (error) {
      console.error('Error removing day:', error);
      toast.error(t('report.update.failed'));
    } finally {
      setBusy(false);
    }
  };

  const removeSignup = async (signup: Signup) => {
    if (!window.confirm(t('reinforcement.cancel.confirm'))) return;
    setBusy(true);
    try {
      await cancelSignup(r, signup);
      setSignups((list) => list.filter((s) => s.id !== signup.id));
      toast.success(t('reinforcement.signup.cancelled'));
    } catch (error) {
      console.error('Error cancelling signup:', error);
      toast.error(t('report.update.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Link href="/calendar" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-brand-navy">
        <Back className="h-4 w-4" />
        {t('calendar.back')}
      </Link>

      {/* Request details */}
      <section className="rounded-3xl bg-white p-5 sm:p-7 shadow-soft ring-1 ring-slate-100 space-y-4">
        <div className="flex items-start gap-4">
          <span className="h-14 w-14 shrink-0 rounded-2xl flex items-center justify-center bg-orange-50 text-orange-600">
            <Users className="h-7 w-7" />
          </span>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900" dir="auto">{r.projectName}</h1>
            <p className="text-sm text-slate-500">{t('reinforcement.asked.by').replace('{name}', r.createdByName)}</p>
          </div>
          {!open ? (
            <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ring-1 bg-slate-100 text-slate-600 ring-slate-200">{t('reinforcement.closed')}</span>
          ) : totalMissing > 0 ? (
            <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ring-1 bg-red-50 text-red-700 ring-red-200">
              {t('reinforcement.missing.hours').replace('{n}', String(totalMissing))}
            </span>
          ) : (
            <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ring-1 bg-emerald-50 text-emerald-800 ring-emerald-200">{t('reinforcement.covered')}</span>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-2xl bg-slate-50 p-3">
            <dt className="text-slate-500">{t('dates')}</dt>
            <dd className="font-medium text-slate-900">
              {r.startDate === r.endDate ? fmtDay(r.startDate) : `${fmtDay(r.startDate)} – ${fmtDay(r.endDate)}`}
              {!!r.skipDays?.length && (
                <span className="block text-xs font-normal text-slate-500">
                  {t('reinforcement.without')}: {[...r.skipDays].sort().map((d) => fmtDay(d)).join(', ')}
                </span>
              )}
            </dd>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <dt className="text-slate-500 flex items-center gap-1">
              {r.shift === 'night' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              {t(r.shift === 'night' ? 'reinforcement.night' : 'reinforcement.day')}
            </dt>
            <dd className="font-medium text-slate-900"><bdi dir="ltr">{r.from}–{r.to}</bdi></dd>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <dt className="text-slate-500">{t('reinforcement.people')}</dt>
            <dd className="font-medium text-slate-900">{r.people}</dd>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <dt className="text-slate-500 flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{t('reinforcement.contact')}</dt>
            <dd className="font-medium text-slate-900 break-words" dir="auto">
              {/* Keep phone numbers in one piece and left-to-right */}
              {r.contact.split(/(\+?\d[\d-]{6,}\d)/).map((part, i) => (i % 2 ? <bdi key={i} dir="ltr" className="whitespace-nowrap">{part}</bdi> : part))}
            </dd>
          </div>
        </dl>
        <div className="rounded-2xl bg-slate-50 p-3 text-sm">
          <p className="text-slate-500">{t('reinforcement.description')}</p>
          <p className="font-medium text-slate-900 whitespace-pre-line" dir="auto">{r.description}</p>
        </div>
        {r.location && <LocationCard location={r.location} />}
      </section>

      {/* Coverage of one day */}
      <section className="rounded-3xl bg-white p-5 sm:p-7 shadow-soft ring-1 ring-slate-100 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">{t('reinforcement.coverage')}</h2>

        {days.length > 1 && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-2 pt-2 pb-1 [scrollbar-width:none]">
            {days.map((d) => {
              const full = (coverageByDay.get(d)?.missingHours || 0) === 0;
              const on = d === day;
              return (
                <div key={d} className="relative shrink-0">
                  <button
                    onClick={() => setDay(d)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition ${
                      on ? 'bg-brand-navy text-white ring-brand-navy' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'
                    }`}
                  >
                    {fmtDay(d)}
                    {full && <Check className={`h-3.5 w-3.5 ${on ? 'text-emerald-300' : 'text-emerald-600'}`} />}
                  </button>
                  {canRemoveDays && d >= todayKey && (
                    <button
                      onClick={() => removeDay(d)}
                      disabled={busy}
                      className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-white text-slate-500 ring-1 ring-slate-300 shadow-sm flex items-center justify-center hover:bg-red-50 hover:text-red-600 hover:ring-red-200 disabled:opacity-50"
                      aria-label={`${t('reinforcement.remove.day')} ${fmtDay(d)}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Time bar: runs in the reading direction (right to left in Hebrew) */}
        <div className="space-y-2">
          <div className="relative h-4 text-[11px] text-slate-400">
            {ticks.map((m, i) => {
              // first label hangs inward from the start edge, last one from the end edge, the rest are centred
              const shift = i === 0 ? '0%' : i === ticks.length - 1 ? '-100%' : '-50%';
              return (
                <span
                  key={m}
                  className="absolute"
                  style={{ insetInlineStart: pct(m), transform: `translateX(${dir === 'rtl' ? shift.replace('-', '') : shift})` }}
                >
                  {clock(m)}
                </span>
              );
            })}
          </div>
          {coverage.seats.map((seat, i) => (
            <div key={i} className="relative h-9 rounded-xl bg-red-50 ring-1 ring-red-100 overflow-hidden">
              {i >= r.people && <div className="absolute inset-0 bg-slate-50" />}
              {seat.map(({ signup, start, end }) => {
                const mine = signup.userId === user.id;
                return (
                  <div
                    key={signup.id}
                    className={`absolute inset-y-0.5 rounded-lg px-2 flex items-center justify-center text-xs font-medium text-white overflow-hidden whitespace-nowrap ${
                      mine ? 'bg-brand-blue' : 'bg-brand-navy'
                    }`}
                    style={{ insetInlineStart: `calc(${pct(start)} + 2px)`, width: `calc(${pct(end - start)} - 4px)` }}
                    title={`${signup.userName} ${signup.from}–${signup.to}`}
                    dir="auto"
                  >
                    {signup.userName.split(' ')[0]}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {coverage.gaps.length > 0 ? (
          <ul className="space-y-1">
            {coverage.gaps.map((g) => (
              <li key={g.start} className="text-sm text-red-700">
                {t(g.missing === 1 ? 'reinforcement.gap.one' : 'reinforcement.gap')
                  .replace('{from}', `${LRI}${clock(g.start)}`)
                  .replace('{to}', `${clock(g.end)}${PDI}`)
                  .replace('{n}', String(g.missing))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm font-medium text-emerald-700">{t('reinforcement.day.covered')}</p>
        )}

        {/* Who signed up for this day */}
        {daySignups.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-2xl ring-1 ring-slate-100">
            {daySignups.map((s) => {
              const mine = s.userId === user.id;
              return (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${mine ? 'bg-brand-blue' : 'bg-brand-navy'}`} />
                  <span className="flex-1 font-medium text-slate-900" dir="auto">{s.userName}{mine ? ` (${t('reinforcement.me')})` : ''}</span>
                  <span className="text-slate-600" dir="ltr">{s.from}–{s.to}</span>
                  {s.extraShiftId && (
                    <span className="hidden sm:inline rounded-full px-2 py-0.5 text-xs font-medium bg-violet-50 text-violet-700 ring-1 ring-violet-200">{t('extra.shift')}</span>
                  )}
                  {(mine || isStaff) && (
                    <button onClick={() => removeSignup(s)} disabled={busy} className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50" aria-label={t('cancel')}>
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {open && (
          <button
            onClick={() => setSheetOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-brand-navy px-4 py-3.5 font-medium text-white shadow-sm hover:bg-brand-navy-dark"
          >
            <Hand className="h-5 w-5" />
            {t('reinforcement.i.can')}
          </button>
        )}
        <p className="text-xs text-slate-500">{t('reinforcement.transparent.note')}</p>
      </section>

      {canManage && (
        <button onClick={toggleStatus} disabled={busy} className="btn-soft">
          {open ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
          {t(open ? 'reinforcement.close' : 'reinforcement.reopen')}
        </button>
      )}

      {sheetOpen && (
        <SignupSheet
          r={r}
          days={days}
          initialDay={day}
          coverageByDay={coverageByDay}
          mySignups={signups.filter((s) => s.userId === user.id)}
          onClose={() => setSheetOpen(false)}
          onDone={async (created) => {
            setSignups((list) => [...list, ...created]);
            setSheetOpen(false);
          }}
          user={{ id: user.id, name: user.displayName || user.email }}
          fmtDay={fmtDay}
          t={t}
        />
      )}
    </div>
  );
}

function SignupSheet({
  r, days, initialDay, coverageByDay, mySignups, onClose, onDone, user, fmtDay, t,
}: {
  r: Reinforcement;
  days: string[];
  initialDay: string;
  coverageByDay: Map<string, ReturnType<typeof coverageFor>>;
  mySignups: Signup[];
  onClose: () => void;
  onDone: (created: Signup[]) => void;
  user: { id: string; name: string };
  fmtDay: (key: string) => string;
  t: (key: string) => string;
}) {
  const todayKey = dateKey(new Date());
  const firstGap = coverageByDay.get(initialDay)?.gaps[0];
  const [chosen, setChosen] = useState<string[]>([initialDay]);
  const [whole, setWhole] = useState(!firstGap || (firstGap.start === 0 && firstGap.end === shiftLength(r)));
  const base = toMinutes(r.from);
  const [from, setFrom] = useState(firstGap ? fromMinutes(base + firstGap.start) : r.from);
  const [to, setTo] = useState(firstGap ? fromMinutes(base + firstGap.end) : r.to);
  const [saving, setSaving] = useState(false);

  const hoursFrom = whole ? r.from : from;
  const hoursTo = whole ? r.to : to;
  const night = isNightHours(hoursFrom, hoursTo);

  const toggleDay = (d: string) =>
    setChosen((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort()));

  const confirm = async () => {
    if (chosen.length === 0) {
      toast.error(t('reinforcement.error.no.days'));
      return;
    }
    // The chosen hours must be inside the requested range
    const { start, end } = signupOffsets(r, { from: hoursFrom, to: hoursTo });
    if (!whole && (start >= shiftLength(r) || end <= start || hoursFrom === hoursTo)) {
      toast.error(t('reinforcement.error.hours').replace('{from}', `${LRI}${r.from}`).replace('{to}', `${r.to}${PDI}`));
      return;
    }
    // No overlapping signups of the same person on the same day
    const clash = chosen.find((d) => mySignups.some((s) => {
      if (s.date !== d) return false;
      const o = signupOffsets(r, s);
      return o.start < end && start < o.end;
    }));
    if (clash) {
      toast.error(t('reinforcement.error.already').replace('{day}', fmtDay(clash)));
      return;
    }
    setSaving(true);
    try {
      const created: Signup[] = [];
      for (const d of chosen) created.push(await signUp(r, user, d, hoursFrom, hoursTo));
      toast.success(t(night ? 'reinforcement.signed.up.shift' : 'reinforcement.signed.up'));
      onDone(created);
    } catch (error) {
      console.error('Error signing up:', error);
      toast.error(t('error.submitting.request.try.again'));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40" onClick={onClose}>
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 pb-8 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
        <h2 className="text-lg font-semibold text-slate-900">{t('reinforcement.sheet.title')}</h2>

        {days.length > 1 && (
          <div>
            <p className="field-label">{t('reinforcement.sheet.days')}</p>
            <div className="flex flex-wrap gap-1.5">
              {days.map((d) => {
                const on = chosen.includes(d);
                const full = (coverageByDay.get(d)?.missingHours || 0) === 0;
                const past = d < todayKey;
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={past}
                    onClick={() => toggleDay(d)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition disabled:opacity-40 ${
                      on ? 'bg-brand-navy text-white ring-brand-navy' : 'bg-white text-slate-600 ring-slate-200'
                    }`}
                  >
                    {on && <Check className="h-3.5 w-3.5" />}
                    {fmtDay(d)}
                    {full && <span className={`text-xs ${on ? 'text-white/70' : 'text-emerald-600'}`}>({t('reinforcement.full')})</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <p className="field-label">{t('reinforcement.sheet.hours')}</p>
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1">
            {[true, false].map((value) => (
              <button
                key={String(value)}
                type="button"
                onClick={() => setWhole(value)}
                className={`rounded-xl py-2.5 text-sm font-medium transition ${
                  whole === value ? 'bg-white text-brand-navy shadow-sm' : 'text-slate-500'
                }`}
              >
                {value ? t('reinforcement.whole') : t('reinforcement.part')}
                {value && <bdi dir="ltr" className="block text-xs font-normal text-slate-500">{r.from}–{r.to}</bdi>}
              </button>
            ))}
          </div>
          {!whole && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className="field-label">{t('reinforcement.from.hour')}</label>
                <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className="field-input px-3" />
              </div>
              <div>
                <label className="field-label">{t('reinforcement.to.hour')}</label>
                <input type="time" value={to} onChange={(e) => setTo(e.target.value)} className="field-input px-3" />
              </div>
            </div>
          )}
        </div>

        {night && (
          <p className="flex items-start gap-2 rounded-2xl bg-violet-50 px-4 py-3 text-sm text-violet-800 ring-1 ring-violet-100">
            <Moon className="h-4 w-4 mt-0.5 shrink-0" />
            {t('reinforcement.night.note')}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button
            onClick={confirm}
            disabled={saving}
            className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-brand-navy px-4 py-3 font-medium text-white shadow-sm hover:bg-brand-navy-dark disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}
            {t('reinforcement.sheet.confirm')}
          </button>
          <button onClick={onClose} className="rounded-2xl bg-slate-100 px-5 py-3 font-medium text-slate-700 hover:bg-slate-200">
            {t('cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Where the work is, with buttons that open Waze / Google Maps */
function LocationCard({ location }: { location: string }) {
  const { t } = useTranslation();
  const links = locationLinks(location);
  const label = locationLabel(location);
  if (!links) return null;
  const button = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium';
  return (
    <div className="rounded-2xl bg-slate-50 p-3 text-sm space-y-2">
      <p className="text-slate-500 flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{t('reinforcement.location')}</p>
      {label && <p className="font-medium text-slate-900 whitespace-pre-line break-words" dir="auto">{label}</p>}
      <div className="flex flex-wrap gap-2">
        {links.waze && (
          <a href={links.waze} target="_blank" rel="noopener noreferrer" className={`${button} bg-brand-navy text-white hover:bg-brand-navy-dark`}>
            <Navigation className="h-4 w-4" />{t('reinforcement.navigate.waze')}
          </a>
        )}
        {links.google && (
          <a href={links.google} target="_blank" rel="noopener noreferrer" className={`${button} bg-white text-brand-navy ring-1 ring-slate-200 hover:bg-slate-100`}>
            <MapPin className="h-4 w-4" />{t('reinforcement.open.google')}
          </a>
        )}
        {links.link && (
          <a href={links.link} target="_blank" rel="noopener noreferrer" className={`${button} bg-white text-brand-navy ring-1 ring-slate-200 hover:bg-slate-100`}>
            <ExternalLink className="h-4 w-4" />{t('reinforcement.open.link')}
          </a>
        )}
      </div>
    </div>
  );
}
