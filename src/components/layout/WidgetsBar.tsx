import React, { useEffect, useMemo, useState } from 'react';
import NumberFlow, { NumberFlowGroup } from '@number-flow/react';
import { CloudSun, RefreshCw, StickyNote, Timer } from 'lucide-react';
import { SiteWidgets } from '../../types';
import { WEATHER_CACHE_KEY } from '../../utils/constants';
import { safeGetJsonStorage, safeSetJsonStorage } from '../../utils/storage';
import { useI18n } from '../../i18n';

interface WidgetsBarProps {
  widgets?: SiteWidgets;
  onChange: (next: SiteWidgets) => void;
  readOnly?: boolean;
}

interface WeatherCache {
  fetchedAt: number;
  latitude: number;
  longitude: number;
  temperature: number;
  weatherCode: number;
}

const WEATHER_TTL_MS = 30 * 60 * 1000;

const weatherLabel = (code: number, language: 'zh' | 'en'): string => {
  const labels = language === 'en'
    ? [
        [0, 'Clear'], [1, 'Mostly clear'], [2, 'Partly cloudy'], [3, 'Overcast'],
        [45, 'Fog'], [48, 'Rime fog'], [51, 'Light drizzle'], [61, 'Rain'],
        [71, 'Snow'], [80, 'Showers'], [95, 'Thunderstorm']
      ] as const
    : [
        [0, '晴'], [1, '晴间多云'], [2, '多云'], [3, '阴'],
        [45, '雾'], [48, '雾凇'], [51, '毛毛雨'], [61, '雨'],
        [71, '雪'], [80, '阵雨'], [95, '雷暴']
      ] as const;
  let best: string = labels[0][1];
  for (const [threshold, label] of labels) {
    if (code >= threshold) best = label;
  }
  return best;
};

const WidgetsBar: React.FC<WidgetsBarProps> = ({ widgets, onChange, readOnly = false }) => {
  const { language, t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState('');
  const [weather, setWeather] = useState<WeatherCache | null>(() => safeGetJsonStorage<WeatherCache | null>(WEATHER_CACHE_KEY, null));

  const noteEnabled = Boolean(widgets?.note?.enabled);
  const countdownEnabled = Boolean(widgets?.countdown?.enabled);
  const weatherEnabled = Boolean(widgets?.weather?.enabled);

  useEffect(() => {
    if (!countdownEnabled) return;
    const timer = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => clearInterval(timer);
  }, [countdownEnabled]);

  const loadWeather = async (latitude: number, longitude: number, force = false) => {
    const cached = weather;
    if (
      !force
      && cached
      && Math.abs(cached.latitude - latitude) < 0.001
      && Math.abs(cached.longitude - longitude) < 0.001
      && Date.now() - cached.fetchedAt < WEATHER_TTL_MS
    ) {
      return;
    }
    setWeatherLoading(true);
    setWeatherError('');
    try {
      const response = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code`
      );
      if (!response.ok) throw new Error('weather request failed');
      const payload = await response.json();
      const next: WeatherCache = {
        fetchedAt: Date.now(),
        latitude,
        longitude,
        temperature: payload?.current?.temperature_2m,
        weatherCode: payload?.current?.weather_code
      };
      if (typeof next.temperature !== 'number' || typeof next.weatherCode !== 'number') {
        throw new Error('invalid weather payload');
      }
      setWeather(next);
      safeSetJsonStorage(WEATHER_CACHE_KEY, next);
    } catch {
      setWeatherError(t('widgets.weatherError'));
    } finally {
      setWeatherLoading(false);
    }
  };

  useEffect(() => {
    if (!weatherEnabled || readOnly) return;
    const latitude = widgets?.weather?.latitude;
    const longitude = widgets?.weather?.longitude;
    if (typeof latitude === 'number' && typeof longitude === 'number') {
      void loadWeather(latitude, longitude);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weatherEnabled, widgets?.weather?.latitude, widgets?.weather?.longitude]);

  const handleLocate = () => {
    if (!navigator.geolocation) {
      setWeatherError(t('widgets.weatherError'));
      return;
    }
    setWeatherLoading(true);
    setWeatherError('');
    navigator.geolocation.getCurrentPosition(
      position => {
        const latitude = Number(position.coords.latitude.toFixed(3));
        const longitude = Number(position.coords.longitude.toFixed(3));
        onChange({
          ...widgets,
          weather: { ...(widgets?.weather || {}), enabled: true, latitude, longitude }
        });
        void loadWeather(latitude, longitude, true);
      },
      () => {
        setWeatherLoading(false);
        setWeatherError(t('widgets.weatherError'));
      },
      { timeout: 8000 }
    );
  };

  const countdownInfo = useMemo(() => {
    const target = widgets?.countdown?.targetDate ? new Date(widgets.countdown.targetDate).getTime() : 0;
    if (!target || Number.isNaN(target)) return null;
    const diff = Math.max(0, target - now);
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const minutes = Math.floor((diff % 3600000) / 60000);
    return { ended: diff <= 0, days, hours, minutes };
  }, [widgets?.countdown?.targetDate, now]);

  if (!noteEnabled && !countdownEnabled && !weatherEnabled) return null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 pb-4">
      {noteEnabled && (
        <div className="rounded-2xl border border-slate-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/70 p-3.5 shadow-sm">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
            <StickyNote size={13} className="text-accent" /> {t('extensions.note')}
          </div>
          <textarea
            value={widgets?.note?.text || ''}
            onChange={(event) => onChange({
              ...widgets,
              note: { enabled: true, text: event.target.value.slice(0, 2000) }
            })}
            readOnly={readOnly}
            rows={3}
            placeholder={t('widgets.notePlaceholder')}
            aria-label={t('extensions.note')}
            className="w-full resize-none bg-transparent text-xs leading-relaxed text-slate-700 dark:text-slate-200 placeholder:text-slate-400 outline-none"
          />
        </div>
      )}

      {countdownEnabled && (
        <div className="rounded-2xl border border-slate-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/70 p-3.5 shadow-sm">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
            <Timer size={13} className="text-accent" /> {t('extensions.countdown')}
          </div>
          {countdownInfo ? (
            <>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                {widgets?.countdown?.title || t('extensions.countdown')}
              </div>
              {countdownInfo.ended ? (
                <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1">{t('widgets.countdownEnded')}</div>
              ) : (
                <NumberFlowGroup>
                  <div className="flex items-baseline gap-2 mt-1">
                    {[
                      { value: countdownInfo.days, label: t('widgets.days') },
                      { value: countdownInfo.hours, label: t('widgets.hours') },
                      { value: countdownInfo.minutes, label: t('widgets.minutes') }
                    ].map(item => (
                      <span key={item.label} className="flex items-baseline gap-1">
                        <NumberFlow
                          value={item.value}
                          trend={-1}
                          className="text-xl font-black tabular-nums text-accent"
                        />
                        <span className="text-[10px] text-slate-400">{item.label}</span>
                      </span>
                    ))}
                  </div>
                </NumberFlowGroup>
              )}
            </>
          ) : (
            <div className="text-[11px] text-slate-400">{t('widgets.countdownHint')}</div>
          )}
        </div>
      )}

      {weatherEnabled && (
        <div className="rounded-2xl border border-slate-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/70 p-3.5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <CloudSun size={13} className="text-accent" /> {t('extensions.weather')}
            </span>
            {weather && (
              <button
                type="button"
                onClick={() => {
                  const latitude = widgets?.weather?.latitude;
                  const longitude = widgets?.weather?.longitude;
                  if (typeof latitude === 'number' && typeof longitude === 'number') {
                    void loadWeather(latitude, longitude, true);
                  } else {
                    handleLocate();
                  }
                }}
                disabled={weatherLoading}
                aria-label={t('widgets.weatherRetry')}
                className="p-1 rounded-md text-slate-400 hover:text-accent"
              >
                <RefreshCw size={12} className={weatherLoading ? 'animate-spin' : ''} />
              </button>
            )}
          </div>
          {weatherLoading ? (
            <div className="text-xs text-slate-400">{t('widgets.weatherLoading')}</div>
          ) : weather ? (
            <div className="flex items-baseline gap-2">
              <NumberFlow
                value={Math.round(weather.temperature)}
                suffix="°C"
                className="text-xl font-black text-accent"
              />
              <span className="text-xs text-slate-500 dark:text-slate-400">{weatherLabel(weather.weatherCode, language)}</span>
            </div>
          ) : (
            <>
              {weatherError && <div className="text-[11px] text-amber-600 dark:text-amber-400 mb-1">{weatherError}</div>}
              <button
                type="button"
                onClick={handleLocate}
                disabled={readOnly}
                className="text-[11px] text-accent hover:underline disabled:opacity-50"
              >
                {t('widgets.weatherHint')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default WidgetsBar;
