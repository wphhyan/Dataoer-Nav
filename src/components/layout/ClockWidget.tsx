import React from 'react';
import NumberFlow, { NumberFlowGroup } from '@number-flow/react';
import { useI18n } from '../../i18n';

interface ClockWidgetProps {
  showSeconds?: boolean;
}

const ClockWidget: React.FC<ClockWidgetProps> = React.memo(({ showSeconds = true }) => {
  const { language } = useI18n();
  const [time, setTime] = React.useState(() => new Date());

  React.useEffect(() => {
    setTime(new Date());
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const now = new Date();
    const delay = showSeconds
      ? Math.max(20, 1000 - now.getMilliseconds() + 15)
      : Math.max(50, (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 20);
    const period = showSeconds ? 1000 : 60_000;

    const timeoutId = setTimeout(() => {
      setTime(new Date());
      intervalId = setInterval(() => setTime(new Date()), period);
    }, delay);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setTime(new Date());
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearTimeout(timeoutId);
      if (intervalId !== null) clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [showSeconds]);

  const locale = language === 'en' ? 'en-US' : 'zh-CN';
  const hours = time.getHours();
  const minutes = time.getMinutes();
  const seconds = time.getSeconds();
  const hhmm = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  const isoTime = showSeconds ? `${hhmm}:${String(seconds).padStart(2, '0')}` : hhmm;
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
          {showSeconds && (
            <NumberFlow
              prefix=":"
              value={seconds}
              trend={1}
              digits={{ 1: { max: 5 } }}
              format={{ minimumIntegerDigits: 2 }}
            />
          )}
        </NumberFlowGroup>
      </time>
      <span className="nav-date">{formatDate(time)}</span>
    </>
  );
});

export default ClockWidget;
