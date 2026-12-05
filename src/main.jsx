import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import Studio from './studio/Studio.jsx';

const root = createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <Studio />
  </React.StrictMode>,
);
