import {
  AUTO_SIGNALING,
  createGuestSession,
  createHostSession,
  createSoloSession,
  isMqttSignalingUrl,
  MQTT_SIGNALING,
  SessionError,
  type Session,
  type SessionCloseReason,
} from '@tinta/multiplayer';
import { CHAT_HISTORY_LIMIT, createLogger, formatRoomCode, normalizeRoomCode, type Participant } from '@tinta/shared';
import { tr } from '../i18n/runtime.js';
import type { StringKey } from '../i18n/index.js';
import { getApp, pushNotice, setApp } from '../state/store.js';
import type { Editor } from './editor.js';
import { setInteraction } from './interaction.js';

const log = createLogger('collab');

const CUSTOM_SERVER_KEY = 'tinta.signaling.v1';
const CHAT_NOTICE_MAX = 120;
/** Where invite links point when the app runs from a non-shareable origin (the Windows app). */
const PUBLIC_APP_URL = (import.meta.env.VITE_PUBLIC_URL as string | undefined) || 'https://uesleidev2.github.io/tinta/';

/** Saved Settings override: a Tinta server URL, "mqtt", or MQTT broker URLs (wss://…). Empty = automatic. */
export function customServer(): string {
  try {
    return localStorage.getItem(CUSTOM_SERVER_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setCustomServer(value: string): void {
  try {
    if (value.trim()) localStorage.setItem(CUSTOM_SERVER_KEY, value.trim());
    else localStorage.removeItem(CUSTOM_SERVER_KEY);
  } catch (error) {
    log.warn('could not save the custom server', error);
  }
}

/** Turns what a person typed into a signaling URL, or null when it is not one. */
export function toSignalingUrl(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (/^mqtt:?$/i.test(value) || isMqttSignalingUrl(value)) return value.toLowerCase() === 'mqtt' ? MQTT_SIGNALING : value;
  if (/^wss?:\/\//i.test(value)) return MQTT_SIGNALING + value;
  if (/^https?:\/\//i.test(value)) return value.replace(/\/+$/, '');
  return null;
}

/** file:// pages have no server of ours and no shareable origin. */
function isAppShell(): boolean {
  return location.protocol === 'file:';
}

/**
 * Signaling backend: ?server=, then the Settings override, then VITE_SIGNALING (mqtt|server) and
 * VITE_SIGNALING_URL. Otherwise the dev server proxies our Socket.IO server; GitHub Pages and the Windows app
 * use public MQTT brokers; any other origin probes for our server ("npm start") and falls back to MQTT.
 */
export function signalingUrl(): string {
  const param = new URLSearchParams(location.search).get('server');
  const override = (param && toSignalingUrl(param)) || toSignalingUrl(customServer());
  if (override) return override;
  const mode = (import.meta.env.VITE_SIGNALING as string | undefined)?.toLowerCase();
  const configured = (import.meta.env.VITE_SIGNALING_URL as string | undefined) ?? '';
  if (mode === 'mqtt') return toSignalingUrl(configured) ?? MQTT_SIGNALING;
  if (mode === 'server' || configured) return configured || location.origin;
  if (isAppShell() || location.hostname.endsWith('.github.io')) return MQTT_SIGNALING;
  return import.meta.env.DEV ? location.origin : AUTO_SIGNALING + location.origin;
}

/** Shareable link to a room: this page's origin and base path, or the public web app from the Windows app. */
export function inviteLink(code: string): string {
  const url = new URL(isAppShell() ? PUBLIC_APP_URL : location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

export function roomFromUrl(): string | null {
  const raw = new URLSearchParams(location.search).get('room');
  return raw ? normalizeRoomCode(raw) : null;
}

function setRoomInUrl(code: string | null): void {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  history.replaceState(null, '', url);
}

export function displayName(): string {
  const name = getApp().displayName.trim();
  return name.length > 0 ? name : getApp().language === 'pt' ? 'Convidado' : 'Guest';
}

const ERROR_NOTICE: Partial<Record<string, StringKey>> = {
  'not-found': 'notice.roomNotFound',
  full: 'notice.roomFull',
  'protocol-mismatch': 'notice.protocol',
};

function reportError(error: unknown, code?: string): void {
  const key = error instanceof SessionError ? ERROR_NOTICE[error.code] : undefined;
  log.error('session error', error);
  pushNotice('error', tr(key ?? 'notice.serverUnreachable', { code: code ? formatRoomCode(code) : '' }), 8000);
}

const CLOSE_NOTICE: Record<SessionCloseReason, StringKey | null> = {
  left: null,
  'host-left': 'notice.hostLeft',
  'host-timeout': 'notice.hostTimeout',
  expired: 'notice.expired',
  kicked: 'notice.kicked',
  'connection-lost': 'notice.connectionLost',
  'protocol-mismatch': 'notice.protocol',
  'not-found': 'notice.roomNotFound',
  full: 'notice.roomFull',
};

/** Session-level UI bookkeeping: participants, join/leave notices, and falling back to solo on close. */
function watch(editor: Editor, session: Session): void {
  let known = new Map<string, Participant>(session.getParticipants().map((p) => [p.peerId, p]));
  setApp({ participants: session.getParticipants(), chat: [], chatUnread: 0 });
  session.on('chat', (message, replay) => {
    if (editor.session !== session) return;
    const mine = message.author === editor.selfId;
    const { chatOpen } = getApp();
    setApp((s) => ({ chat: [...s.chat, message].slice(-CHAT_HISTORY_LIMIT), chatUnread: chatOpen || mine ? s.chatUnread : s.chatUnread + 1 }));
    if (!chatOpen && !mine && !replay) {
      const text = message.text.length > CHAT_NOTICE_MAX ? message.text.slice(0, CHAT_NOTICE_MAX - 1) + '…' : message.text;
      pushNotice('info', `${message.name}: ${text}`, 5000);
    }
  });
  session.on('participants', (list) => {
    const next = new Map(list.map((p) => [p.peerId, p]));
    for (const p of list) {
      if (!known.has(p.peerId) && p.peerId !== editor.selfId) pushNotice('info', tr('notice.joined', { name: p.name }), 3500);
    }
    for (const [id, p] of known) {
      if (!next.has(id)) {
        if (id !== editor.selfId) pushNotice('info', tr('notice.left', { name: p.name }), 3500);
        editor.overlay.clearAuthor(id);
      }
    }
    known = next;
    setApp({ participants: list });
    setInteraction({ remoteRegions: editor.overlay.remoteRegions() });
  });
  session.on('closed', (reason) => {
    if (editor.session !== session) return;
    const key = CLOSE_NOTICE[reason];
    if (key) pushNotice(reason === 'left' ? 'info' : 'warning', tr(key, { code: '' }), null);
    goSolo(editor);
  });
}

function goSolo(editor: Editor): void {
  const solo = createSoloSession({ selfId: editor.selfId, startSeq: editor.doc.seq, history: editor.doc.historyIndex() });
  editor.overlay.clearRemote();
  setInteraction({ remoteRegions: [] });
  editor.bindSession(solo);
  editor.adoptPendingInto(solo);
  setApp({ participants: [], chat: [], chatOpen: false, chatUnread: 0 });
  setRoomInUrl(null);
}

export async function createRoom(editor: Editor): Promise<void> {
  if (getApp().busy) return;
  setApp({ busy: 'creating' });
  try {
    editor.finishTool();
    await editor.doc.idle();
    const doc = editor.doc;
    const session = await createHostSession({
      signalingUrl: signalingUrl(),
      name: displayName(),
      selfId: editor.selfId,
      startSeq: doc.seq,
      history: doc.historyIndex(),
      documentProvider: {
        getSync: (request) => editor.doc.getSync(request),
        getAsset: (id) => editor.doc.assets.get(id),
      },
    });
    const previous = editor.session;
    editor.bindSession(session);
    editor.adoptPendingInto(session);
    previous.leave();
    watch(editor, session);
    pushNotice('success', tr('notice.roomCreated', { code: formatRoomCode(session.inviteCode) }), 6000);
  } catch (error) {
    reportError(error);
  } finally {
    setApp({ busy: null });
  }
}

export async function joinRoom(editor: Editor, input: string): Promise<boolean> {
  const code = normalizeRoomCode(input);
  if (!code) {
    pushNotice('error', tr('notice.roomNotFound', { code: input.trim() }), 6000);
    return false;
  }
  if (getApp().busy) return false;
  setApp({ busy: 'joining' });
  try {
    const session = await createGuestSession({ signalingUrl: signalingUrl(), name: displayName(), selfId: editor.selfId, roomCode: code });
    editor.tool.cancel();
    const previous = editor.session;
    editor.bindSession(session);
    previous.leave();
    watch(editor, session);
    await editor.doc.sync(session.initialSync);
    setRoomInUrl(code);
    return true;
  } catch (error) {
    reportError(error, code);
    return false;
  } finally {
    setApp({ busy: null });
  }
}

/** Sends a chat line to the room; false when it was empty or the connection is not ready. */
export function sendChat(editor: Editor, text: string): boolean {
  if (editor.session.role === 'solo') return false;
  if (editor.session.sendChat(text)) return true;
  if (text.trim()) pushNotice('warning', tr('chat.notSent'), 4000);
  return false;
}

export function leaveRoom(editor: Editor): void {
  const session = editor.session;
  if (session.role === 'solo') return;
  if (session.role === 'host') pushNotice('info', tr('notice.hostEnded'), 4000);
  session.leave();
}

export function kick(editor: Editor, peerId: string): void {
  if (editor.session.role === 'host') editor.session.kick(peerId);
}

/** Ends the room cleanly when the tab closes so guests learn immediately. */
export function installUnloadHandler(editor: Editor): () => void {
  const onUnload = () => {
    if (editor.session.role !== 'solo') editor.session.leave();
  };
  window.addEventListener('pagehide', onUnload);
  return () => window.removeEventListener('pagehide', onUnload);
}
