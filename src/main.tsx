import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './estilo.css'

const Exemplo = lazy(() => import('./Exemplo'))
if (location.hash === '#exemplo-cel') document.documentElement.style.zoom = '1.282'
// não abre dentro de outra página
if (window.top === window.self) createRoot(document.getElementById('raiz')!).render(<StrictMode>{location.hash.startsWith('#exemplo') ? <Suspense><Exemplo /></Suspense> : <App />}</StrictMode>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js')
