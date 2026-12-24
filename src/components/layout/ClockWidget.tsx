import React from 'react';
import NumberFlow, { NumberFlowGroup } from '@number-flow/react';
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
  const hours = time.getHours();
  const minutes = time.getMinutes();
  const isoTime = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  const formatDate = (date: Date) => date.toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'long' });

  return (
    <>
      <time dateTime={isoTime} aria-label={isoTime}>
        <NumberFlowGroup>
          <NumberFlow
            value={hours}
            trend={1}
            format={{ minimumIntegerDigits: 2 }}
          />
          <NumberFlow
            prefix=":"
            value={minutes}
            trend={1}
            digits={{ 1: { max: 5 } }}
            format={{ minimumIntegerDigits: 2 }}
          />
        </NumberFlowGroup>
      </time>
      <span className="nav-date">{formatDate(time)}</span>
    </>
  );
});

export default ClockWidget;
