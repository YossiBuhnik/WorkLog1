'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { Loader2, MapPin, Minus, Moon, Plus, Send, Sun, Users } from 'lucide-react';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTranslation } from '@/lib/hooks/useTranslation';
import { createReinforcement, ShiftKind, daysOf, shiftLength } from '@/lib/firebase/reinforcements';

const PRESETS: Record<ShiftKind, { from: string; to: string }> = {
  day: { from: '07:00', to: '17:00' },
  night: { from: '20:00', to: '06:00' },
};

function NewReinforcementContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading } = useAuth();
  const { t } = useTranslation();
  const initialDate = searchParams.get('date') || '';

  const [projectName, setProjectName] = useState('');
  const [startDate, setStartDate] = useState(initialDate);
  const [endDate, setEndDate] = useState(initialDate);
  const [shift, setShift] = useState<ShiftKind>('night');
  const [from, setFrom] = useState(PRESETS.night.from);
  const [to, setTo] = useState(PRESETS.night.to);
  const [people, setPeople] = useState(1);
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [location, setLocation] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login');
  }, [loading, user, router]);

  const chooseShift = (kind: ShiftKind) => {
    setShift(kind);
    setFrom(PRESETS[kind].from);
    setTo(PRESETS[kind].to);
  };

  const days = startDate && endDate && endDate >= startDate ? daysOf({ startDate, endDate }).length : 0;
  const hours = from && to ? Math.round((shiftLength({ from, to }) / 60) * 10) / 10 : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (endDate < startDate) {
      toast.error(t('error.end.before.start'));
      return;
    }
    if (days > 31) {
      toast.error(t('reinforcement.error.too.long'));
      return;
    }
    setSubmitting(true);
    try {
      const id = await createReinforcement({
        createdBy: user.id,
        createdByName: user.displayName || user.email,
        projectName: projectName.trim(),
        startDate,
        endDate,
        shift,
        from,
        to,
        people,
        description: description.trim(),
        contact: contact.trim(),
        location: location.trim(),
      });
      toast.success(t('reinforcement.published'));
      router.push(`/calendar/reinforcement/${id}`);
    } catch (error) {
      console.error('Error creating reinforcement:', error);
      toast.error(t('error.submitting.request.try.again'));
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="flex items-center gap-4 mb-5">
        <span className="h-14 w-14 shrink-0 rounded-2xl flex items-center justify-center bg-orange-50 text-orange-600">
          <Users className="h-7 w-7" />
        </span>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">{t('reinforcement.new')}</h1>
          <p className="text-sm text-slate-500">{t('reinforcement.new.hint')}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5 rounded-3xl bg-white p-5 sm:p-7 shadow-soft ring-1 ring-slate-100">
        <div>
          <label className="field-label">{t('project.name')}</label>
          <input
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            required
            maxLength={100}
            className="field-input"
            placeholder={t('enter.project.name')}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="field-label">{t('wizard.from')}</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => { setStartDate(e.target.value); if (!endDate || endDate < e.target.value) setEndDate(e.target.value); }}
              required
              className="field-input px-3"
            />
          </div>
          <div>
            <label className="field-label">{t('wizard.until')}</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
              min={startDate || undefined}
              className="field-input px-3"
            />
          </div>
        </div>

        <div>
          <label className="field-label">{t('reinforcement.shift')}</label>
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1">
            {(['day', 'night'] as ShiftKind[]).map((kind) => {
              const Icon = kind === 'day' ? Sun : Moon;
              const on = shift === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => chooseShift(kind)}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition ${
                    on ? 'bg-white text-brand-navy shadow-sm' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {t(kind === 'day' ? 'reinforcement.day' : 'reinforcement.night')}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="field-label">{t('reinforcement.hours')}</label>
          <div className="grid grid-cols-2 gap-3">
            <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} required className="field-input px-3" aria-label={t('reinforcement.from.hour')} />
            <input type="time" value={to} onChange={(e) => setTo(e.target.value)} required className="field-input px-3" aria-label={t('reinforcement.to.hour')} />
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{t('reinforcement.hours.hint')}</p>
        </div>

        <div>
          <label className="field-label">{t('reinforcement.people')}</label>
          <div className="inline-flex items-center gap-1 rounded-2xl bg-slate-100 p-1">
            <button type="button" onClick={() => setPeople((p) => Math.max(1, p - 1))} className="h-10 w-10 rounded-xl bg-white text-slate-700 shadow-sm flex items-center justify-center" aria-label="-">
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-12 text-center text-lg font-semibold text-slate-900">{people}</span>
            <button type="button" onClick={() => setPeople((p) => Math.min(10, p + 1))} className="h-10 w-10 rounded-xl bg-white text-slate-700 shadow-sm flex items-center justify-center" aria-label="+">
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{t('reinforcement.people.hint')}</p>
        </div>

        <div>
          <label className="field-label">{t('reinforcement.description')}</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
            rows={3}
            maxLength={500}
            className="field-input"
            placeholder={t('reinforcement.description.placeholder')}
          />
        </div>

        <div>
          <label className="field-label">{t('reinforcement.contact')}</label>
          <input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            required
            maxLength={100}
            className="field-input"
            placeholder={t('reinforcement.contact.placeholder')}
          />
        </div>

        <div>
          <label className="field-label flex items-center gap-1.5">
            <MapPin className="h-4 w-4 text-slate-400" />
            {t('reinforcement.location')}
            <span className="rounded-full bg-brand-blue-light px-2 py-0.5 text-[11px] font-medium text-brand-navy">{t('reinforcement.location.optional')}</span>
          </label>
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            maxLength={300}
            className="field-input"
            dir="auto"
            placeholder={t('reinforcement.location.placeholder')}
          />
          <p className="mt-1.5 text-xs text-slate-500">{t('reinforcement.location.hint')}</p>
        </div>

        {days > 0 && (
          <p className="inline-flex items-center gap-2 rounded-full bg-brand-blue-light px-3 py-1 text-sm font-medium text-brand-navy">
            {t('reinforcement.summary')
              .replace('{days}', String(days))
              .replace('{hours}', String(hours))
              .replace('{people}', String(people))}
          </p>
        )}

        <p className="rounded-2xl bg-brand-blue-light/60 px-4 py-3 text-sm text-brand-navy">{t('reinforcement.publish.note')}</p>

        <button
          type="submit"
          disabled={submitting}
          className="w-full flex items-center justify-center gap-2 rounded-2xl bg-brand-navy px-4 py-3.5 font-medium text-white shadow-sm hover:bg-brand-navy-dark disabled:opacity-50"
        >
          {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
          {t('reinforcement.publish')}
        </button>
      </form>
    </div>
  );
}

export default function NewReinforcementPage() {
  return (
    <Suspense fallback={<div className="h-96 rounded-3xl bg-slate-200/70 animate-pulse" />}>
      <NewReinforcementContent />
    </Suspense>
  );
}
