import { Notification } from './types';
import { requestTypeKey } from './firebase/reports';

type T = (key: string) => string;

const fill = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce((text, [k, v]) => text.split(`{${k}}`).join(v), template);

/** Builds the title/message of a notification in the viewer's current language. */
export const renderNotification = (n: Notification, t: T): { title: string; message: string } => {
  const p = n.params || {};
  const type = p.type ? t(requestTypeKey(p.type)) : '';
  switch (n.kind) {
    case 'request_status':
      return {
        title: t(`status.${p.status}`),
        message: fill(t('notif.request.status'), { type, status: t(`status.${p.status}`), date: p.date || '' }),
      };
    case 'request_submitted':
      return { title: t('notif.request.submitted'), message: `${p.employeeName || ''}: ${type} · ${p.date || ''}` };
    case 'report_submitted':
      return { title: type, message: `${p.employeeName || ''}: ${p.from || ''} – ${p.to || ''}` };
    case 'request_cancelled':
      return { title: t('notif.request.cancelled'), message: `${p.employeeName ? `${p.employeeName}: ` : ''}${type} · ${p.date || ''}` };
    case 'reinforcement_new':
      return { title: t('notif.reinforcement.new'), message: fill(t('notif.reinforcement.new.text'), { name: p.employeeName || '', project: p.project || '', date: p.date || '', from: p.from || '', to: p.to || '' }) };
    case 'reinforcement_signup':
    case 'reinforcement_signoff':
      return {
        title: t(n.kind === 'reinforcement_signup' ? 'notif.reinforcement.signup' : 'notif.reinforcement.signoff'),
        message: `${p.employeeName || ''}: ${p.project || ''} · ${p.date || ''} · ${p.from || ''}–${p.to || ''}`,
      };
    case 'reinforcement_day_removed':
      return { title: t('notif.reinforcement.day.removed'), message: fill(t('notif.reinforcement.day.removed.text'), { project: p.project || '', date: p.date || '' }) };
    default:
      return { title: n.title, message: n.message };
  }
};

/** Where clicking the notification should take the user. */
export const notificationLink = (n: Notification) =>
  n.kind?.startsWith('reinforcement_') && n.relatedRequestId ? `/calendar/reinforcement/${n.relatedRequestId}`
  : n.kind === 'request_status' ? '/employee' : n.kind === 'request_submitted' ? '/manager' : n.kind ? '/manager/all-requests' : null;

/** Date as shown in notifications, e.g. 12.10.2026 */
export const notificationDate = (date: Date) => date.toLocaleDateString('he-IL');
