import { getWeatherInfo } from '../../constants/weather';
import type { WxKey } from '../../types/weather';

interface WeatherIconProps {
  code: number;
  wxKey?: WxKey;
  isNight?: boolean;
  size?: number;
  className?: string;
  animated?: boolean;
}

/**
 * 东方雅致活态 SVG 天气图标：
 * 太阳光芒慢旋、云朵轻浮、青瓷雨滴交错下落、雪花摇曳飘飞、雨夹雪雨雪并落、沙尘霾雾分明、弯月星芒呼吸
 */
export function WeatherIcon({
  code,
  wxKey,
  isNight = false,
  size = 24,
  className = '',
  animated = false,
}: WeatherIconProps) {
  const { kind } = getWeatherInfo(code, wxKey);

  if (wxKey === 'sleet') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
        <path
          d="M9.4 19.8h13.2a4.3 4.3 0 0 0 .5-8.56 5.9 5.9 0 0 0-11.4-1.3A4.6 4.6 0 0 0 9.4 19.8Z"
          fill="#C6D7E2"
          stroke="#96B2C4"
          strokeWidth="1.1"
        />
        <line
          x1="12.2"
          y1="22"
          x2="11"
          y2="26.2"
          stroke="#3F83A0"
          strokeWidth="1.8"
          strokeLinecap="round"
          className={animated ? 'wx-rain-1' : ''}
        />
        <circle cx="16.5" cy="24.8" r="1.5" fill="#5B95B2" className={animated ? 'wx-snow-2' : ''} />
        <line
          x1="21.2"
          y1="22"
          x2="20"
          y2="26"
          stroke="#3F83A0"
          strokeWidth="1.8"
          strokeLinecap="round"
          className={animated ? 'wx-rain-2' : ''}
        />
      </svg>
    );
  }

  if (wxKey === 'dust' || wxKey === 'sandstorm' || wxKey === 'haze') {
    const strokeTone = wxKey === 'haze' ? '#A79E8E' : '#C49558';
    const fillTone = wxKey === 'haze' ? '#D6D1C6' : '#E5CFAF';
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
        <path
          d="M9.5 22.2h13a4.6 4.6 0 0 0 .5-9.17 6.2 6.2 0 0 0-12-1.33 4.9 4.9 0 0 0-1.5 10.5Z"
          fill={fillTone}
          stroke={strokeTone}
          strokeWidth="1.1"
          className={animated ? 'wx-float' : ''}
        />
        <g stroke={strokeTone} strokeWidth="1.6" strokeLinecap="round" className={animated ? 'wx-float' : ''}>
          <line x1="7.8" y1="25.6" x2="22.5" y2="25.6" />
          <line x1="10.8" y1="28.4" x2="24.2" y2="28.4" />
        </g>
      </svg>
    );
  }

  if (kind === 'sun') {
    if (isNight) {
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path
            d="M21.8 18.8A8.4 8.4 0 0 1 13.2 10.2c0-1.5.4-2.9 1.1-4.1A8.8 8.8 0 1 0 25.9 17.7a8.2 8.2 0 0 1-4.1 1.1Z"
            fill="#E2B96F"
            stroke="#C99848"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle cx="23.5" cy="9" r="1.3" fill="#E6C98C" className={animated ? 'wx-twinkle' : ''} />
        </svg>
      );
    }
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
        <circle cx="16" cy="16" r="6.2" fill="#E9AE58" />
        <g
          stroke="#D99842"
          strokeWidth="1.8"
          strokeLinecap="round"
          className={animated ? 'wx-spin' : ''}
        >
          <line x1="16" y1="4.5" x2="16" y2="7.2" />
          <line x1="16" y1="24.8" x2="16" y2="27.5" />
          <line x1="4.5" y1="16" x2="7.2" y2="16" />
          <line x1="24.8" y1="16" x2="27.5" y2="16" />
          <line x1="7.9" y1="7.9" x2="9.8" y2="9.8" />
          <line x1="22.2" y1="22.2" x2="24.1" y2="24.1" />
          <line x1="24.1" y1="7.9" x2="22.2" y2="9.8" />
          <line x1="9.8" y1="22.2" x2="7.9" y2="24.1" />
        </g>
      </svg>
    );
  }

  if (kind === 'partly') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
        {isNight ? (
          <path
            d="M23.5 14.2a5.2 5.2 0 0 1-5.4-5.4c0-.9.2-1.8.6-2.5a5.5 5.5 0 1 0 7.3 7.3c-.7.4-1.6.6-2.5.6Z"
            fill="#E2B96F"
          />
        ) : (
          <g>
            <circle cx="19.5" cy="11.5" r="4.6" fill="#E9AE58" />
            <g stroke="#D99842" strokeWidth="1.4" strokeLinecap="round">
              <line x1="19.5" y1="4" x2="19.5" y2="5.6" />
              <line x1="25.5" y1="11.5" x2="27.1" y2="11.5" />
              <line x1="24" y1="7" x2="25.1" y2="5.9" />
              <line x1="14.9" y1="7" x2="13.8" y2="5.9" />
            </g>
          </g>
        )}
        <path
          d="M9.6 24.5h11.6a4.4 4.4 0 0 0 .5-8.77 5.8 5.8 0 0 0-11.2-1.23A4.7 4.7 0 0 0 9.6 24.5Z"
          fill="#DCE7ED"
          stroke="#A8C0CE"
          strokeWidth="1.1"
          className={animated ? 'wx-float' : ''}
        />
      </svg>
    );
  }

  if (kind === 'cloud' || kind === 'fog') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
        <path
          d="M9.5 22.5h13a4.6 4.6 0 0 0 .5-9.17 6.2 6.2 0 0 0-12-1.33 4.9 4.9 0 0 0-1.5 10.5Z"
          fill="#C5D3DC"
          stroke="#9DB2BF"
          strokeWidth="1.1"
          className={animated ? 'wx-float' : ''}
        />
        {kind === 'fog' && (
          <g stroke="#9EB0BC" strokeWidth="1.6" strokeLinecap="round" className={animated ? 'wx-float' : ''}>
            <line x1="8" y1="25.8" x2="22" y2="25.8" />
            <line x1="11" y1="28.6" x2="24" y2="28.6" />
          </g>
        )}
      </svg>
    );
  }

  if (kind === 'snow') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
        <path
          d="M9.4 20h13.2a4.3 4.3 0 0 0 .5-8.56 5.9 5.9 0 0 0-11.4-1.3A4.6 4.6 0 0 0 9.4 20Z"
          fill="#CEDCE6"
          stroke="#9BB5C6"
          strokeWidth="1.1"
        />
        <g fill="#5B95B2">
          <circle cx="11.5" cy="24" r="1.5" className={animated ? 'wx-snow-1' : ''} />
          <circle cx="16.2" cy="25.5" r="1.5" className={animated ? 'wx-snow-2' : ''} />
          <circle cx="20.8" cy="24" r="1.5" className={animated ? 'wx-snow-3' : ''} />
        </g>
      </svg>
    );
  }

  if (kind === 'thunder') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
        <path
          d="M9.4 19.5h13.2a4.3 4.3 0 0 0 .5-8.56 5.9 5.9 0 0 0-11.4-1.3A4.6 4.6 0 0 0 9.4 19.5Z"
          fill="#9FB4C4"
          stroke="#7A94A7"
          strokeWidth="1.1"
        />
        <path
          d="M16.8 19.5l-2.6 4.5h2.4l-1.5 4.2 4.8-5.7h-2.5l1.6-3Z"
          fill="#D99842"
          className={animated ? 'wx-flash' : ''}
        />
      </svg>
    );
  }

  const drops = kind === 'heavy-rain' ? [10.5, 14.5, 18.5, 22.2] : kind === 'rain' ? [11.5, 16, 20.5] : [13.5, 18.5];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path
        d="M9.4 19.6h13.2a4.3 4.3 0 0 0 .5-8.56 5.9 5.9 0 0 0-11.4-1.3A4.6 4.6 0 0 0 9.4 19.6Z"
        fill="#BCCFD9"
        stroke="#8FAAC0"
        strokeWidth="1.1"
      />
      <g stroke="#3F83A0" strokeWidth="1.8" strokeLinecap="round">
        {drops.map((x, idx) => (
          <line
            key={x}
            x1={x}
            y1={22.2}
            x2={x - 1.1}
            y2={idx % 2 === 0 ? 26.2 : 25}
            className={animated ? `wx-rain-${(idx % 3) + 1}` : ''}
          />
        ))}
      </g>
    </svg>
  );
}
