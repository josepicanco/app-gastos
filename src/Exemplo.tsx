import { Dentro } from './App'
import { hoje } from './lib/dinheiro'
import { exemplo } from '../tests/exemplo'
const fonte = exemplo(2026, hoje()).fonte
export default () => <Dentro fonte={fonte} />
