import React from 'react';

interface AtmosphereBackgroundProps {
  useCustomBackground: boolean;
  backgroundImage: string;
  backgroundBlur: number;
  backgroundMaskLight: number;
  backgroundMaskDark: number;
  backgroundMotion: boolean;
}

const AtmosphereBackground: React.FC<AtmosphereBackgroundProps> = ({
  useCustomBackground,
  backgroundImage,
  backgroundBlur,
  backgroundMaskLight,
  backgroundMaskDark,
  backgroundMotion
}) => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden" style={{ contain: 'strict' }}>
    {useCustomBackground && (
      <>
        <div
          className="absolute bg-center bg-cover transition-[filter] duration-200"
          style={{
            inset: backgroundBlur > 0 ? `-${Math.min(48, backgroundBlur * 2)}px` : '0px',
            backgroundImage: `url("${backgroundImage}")`,
            filter: backgroundBlur > 0 ? `blur(${backgroundBlur}px)` : undefined,
            transform: 'translateZ(0)'
          }}
        />
        <div
          className="absolute inset-0 dark:hidden"
          style={{ backgroundColor: `rgba(248, 250, 252, ${backgroundMaskLight / 100})` }}
        />
        <div
          className="absolute inset-0 hidden dark:block"
          style={{ backgroundColor: `rgba(5, 7, 15, ${backgroundMaskDark / 100})` }}
        />
      </>
    )}

    <div className={`absolute inset-0 dark:hidden ${useCustomBackground ? 'bg-transparent' : 'bg-[#f8fafc]'}`}>
      {backgroundMotion && (
        <>
          <div
            className="absolute left-[4%] top-[6%] w-[520px] h-[520px] rounded-full animate-glow-drift"
            style={{ background: 'radial-gradient(circle, rgb(var(--accent-color) / 0.16) 0%, rgb(var(--accent-color) / 0.05) 45%, transparent 72%)' }}
          />
          <div
            className="absolute right-[6%] top-[16%] w-[440px] h-[440px] rounded-full animate-glow-drift-alt"
            style={{ background: 'radial-gradient(circle, rgb(var(--accent-color) / 0.10) 0%, rgb(var(--accent-color) / 0.03) 45%, transparent 72%)' }}
          />
          <div
            className="absolute left-[28%] bottom-[6%] w-[560px] h-[560px] rounded-full opacity-70 animate-glow-drift-slow"
            style={{ background: 'radial-gradient(circle, rgb(var(--accent-color) / 0.14) 0%, rgb(var(--accent-color) / 0.04) 45%, transparent 72%)' }}
          />
        </>
      )}
    </div>

    <div className={`absolute inset-0 hidden dark:block ${useCustomBackground ? 'bg-transparent' : 'bg-[#0b1120]'}`} />
    {backgroundMotion && (
      <div
        className="absolute -inset-[8%] hidden dark:block animate-aurora-shift"
        style={{
          backgroundImage:
            'radial-gradient(680px 420px at 14% 22%, rgb(var(--accent-color) / 0.15), transparent 62%), radial-gradient(560px 360px at 82% 18%, rgba(56,189,248,0.18), transparent 60%), radial-gradient(520px 320px at 54% 58%, rgb(var(--accent-color) / 0.08), transparent 70%), radial-gradient(820px 520px at 50% 88%, rgb(var(--accent-color) / 0.10), transparent 70%)'
        }}
      />
    )}
  </div>
);

export default AtmosphereBackground;
