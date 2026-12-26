/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SIGNALING_URL?: string;
  /** "mqtt" or "server": forces a signaling backend (see editor/collab.ts). */
  readonly VITE_SIGNALING?: string;
  /** Public web app URL used for invite links from the Windows app. */
  readonly VITE_PUBLIC_URL?: string;
}
