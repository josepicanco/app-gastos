import type { Importacao } from './tipos'
export type Situacao = 'tem' | 'parte' | 'falta' | 'futuro'
const DIA = 86400000
/** Situação de cada mês do ano para uma conta, olhando os períodos dos arquivos importados. */
export function cobertura(imps: Pick<Importacao, 'inicio' | 'fim'>[], ano: number, hoje: string): Situacao[] {
  const t = (s: string) => Date.parse(s + 'T00:00:00Z')
  return Array.from({ length: 12 }, (_, m) => {
    const ini = Date.UTC(ano, m, 1), fimMes = Date.UTC(ano, m + 1, 0)
    if (ini > t(hoje)) return 'futuro'
    let dias = 0, com = 0
    for (let d = ini; d <= fimMes; d += DIA) { dias++; if (imps.some(i => t(i.inicio) <= d && d <= t(i.fim))) com++ }
    return com === dias ? 'tem' : com ? 'parte' : 'falta'
  })
}
