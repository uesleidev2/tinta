import { useT } from '../../i18n/runtime.js';
import { setApp, useApp } from '../../state/store.js';

/** Status bar indicator: room state, link type and people count. Opens the collaboration panel. */
export function ConnectionStatus() {
  const t = useT();
  const session = useApp((s) => s.session);
  const count = useApp((s) => s.participants.length);
  if (session.role === 'solo') return null;

  let tone: 'ok' | 'warn' | 'busy' = 'ok';
  let text: string;
  if (session.status === 'connecting') {
    tone = 'busy';
    text = t('conn.connecting');
  } else if (session.status === 'reconnecting') {
    tone = 'busy';
    text = t('conn.reconnecting');
  } else if (session.role === 'guest' && !session.hostOnline) {
    tone = 'warn';
    text = t('conn.hostAway');
  } else {
    text = count === 1 ? t('conn.person') : t('conn.people', { count });
    if (session.role === 'guest') {
      text += ' · ' + (session.link === 'relay' ? t('link.relay') : t('link.direct'));
      if (session.rttMs !== null) text += ` · ${session.rttMs} ms`;
      if (session.link === 'relay') tone = 'warn';
    }
  }

  return (
    <button type="button" className={'conn-status conn-status--' + tone} onClick={() => setApp({ collabOpen: true })}>
      <span className="conn-status__dot" aria-hidden="true" />
      <span>{text}</span>
    </button>
  );
}
