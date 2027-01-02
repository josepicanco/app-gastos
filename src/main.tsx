import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Exemplo } from './Exemplo'
import './estilo.css'

// não abre dentro de outra página
if (window.top === window.self) createRoot(document.getElementById('raiz')!).render(<StrictMode>{location.hash === '#exemplo' ? <Exemplo /> : <App />}</StrictMode>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js')
