import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Limpiar el parámetro interno ?_v= usado para saltar caché tras una actualización automática
try {
  const currentUrl = new URL(window.location.href);
  if (currentUrl.searchParams.has('_v')) {
    currentUrl.searchParams.delete('_v');
    const cleanUrl = currentUrl.pathname + (currentUrl.search || '') + currentUrl.hash;
    window.history.replaceState(null, '', cleanUrl);
  }
} catch {
  // Ignorar
}

// Bloquear el cambio accidental de números con la rueda del ratón en todos los inputs numéricos del sistema
document.addEventListener('wheel', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === 'number') {
    e.target.blur();
  } else if (
    document.activeElement instanceof HTMLInputElement &&
    document.activeElement.type === 'number'
  ) {
    document.activeElement.blur();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
