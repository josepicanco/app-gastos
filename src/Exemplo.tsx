import { createRoot } from 'react-dom/client'
import { exemplo } from '../tests/exemplo'
import { Dentro } from './App'

createRoot(document.getElementById('raiz')!).render(<Dentro fonte={exemplo(2026, '2026-12-28').fonte} />)
