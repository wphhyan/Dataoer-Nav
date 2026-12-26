import { useEffect, useMemo, useState } from 'react';
import { daysLeft, dayKey, parseDates, SERVICE_KEY, serviceRows, type ServiceDates } from '../utils/services';
import { safeGetJsonStorage, safeSetJsonStorage } from '../utils/storage';
import type { LinkItem } from '../types';

export function useServices(visibleLinks: LinkItem[], trackableRecentIds: Set<string> | null, isReadOnly: boolean, isPrivateView: boolean) {
  const [servicesOpen, setServicesOpen] = useState(false);
  const [dates, setDates] = useState(() => parseDates(safeGetJsonStorage(SERVICE_KEY, {})));
  const [today, setToday] = useState(() => dayKey());
  useEffect(() => {
    const tick = () => setToday(dayKey());
    const sync = (e: StorageEvent) => {
      if (!e.key || e.key === SERVICE_KEY) setDates(parseDates(safeGetJsonStorage(SERVICE_KEY, {})));
    };
    const timer = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    window.addEventListener('storage', sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const serviceLinks = useMemo(() => isReadOnly || isPrivateView ? [] :
    visibleLinks.filter(l => trackableRecentIds?.has(l.id)), [isReadOnly, isPrivateView, visibleLinks, trackableRecentIds]);
  const services = useMemo(() => servicesOpen ? serviceRows(serviceLinks, dates, today) : [],
    [servicesOpen, serviceLinks, dates, today]);
  const servicesDue = useMemo(() => serviceLinks.reduce((n, link) =>
    n + Number(daysLeft(dates[link.id], today) <= 30), 0), [serviceLinks, dates, today]);
  function saveDates(next: ServiceDates) {
    if (!safeSetJsonStorage(SERVICE_KEY, next)) return false;
    setDates(next);
    return true;
  }
  return { servicesOpen, setServicesOpen, services, servicesDue, serviceLinks, dates, saveDates };
}
