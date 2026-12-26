import { useEffect } from 'react';
import { dismissNotice, useApp, type Notice } from '../state/store.js';
import { useT } from '../i18n/runtime.js';
import { CloseIcon } from '../ui/icons.js';

function NoticeIcon({ tone }: { tone: Notice['tone'] }) {
  const glyph = tone === 'success' ? <path d="M5.5 10.2l3 3 6-6.4" /> : tone === 'info' ? <path d="M10 9v5M10 6.2v.1" /> : <path d="M10 5.8v5M10 13.8v.1" />;
  return (
    <span className={'notice__icon notice__icon--' + tone} aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {glyph}
      </svg>
    </span>
  );
}

function NoticeItem({ notice }: { notice: Notice }) {
  const t = useT();
  useEffect(() => {
    if (notice.timeoutMs === null) return;
    const timer = setTimeout(() => dismissNotice(notice.id), notice.timeoutMs);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <div className={'notice notice--' + notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
      <NoticeIcon tone={notice.tone} />
      <span className="notice__text">{notice.text}</span>
      <button type="button" className="icon-button icon-button--small" aria-label={t('dialog.close')} onClick={() => dismissNotice(notice.id)}>
        <CloseIcon size={16} />
      </button>
    </div>
  );
}

/** Windows InfoBar-style messages along the top of the canvas area. */
export function Notices() {
  const notices = useApp((s) => s.notices);
  if (notices.length === 0) return null;
  return (
    <div className="notices">
      {notices.map((n) => (
        <NoticeItem key={n.id} notice={n} />
      ))}
    </div>
  );
}
