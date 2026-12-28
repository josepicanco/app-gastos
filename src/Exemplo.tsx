import { Dentro } from './App'
import { hoje } from './lib/dinheiro'
import { exemplo } from '../tests/exemplo'
const { fonte } = exemplo(2026, hoje())
export default function Exemplo() { const f = location.hash.includes('cel'); if (f) document.documentElement.style.setProperty('zoom', '1.282'); return <Dentro fonte={fonte} /> }
