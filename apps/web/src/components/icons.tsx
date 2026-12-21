import React from 'react';

export interface IconProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
  accent?: boolean;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true as const,
});

/** Official BugSnap Brand Mark — tight-cropped transparent ember-orange beetle in crosshair */
export function BugsnapLogoMark({ size = 34, className }: IconProps) {
  return (
    <img
      src="/bugsnap-logo.png?v=2"
      alt="BugSnap"
      width={size}
      height={size}
      className={`shrink-0 object-contain select-none ${className ?? ''}`}
      style={{ width: size, height: size }}
    />
  );
}

export function IconDashboard({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="2.2" />
      <rect x="13.5" y="3.5" width="7" height="4.5" rx="1.8" />
      <rect x="13.5" y="11" width="7" height="9.5" rx="2.2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2.2" />
    </svg>
  );
}

export function IconReplay({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4.5" width="18" height="15" rx="3.5" />
      <path d="M10.2 9.4l5.4 2.6-5.4 2.6V9.4z" />
    </svg>
  );
}

export function IconBug({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="8" y="8" width="8" height="11" rx="4" />
      <path d="M10 8V6.2a2 2 0 1 1 4 0V8" />
      <path d="M4.5 11.5H8M16 11.5h3.5M5 16l3-1M19 16l-3-1M6 8l2.5 1.8M18 8l-2.5 1.8" />
    </svg>
  );
}

export function IconProjects({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3.5 8.5A2.5 2.5 0 0 1 6 6h4l2 2h6a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5v-9z" />
    </svg>
  );
}

export function IconTeam({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="9.5" cy="8.5" r="3" />
      <path d="M4 19c0-2.6 2.5-4.5 5.5-4.5S15 16.4 15 19" />
      <circle cx="16.5" cy="9.5" r="2.2" />
      <path d="M15.8 14.8c2.2.2 4.2 1.6 4.2 4" />
    </svg>
  );
}

export function IconShield({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 3.2l7 2.8v5.5c0 4.4-2.9 8-7 9.3-4.1-1.3-7-4.9-7-9.3V6l7-2.8z" />
      <path d="M9.3 12.2l1.8 1.9 3.6-3.7" />
    </svg>
  );
}

export function IconKey({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="8.5" cy="12" r="3.5" />
      <path d="M12 12h8.5M17.5 12v3M20.5 12v2" />
    </svg>
  );
}

export function IconCode({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M8.5 8.5L4.5 12l4 3.5M15.5 8.5l4 3.5-4 3.5M13.5 6.5l-3 11" />
    </svg>
  );
}

export function IconTerminal({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <path d="M7.5 9.5l3 2.5-3 2.5M12.5 15h4" />
    </svg>
  );
}

export function IconAlert({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 4.2L3.5 18.8h17L12 4.2z" />
      <path d="M12 10v3.5M12 16.4h.01" />
    </svg>
  );
}

export function IconCheck({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function IconPlay({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M7 5.5v13l11-6.5L7 5.5z" />
    </svg>
  );
}

export function IconPause({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <rect x="6.5" y="5" width="4" height="14" rx="1.2" />
      <rect x="13.5" y="5" width="4" height="14" rx="1.2" />
    </svg>
  );
}

export function IconPlus({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconSearch({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="11" cy="11" r="6.2" />
      <path d="M16 16l4 4" />
    </svg>
  );
}

export function IconGlobe({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.6 2.3 3.9 5.3 3.9 8.5s-1.3 6.2-3.9 8.5c-2.6-2.3-3.9-5.3-3.9-8.5s1.3-6.2 3.9-8.5z" />
    </svg>
  );
}

export function IconPuzzle({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M9.5 4.5h5v2.2a1.8 1.8 0 0 1 0 3.6V13h-10V10.3a1.8 1.8 0 0 0 0-3.6V4.5h5z" />
      <rect x="4.5" y="13" width="10" height="6.5" rx="2" />
      <circle cx="17.2" cy="16.2" r="2.3" />
    </svg>
  );
}

export function IconClock({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3.2 2" />
    </svg>
  );
}

export function IconArrowRight({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 12h14M13.5 6.5L19 12l-5.5 5.5" />
    </svg>
  );
}

export function IconLogout({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M10 4.5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4M15.5 8.5l4 3.5-4 3.5M19.5 12H9.5" />
    </svg>
  );
}

export function IconSettings({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.8v2M12 18.2v2M4.8 8l1.7 1M17.5 15l1.7 1M4.8 16l1.7-1M17.5 9l1.7-1M3.8 12h2M18.2 12h2" />
    </svg>
  );
}

export function IconTrash({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 7h15M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2M7 7l1 12.2A1.8 1.8 0 0 0 9.8 20.8h4.4a1.8 1.8 0 0 0 1.8-1.6L17 7" />
    </svg>
  );
}

export function IconCopy({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
      <path d="M5.5 15.5h-.8a1.7 1.7 0 0 1-1.7-1.7V6.2A2.2 2.2 0 0 1 5.2 4h7.6a1.7 1.7 0 0 1 1.7 1.7v.8" />
    </svg>
  );
}

export function IconRecord({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.4" fill="currentColor" stroke="none" />
    </svg>
  );
}
