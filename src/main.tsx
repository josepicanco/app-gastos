import { createRoot } from 'react-dom/client'
import { Dentro } from './App'
import { exemplo } from '../tests/exemplo'
import './estilo.css'
const { fonte } = exemplo(2026, '2026-12-28')
createRoot(document.getElementById('root') ?? document.body.appendChild(document.createElement('div'))).render(<Dentro fonte={fonte} />)
