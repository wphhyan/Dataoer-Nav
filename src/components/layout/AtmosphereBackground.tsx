import React from 'react';

interface AtmosphereBackgroundProps {
  useCustomBackground: boolean;
  backgroundImage: string;
  backgroundBlur: number;
  backgroundMaskLight: number;
  backgroundMaskDark: number;
}

const AtmosphereBackground: React.FC<AtmosphereBackgroundProps> = ({
  useCustomBackground,
  backgroundImage,
  backgroundBlur,
  backgroundMaskLight,
  backgroundMaskDark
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
  </div>
);

export default AtmosphereBackground;
