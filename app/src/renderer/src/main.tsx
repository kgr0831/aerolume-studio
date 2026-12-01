import './platform/install'
import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { useStudio, clock } from './state/store'
import { loadSeoulDemo } from './state/demo'

// QA/automation handle (screenshots, e2e). Read-only access to the same store the UI uses.
Object.assign(window, { __aerolume: { useStudio, clock, loadSeoulDemo } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
