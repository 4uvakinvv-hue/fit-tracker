import './platform-compat.js';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import App from './App.jsx';
import './styles.css';
import './gym-screen.css';
import './challenges.css';
import './web-viewport.css';
import './desktop-workspace.css';
import './seasonal-atmosphere.css';

createRoot(document.getElementById('root')).render(<App />);

if ('serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
