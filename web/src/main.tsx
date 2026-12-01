import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './styles.css'
import { trackVisibleViewport } from './ui/visibleViewport'
import { keepViewportWidth } from './ui/viewportWidth'

trackVisibleViewport()
keepViewportWidth()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
