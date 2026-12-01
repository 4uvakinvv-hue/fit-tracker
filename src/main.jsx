import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './gym-screen.css';
import './challenges.css';

createRoot(document.getElementById('root')).render(<App />);

if ('serviceWorker' in navigator && !window.location.href.startsWith('https://localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
