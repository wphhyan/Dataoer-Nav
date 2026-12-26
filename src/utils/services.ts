import type { LinkItem } from '../types';
import { isPrivateOrLocalHostname } from './linkRoutes';
import { PRIVATE_CATEGORY_ID } from './constants';
import { getSafeHref } from './urlSafety';

export const SERVICE_KEY = 'ynav_services_v1';
export type ServiceDates = Record<string, string>;
export const dayKey = (date = new Date()) =>
  [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');

export function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value;
}

export function parseDates(raw: unknown): ServiceDates {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([, date]) => date === '' || validDay(date)));
}

export function daysLeft(date: string, today: string) {
  return validDay(date) ? (Date.parse(date) - Date.parse(today)) / 86400000 : Infinity;
}

export function localService(url: string) {
  const href = getSafeHref(url);
  if (!href) return true;
  const host = new URL(href).hostname.replace(/\.$/, '');
  return isPrivateOrLocalHostname(host) || host.includes(':') || /\.(?:localhost|ts\.net|home\.arpa)$/i.test(host);
}

export function serviceRows(links: LinkItem[], dates: ServiceDates, today: string) {
  return links.filter(l => !l.hidden && l.categoryId !== PRIVATE_CATEGORY_ID && getSafeHref(l.url) &&
    (Object.hasOwn(dates, l.id) || l.routes?.length || localService(l.url)))
    .map(link => {
      const date = Object.hasOwn(dates, link.id) ? dates[link.id] : '';
      return { link, date, remaining: daysLeft(date, today), local: localService(link.url) };
    }).sort((a,b) => a.remaining - b.remaining || a.link.title.localeCompare(b.link.title));
}
