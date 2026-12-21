import React from 'react';
import { useI18n } from '../../i18n';

const ClockWidget: React.FC = React.memo(() => {
  const { language } = useI18n();
  const [time, setTime] = React.useState(() => new Date());

  React.useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const now = new Date();
    const msUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 20;
    const timeoutId = setTimeout(() => {
      setTime(new Date());
      intervalId = setInterval(() => setTime(new Date()), 60_000);
    }, Math.max(50, msUntilNextMinute));

    return () => {
      clearTimeout(timeoutId);
      if (intervalId !== null) clearInterval(intervalId);
    };
  }, []);

  const locale = language === 'en' ? 'en-US' : 'zh-CN';
  const formatTime = (date: Date) => date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  const formatDate = (date: Date) => date.toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'long' });

  return (
    <>
      <time>{formatTime(time)}</time>
      <span className="nav-date">{formatDate(time)}</span>
    </>
  );
});

export default ClockWidget;
