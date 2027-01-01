/// <reference types="vite/client" />

/** Injecté automatiquement au build par vite.config.ts (fuseau Europe/Paris) */
declare const __APP_LAST_UPDATED__: string;

interface ImportMetaEnv {
  readonly VITE_ADMIN_PIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

