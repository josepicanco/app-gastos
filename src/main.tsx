import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './estilo.css'

// não abre dentro de outra página
if (window.top === window.self && location.hash === '#exemplo') void import('./Exemplo')
else if (window.top === window.self) createRoot(document.getElementById('raiz')!).render(<StrictMode><App /></StrictMode>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js')
