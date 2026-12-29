import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { exemplo } from '../tests/exemplo'
import { App, Dentro } from './App'
import './estilo.css'

// não abre dentro de outra página
if (window.top === window.self) createRoot(document.getElementById('raiz')!).render(<StrictMode>{location.hash === '#exemplo' ? <Dentro fonte={exemplo(2026, '2026-12-28').fonte} /> : <App />}</StrictMode>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js')
