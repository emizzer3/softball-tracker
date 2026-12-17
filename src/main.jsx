import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

import { openStorage } from './persistence'
import { seedWebBetaPractice } from './webBeta'

const root = createRoot(document.getElementById('root'))
try {
  openStorage()
  seedWebBetaPractice()
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  )
} catch {
  root.render(<main role="alert" className="p-6">
    <h1 className="font-bold">Saved data could not be opened</h1>
    <p>Keep this app installed and do not clear its data. Free device space or update the app, then retry.</p>
    <button className="btn btn-primary btn-md" onClick={() => location.reload()}>Retry</button>
  </main>)
}
