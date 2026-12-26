import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { setLogLevel } from '@tinta/shared';
import { App } from './App.js';
import './styles/tokens.css';
import './styles/base.css';
import './styles/controls.css';
import './styles/menu.css';
import './styles/menu-row.css';
import './styles/ribbon.css';
import './styles/workspace.css';
import './styles/status-bar.css';
import './styles/collab.css';
import './styles/dialog.css';
import './styles/settings.css';
import './styles/layers.css';
import './styles/classic.css';

setLogLevel(import.meta.env.DEV ? 'debug' : 'info');

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
