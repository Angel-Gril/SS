import { useId } from 'react';
import { cn } from '@/lib/utils';

export function BrandMark({
  size = 34,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `ss-bg-${uid}`;
  const topId = `ss-top-${uid}`;
  const botId = `ss-bot-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0 drop-shadow-[0_2px_6px_rgba(37,83,199,0.22)]', className)}
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e40af" />
          <stop offset="52%" stopColor="#2553c7" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
        <linearGradient id={topId} x1="16" y1="14" x2="48" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#dbeafe" />
        </linearGradient>
        <linearGradient id={botId} x1="16" y1="30" x2="48" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#bae6fd" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.25" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
      <path
        d="M44.5 18.5H27.2C22.4 18.5 18.5 22.1 18.5 26.6C18.5 31.1 22.4 34.5 27.2 34.5H36.8C38.6 34.5 40 35.8 40 37.4C40 39 38.6 40.3 36.8 40.3H19.5"
        stroke={`url(#${topId})`}
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 45.5H36.8C41.6 45.5 45.5 41.9 45.5 37.4C45.5 32.9 41.6 29.5 36.8 29.5H27.2C25.4 29.5 24 28.2 24 26.6C24 25 25.4 23.7 27.2 23.7H44.5"
        stroke={`url(#${botId})`}
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.92"
      />
      <circle cx="45.5" cy="18.5" r="3.2" fill="#7dd3fc" />
    </svg>
  );
}
