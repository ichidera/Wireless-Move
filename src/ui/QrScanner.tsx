import { useEffect, useRef, useState } from 'preact/hooks';

interface QrScannerProps {
  onResult: (text: string) => void;
  onClose: () => void;
}

const SCAN_INTERVAL_MS = 130;
const MAX_FRAME_WIDTH = 640;

type DecodeQr = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;

/** Camera viewfinder that decodes QR codes; jsQR is loaded on demand. */
export function QrScanner({ onResult, onClose }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onResultRef = useRef(onResult);
  const [error, setError] = useState<string | null>(null);
  onResultRef.current = onResult;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let stopped = false;
    let decode: DecodeQr | null = null;

    const stop = () => {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    };

    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
        const module = await import('jsqr');
        decode = (data, width, height) => module.default(data, width, height, { inversionAttempts: 'dontInvert' });
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        });
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas) return;
        video.muted = true;
        video.srcObject = stream;
        await video.play();

        timer = setInterval(() => {
          if (stopped || !decode) return;
          const canvasEl = canvasRef.current;
          const videoEl = videoRef.current;
          if (!canvasEl || !videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;
          const scale = Math.min(1, MAX_FRAME_WIDTH / videoEl.videoWidth);
          const width = Math.max(1, Math.round(videoEl.videoWidth * scale));
          const height = Math.max(1, Math.round(videoEl.videoHeight * scale));
          if (canvasEl.width !== width || canvasEl.height !== height) {
            canvasEl.width = width;
            canvasEl.height = height;
          }
          const context = canvasEl.getContext('2d', { willReadFrequently: true });
          if (!context) return;
          context.drawImage(videoEl, 0, 0, width, height);
          const image = context.getImageData(0, 0, width, height);
          const code = decode(image.data, width, height);
          if (code?.data) {
            stop();
            onResultRef.current(code.data);
          }
        }, SCAN_INTERVAL_MS);
      } catch (caught) {
        if (stopped) return;
        const name = caught instanceof DOMException ? caught.name : '';
        setError(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'Camera access was blocked. Allow it in your browser, or paste the code instead.'
            : 'No camera available here. Paste the code instead.',
        );
      }
    })();

    return stop;
  }, []);

  return (
    <div class="scanner" role="dialog" aria-modal="true" aria-label="Scan a QR code">
      <div class="scanner__stage">
        <video ref={videoRef} class="scanner__video" playsInline muted />
        <div class="scanner__reticle" aria-hidden="true" />
      </div>
      <canvas ref={canvasRef} class="visually-hidden" />
      {error ? (
        <p class="scanner__error" role="alert">
          {error}
        </p>
      ) : (
        <p class="scanner__hint">Hold the other screen’s QR code inside the frame.</p>
      )}
      <button type="button" class="btn btn--ghost btn--small" onClick={onClose}>
        Stop camera
      </button>
    </div>
  );
}
