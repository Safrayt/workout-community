import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import "./styles/globals.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles/components/maplibre-overrides.css";
import App from './App.tsx'
import { reloadOnceForNewVersion } from './utils/chunkReload'

// Vite шлёт это событие, когда не удалось подгрузить файл страницы
// (обычно — вкладка осталась со старой версии сайта, см.
// utils/chunkReload.ts). Перезагружаем страницу один раз, и человек
// сразу получает свежую версию вместо экрана с ошибкой.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnceForNewVersion()) {
    event.preventDefault()
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
