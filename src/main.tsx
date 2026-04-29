import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { SisterChatProvider } from './context/SisterChatContext'
import { ToastProvider } from './context/ToastContext'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SisterChatProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </SisterChatProvider>
  </React.StrictMode>,
)
