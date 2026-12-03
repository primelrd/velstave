import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { IS_APP } from './platform.js';

const root = createRoot(document.getElementById('root'));
const show = (Component) =>
  root.render(
    <React.StrictMode>
      <Component />
    </React.StrictMode>,
  );

// The desktop app is only the studio; the website has the marketing and
// download pages too. Each build leaves the other branch out entirely.
if (IS_APP) import('./studio/Studio.jsx').then((m) => show(m.default));
else import('./App.jsx').then((m) => show(m.default));
