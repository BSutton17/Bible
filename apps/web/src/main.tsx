import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initDuo } from './duo'

// iPhone Duo: tag <html> with the fold state before the first paint, so the
// right layout is there from the start (see duo for how it is detected).
initDuo()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
