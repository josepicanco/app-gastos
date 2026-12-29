import type { Base } from './api'
import type { Conta, Lancamento, Moeda, Viagem } from './tipos'

/** Marca de quem não tem categoria, para poder abrir esses gastos como os outros. */
export const SEM = 'sem'
type Cotacoes = Viagem['cotacoes']
type DaBase = Pick<Base, 'contas' | 'categorias' | 'viagens'>
export interface PorMoeda { moeda: Moeda; valor: number }
export interface Assunto { id: string; nome: string; viagem: Viagem | null; ls: Lancamento[]; reais: number; fora: PorMoeda[] }

/** Quanto se gastou em cada moeda. Estorno diminui. */
export function porMoeda(ls: Lancamento[], contas: Conta[]): PorMoeda[] {
  const de = new Map(contas.map(c => [c.id, c.moeda])), v = new Map<Moeda, number>()
  ls.forEach(l => { const m = de.get(l.conta_id) ?? 'BRL'; v.set(m, (v.get(m) ?? 0) - Math.round(l.valor * 100)) })
  return [...v].map(([moeda, c]) => ({ moeda, valor: c / 100 }))
}
/** O total em reais. Moeda sem cotação não entra nele: volta à parte, para aparecer na tela e não sumir. */
export function emReais(ls: Lancamento[], contas: Conta[], cotacoes: Cotacoes = {}): { reais: number; fora: PorMoeda[] } {
  let reais = 0; const fora: PorMoeda[] = []
  for (const x of porMoeda(ls, contas)) { const c = x.moeda === 'BRL' ? 1 : cotacoes[x.moeda]; if (c) reais += x.valor * c; else if (x.valor) fora.push(x) }
  return { reais: Math.round(reais * 100) / 100, fora }
}

/** Cada gasto fica em um lugar só: na viagem de que faz parte ou, fora de viagem, na categoria. Assim a soma da lista é o total. */
export function assuntos(gastos: Lancamento[], base: DaBase): Assunto[] {
  const viagens = new Set(base.viagens.map(v => v.id)), nomes = new Set(base.categorias.map(c => c.id)), soltos = gastos.filter(l => !l.viagem_id || !viagens.has(l.viagem_id))
  const monta = (id: string, nome: string, viagem: Viagem | null, ls: Lancamento[]): Assunto => ({ id, nome, viagem, ls, ...emReais(ls, base.contas, viagem?.cotacoes) })
  return [
    ...base.viagens.map(v => monta(v.id, `Viagem ${v.nome}`, v, gastos.filter(l => l.viagem_id === v.id))).reverse(),
    ...[...base.categorias.map(c => monta(c.id, c.nome, null, soltos.filter(l => l.categoria_id === c.id))), monta(SEM, 'Sem categoria', null, soltos.filter(l => !l.categoria_id || !nomes.has(l.categoria_id)))].sort((a, b) => b.reais - a.reais),
  ].filter(a => a.ls.length)
}

/** A soma de vários itens da lista. */
export function juntar(itens: Assunto[]): { reais: number; fora: PorMoeda[] } {
  const f = new Map<Moeda, number>()
  itens.forEach(a => a.fora.forEach(x => f.set(x.moeda, (f.get(x.moeda) ?? 0) + Math.round(x.valor * 100))))
  return { reais: itens.reduce((s, a) => s + Math.round(a.reais * 100), 0) / 100, fora: [...f].map(([moeda, c]) => ({ moeda, valor: c / 100 })) }
}
/** Tem gasto em outra moeda que foi convertido, então o total é aproximado. */
export const convertido = (a: Assunto, contas: Conta[]) => porMoeda(a.ls, contas).some(x => x.moeda !== 'BRL' && a.viagem?.cotacoes[x.moeda])

/** Do mês mais novo para o mais antigo, sem mudar a ordem de dentro. */
export function porMesAno(ls: Lancamento[]): { mes: string; ls: Lancamento[] }[] {
  const m = new Map<string, Lancamento[]>()
  ls.forEach(l => { const k = l.data.slice(0, 7), x = m.get(k); if (x) x.push(l); else m.set(k, [l]) })
  return [...m].sort((a, b) => a[0] < b[0] ? 1 : -1).map(([mes, x]) => ({ mes, ls: x }))
}
/** O primeiro e o último dia, para dizer de quando a quando a lista vai. */
export const periodo = (ls: Lancamento[]) => ls.reduce((p, l) => [l.data < p[0] ? l.data : p[0], l.data > p[1] ? l.data : p[1]], [ls[0]?.data ?? '', ls[0]?.data ?? ''])
