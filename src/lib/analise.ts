import { cobertura } from './cobertura'
import type { Conta, Importacao, Lancamento, Titular } from './tipos'

/** Contas que os gráficos fazem. Tudo aqui é sobre lançamentos de uma moeda só: quem chama já separou. */
export type Lado = Titular | 'tudo'
const cent = (v: number) => Math.round(v * 100)
export const soma = (ls: Lancamento[]) => ls.reduce((s, l) => s + cent(l.valor), 0) / 100
export const de = (ls: Lancamento[], n: Lancamento['natureza']) => ls.filter(l => l.natureza === n)
export const mesDe = (l: Lancamento) => +l.data.slice(5, 7) - 1
const mais = (a: number, b: number) => (cent(a) + cent(b)) / 100

/** Entrou, saiu e o que passou entre pessoal e empresa. O repasse aparece nos dois extratos: vale, em cada mês, o lado mais completo. */
export function resumo(ls: Lancamento[], contas: Conta[], lado: Lado) {
  const dono = new Map(contas.map(c => [c.id, c.titular])), rep = de(ls, 'repasse')
  const passou = (m: string, t: Titular, sinal: number) => Math.abs(cent(soma(rep.filter(l => l.data.startsWith(m) && dono.get(l.conta_id) === t && l.valor * sinal > 0))))
  const meses = [...new Set(rep.map(l => l.data.slice(0, 7)))], paraPessoal = meses.reduce((s, m) => s + Math.max(passou(m, 'empresa', -1), passou(m, 'pessoal', 1)), 0) / 100, paraEmpresa = meses.reduce((s, m) => s + Math.max(passou(m, 'pessoal', -1), passou(m, 'empresa', 1)), 0) / 100
  const meus = lado === 'tudo' ? ls : ls.filter(l => dono.get(l.conta_id) === lado), entradas = soma(de(meus, 'receita')), saidas = -soma(de(meus, 'gasto'))
  const veio = lado === 'pessoal' ? paraPessoal : lado === 'empresa' ? paraEmpresa : 0, foi = lado === 'pessoal' ? paraEmpresa : lado === 'empresa' ? paraPessoal : 0
  return { entradas, saidas, veio, foi, entrou: mais(entradas, veio), saiu: mais(saidas, foi), sobrou: (cent(entradas) + cent(veio) - cent(saidas) - cent(foi)) / 100 }
}

export type Estado = 'completo' | 'parcial' | 'futuro'
/** Um mês só entra em média e comparação quando acabou e os extratos das contas que já têm algum cobrem ele todo. */
export function estados(contas: Conta[], imps: Importacao[], ano: number, hoje: string): Estado[] {
  const cob = contas.map(c => cobertura(imps.filter(i => i.conta_id === c.id), ano, hoje)), agora = +hoje.slice(0, 4) * 12 + +hoje.slice(5, 7) - 1
  return Array.from({ length: 12 }, (_, m) => {
    if (ano * 12 + m > agora) return 'futuro'
    if (ano * 12 + m === agora) return 'parcial'
    const antes = (i: number) => imps.some(x => x.conta_id === contas[i].id && x.inicio <= `${ano}-${String(m + 1).padStart(2, '0')}-31`)
    return cob.some((s, i) => s[m] === 'parte' || (s[m] === 'falta' && antes(i))) ? 'parcial' : 'completo'
  })
}

export const porMes = (ls: Lancamento[]) => { const v = Array<number>(12).fill(0); ls.forEach(l => { v[mesDe(l)] += cent(l.valor) }); return v.map(x => x / 100) }
export const media = (v: number[], e: Estado[]) => { const c = v.filter((_, i) => e[i] === 'completo'); return c.length ? Math.round(c.reduce((a, b) => a + b, 0) / c.length * 100) / 100 : 0 }

/** Gasto somado dia a dia, para ver o ritmo do mês. */
export function acumulado(gastos: Lancamento[], ate: number): number[] {
  const dia = Array<number>(ate).fill(0)
  gastos.forEach(l => { const d = +l.data.slice(8); if (d <= ate) dia[d - 1] -= cent(l.valor) })
  let s = 0
  return dia.map(v => (s += v) / 100)
}

/** O que mudou de um mês para o outro, por categoria, da maior mudança para a menor. A chave pode juntar várias em uma. */
export function comparar(gastos: Lancamento[], a: number, b: number, chave: (l: Lancamento) => string | null = l => l.categoria_id) {
  const m = new Map<string | null, { a: number; b: number }>()
  gastos.forEach(l => { const i = mesDe(l); if (i !== a && i !== b) return; const k = chave(l), x = m.get(k) ?? { a: 0, b: 0 }; if (i === a) x.a -= cent(l.valor); if (i === b) x.b -= cent(l.valor); m.set(k, x) })
  return [...m].map(([id, x]) => ({ id, a: x.a / 100, b: x.b / 100, dif: (x.b - x.a) / 100 })).filter(x => x.a || x.b).sort((x, y) => Math.abs(y.dif) - Math.abs(x.dif))
}

const PASSOS: [string, (l: Lancamento) => boolean][] = [
  ['Recebeu', l => l.natureza === 'receita'],
  ['Gastou pela conta', l => l.natureza === 'gasto'],
  ['Pagou de fatura do cartão', l => /^(d[ée]bito por d[ií]vida )?pagamento (m[ií]nimo )?(d[ea] fatura|cart[ãa]o de cr[ée]dito)/i.test(l.descricao)],
  ['Empréstimos que caíram na conta', l => /empr[ée]stimo/i.test(l.descricao)],
  ['Dinheiro guardado em reserva', l => /^(dinheiro (reservado|retirado)|reserva\b)/i.test(l.descricao)],
  ['Conta Global', l => /conta global/i.test(l.descricao)],
]
/** Do saldo do começo ao saldo de agora: cada lançamento da conta cai em um passo, então a soma tem de dar no saldo. */
export function caminho(ls: Lancamento[], contas: Conta[], lado: Lado) {
  const dono = new Map(contas.map(c => [c.id, c.titular])), v = new Map<string, number>()
  ls.forEach(l => {
    const empresa = dono.get(l.conta_id) === 'empresa'
    const passo = l.natureza === 'repasse' ? lado === 'tudo' ? 'Entre você e a empresa' : (l.valor > 0) === empresa ? empresa ? 'Veio de você' : 'Foi para a empresa' : empresa ? 'Foi para você' : 'Veio da empresa'
      : PASSOS.find(([, f]) => f(l))?.[0] ?? 'Outras contas suas'
    v.set(passo, (v.get(passo) ?? 0) + cent(l.valor))
  })
  const ordem = ['Recebeu', 'Veio da empresa', 'Veio de você', 'Gastou pela conta', 'Pagou de fatura do cartão', 'Foi para você', 'Foi para a empresa', 'Entre você e a empresa', 'Empréstimos que caíram na conta', 'Conta Global', 'Dinheiro guardado em reserva', 'Outras contas suas']
  return ordem.filter(n => v.get(n)).map(n => ({ nome: n, valor: v.get(n)! / 100 }))
}

/** Marcas redondas do eixo, de zero até passar do maior valor. */
export function marcas(maior: number, quantas = 4): number[] {
  if (maior <= 0) return [0, 1]
  const bruto = maior / quantas, p = 10 ** Math.floor(Math.log10(bruto)), passo = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= bruto)!
  const v = [0]
  while (v[v.length - 1] < maior) v.push(Math.round((v[v.length - 1] + passo) * 100) / 100)
  return v
}
export function eixo(v: number): string {
  const f = (x: number) => x.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  return v >= 1e6 ? `${f(v / 1e6)} mi` : v >= 1000 ? `${f(v / 1000)} mil` : f(v)
}
