import { useEffect, useState } from 'preact/hooks';

interface QrCodeProps {
  value: string;
  label: string;
  class?: string;
  errorCorrection?: 'L' | 'M' | 'Q' | 'H';
}

interface QrState {
  path: string;
  count: number;
}

const QUIET_MODULES = 3;

/** Renders a QR code lazily as a crisp SVG path (the generator is code-split). */
export function QrCode({ value, label, class: className, errorCorrection = 'M' }: QrCodeProps) {
  const [qr, setQr] = useState<QrState | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setQr(null);
    setFailed(false);

    void (async () => {
      try {
        const { default: qrcode } = await import('qrcode-generator');
        const code = qrcode(0, errorCorrection);
        code.addData(value);
        code.make();
        const count = code.getModuleCount();
        let path = '';
        for (let row = 0; row < count; row += 1) {
          for (let col = 0; col < count; col += 1) {
            if (code.isDark(row, col)) path += `M${col} ${row}h1v1h-1z`;
          }
        }
        if (!cancelled) setQr({ path, count });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [value, errorCorrection]);

  if (failed) {
    return (
      <div class={`qr qr--failed ${className ?? ''}`} role="img" aria-label={label}>
        <span>QR unavailable — copy the code instead.</span>
      </div>
    );
  }

  if (!qr) {
    return <div class={`qr qr--loading ${className ?? ''}`} role="img" aria-label={`${label} (generating)`} />;
  }

  const span = qr.count + QUIET_MODULES * 2;
  return (
    <div class={`qr ${className ?? ''}`} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${span} ${span}`} shape-rendering="crispEdges" aria-hidden="true" focusable="false">
        <rect width={span} height={span} fill="#ffffff" />
        <path d={qr.path} fill="#1c1813" transform={`translate(${QUIET_MODULES} ${QUIET_MODULES})`} />
      </svg>
    </div>
  );
}
