/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_SIGNAL_BROKERS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
