import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { AuthProvider } from './context/AuthContext';
import './index.css'
import './styles/metro.css'  
import { initDB } from './services/indexedDBService';

ReactDOM.createRoot(document.getElementById('root')).render(
  <AuthProvider>
    <App />
  </AuthProvider>,
)

// PWA - only register SW in production to avoid dev reload loops
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register(
        `${import.meta.env.BASE_URL}sw.js`,
        { scope: import.meta.env.BASE_URL, updateViaCache: 'none' } // 👈 evita cache del propio sw.js
      );
      console.log('SW registrado:', registration);

      // 👇 fuerza comprobación de nueva versión al cargar
      registration.update();

      await initDB();
      console.log('IndexedDB listo');

      setInterval(() => registration.update(), 60000);
    } catch (error) {
      console.error('SW registration failed:', error);
    }
  });
}