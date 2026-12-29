import type { ComponentChildren } from 'preact';

export interface IconProps {
  size?: number;
  class?: string;
}

function StrokeIcon({
  size = 20,
  class: className,
  children,
}: IconProps & { children: ComponentChildren }) {
  return (
    <svg
      class={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Courier stamp: two chevrons pointing opposite ways on a persimmon square. */
export function Logo({ size = 30, class: className }: IconProps) {
  return (
    <svg
      class={className}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="28" height="28" rx="7" fill="var(--accent)" />
      <path
        d="M9.5 15.5 16 9l6.5 6.5"
        fill="none"
        stroke="var(--accent-ink)"
        stroke-width="2.7"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M9.5 20.5 16 27l6.5-6.5"
        fill="none"
        stroke="var(--accent-ink)"
        stroke-width="2.7"
        stroke-linecap="round"
        stroke-linejoin="round"
        opacity="0.55"
      />
    </svg>
  );
}

export function IconLaptop(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="4" y="5" width="16" height="11" rx="1.5" />
      <path d="M2 19h20" />
    </StrokeIcon>
  );
}

export function IconPhone(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      <path d="M11 18.2h2" />
    </StrokeIcon>
  );
}

export function IconTablet(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="4.5" y="3" width="15" height="18" rx="2.5" />
      <path d="M11 18h2" />
    </StrokeIcon>
  );
}

export function DeviceIcon({ kind, ...props }: IconProps & { kind: 'phone' | 'tablet' | 'computer' }) {
  if (kind === 'phone') return <IconPhone {...props} />;
  if (kind === 'tablet') return <IconTablet {...props} />;
  return <IconLaptop {...props} />;
}

export function IconArrowRight(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 12h15" />
      <path d="m13 6 6 6-6 6" />
    </StrokeIcon>
  );
}

export function IconArrowUpRight(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M7 17 17 7" />
      <path d="M8 7h9v9" />
    </StrokeIcon>
  );
}

export function IconArrowDownLeft(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M17 7 7 17" />
      <path d="M16 17H7V8" />
    </StrokeIcon>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m4.5 12.5 5 5 10-11" />
    </StrokeIcon>
  );
}

export function IconX(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </StrokeIcon>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 5v14M5 12h14" />
    </StrokeIcon>
  );
}

export function IconCopy(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </StrokeIcon>
  );
}

export function IconLink(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2" />
      <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 1 0 5.66 5.66l1.2-1.2" />
    </StrokeIcon>
  );
}

export function IconQr(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1" />
      <rect x="14" y="3.5" width="6.5" height="6.5" rx="1" />
      <rect x="3.5" y="14" width="6.5" height="6.5" rx="1" />
      <path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 19.5h2M19.5 14v1.5" />
    </StrokeIcon>
  );
}

export function IconCamera(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.3-2h6.4l1.3 2h2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z" />
      <circle cx="12" cy="13" r="3.4" />
    </StrokeIcon>
  );
}

export function IconDownload(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 4v11" />
      <path d="m7.5 11 4.5 4.5 4.5-4.5" />
      <path d="M5 19.5h14" />
    </StrokeIcon>
  );
}

export function IconShare(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 15V4" />
      <path d="m8 7.5 4-4 4 4" />
      <path d="M6 12.5v6a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-6" />
    </StrokeIcon>
  );
}

export function IconSettings(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2.1-1.2L14 3.2h-4l-.5 2.4a7 7 0 0 0-2.1 1.2l-2.3-.9-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2.1 1.2l.5 2.4h4l.5-2.4a7 7 0 0 0 2.1-1.2l2.3.9 2-3.4-2-1.5c.07-.4.1-.8.1-1.2z" />
    </StrokeIcon>
  );
}

export function IconPip(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3.5" y="4.5" width="17" height="13" rx="2" />
      <rect x="12" y="11" width="6.5" height="4.5" rx="1" fill="currentColor" stroke="none" />
      <path d="M8 20.5h8" />
    </StrokeIcon>
  );
}

export function IconLock(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </StrokeIcon>
  );
}

export function IconWifi(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M2.5 9a14 14 0 0 1 19 0" />
      <path d="M5.8 12.6a9.3 9.3 0 0 1 12.4 0" />
      <path d="M9 16a4.6 4.6 0 0 1 6 0" />
      <circle cx="12" cy="19.2" r="0.6" fill="currentColor" />
    </StrokeIcon>
  );
}

export function IconWifiOff(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 4l18 16" />
      <path d="M8.2 8.6a13.7 13.7 0 0 1 13.3.4" />
      <path d="M5.8 12.6c1.1-1 2.4-1.7 3.8-2.1" />
      <path d="M13.3 13c1 .2 1.9.6 2.7 1.2" />
      <path d="M9 16a4.6 4.6 0 0 1 6 0" />
      <circle cx="12" cy="19.2" r="0.6" fill="currentColor" />
    </StrokeIcon>
  );
}

export function IconRefresh(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4.5v4h-4" />
    </StrokeIcon>
  );
}

export function IconQuestion(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.3a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.4" />
      <circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
    </StrokeIcon>
  );
}

export function IconUpload(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 16V5" />
      <path d="m7.5 9.5 4.5-4.5 4.5 4.5" />
      <path d="M4.5 15.5v2.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-2.5" />
    </StrokeIcon>
  );
}

export function IconTray(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3.5 13.5 6 6h12l2.5 7.5" />
      <path d="M3.5 13.5h5l1 2.5h5l1-2.5h5V18a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 18z" />
    </StrokeIcon>
  );
}

export function IconShield(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 3.2 19 6v5.4c0 4.3-2.8 7.7-7 9.4-4.2-1.7-7-5.1-7-9.4V6z" />
      <path d="m8.7 11.9 2.3 2.3 4.3-4.5" />
    </StrokeIcon>
  );
}

export function IconHistory(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.2 12a7.8 7.8 0 1 0 2.3-5.6" />
      <path d="M4 4.5v4h4" />
      <path d="M12 8v4.4l2.9 1.8" />
    </StrokeIcon>
  );
}
