import type { Base } from './api'
import { SEM } from './assuntos'
import { datas, maisDias, maisMeses } from './previsao'
import type { Lancamento, Plano, Previsto } from './tipos'

/** O plano do ano: o mesmo mês do ano anterior, o que se espera gastar, a meta e o que já foi gasto. Tudo em reais, pessoal e empresa juntos. */
type DaBase = Pick<Base, 'contas' | 'categorias' | 'limites' | 'viagens' | 'importacoes' | 'previstos' | 'planos' | 'pontuais'>
type Doze = number[]
const zeros = (): Doze => Array<number>(12).fill(0), cent = (v: number) => Math.round(v * 100)
const absoluto = (d: string) => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1
const primeiro = (abs: number) => `${Math.floor(abs / 12)}-${String(abs % 12 + 1).padStart(2, '0')}-01`
export const somar = (v: Doze) => v.reduce((a, b) => a + cent(b), 0) / 100
const combina = (padrao: string | null, descricao: string) => !!padrao && padrao.split('|').some(p => p.trim() && descricao.toLowerCase().includes(p.trim().toLowerCase()))

export interface Linha {
  id: string; nome: string
  /** ano anterior: o que se repete e o que aconteceu uma vez só */
  antes: Doze; pontual: Doze
  /** a previsão é a soma destes três */
  certo: Doze; media: Doze; suposto: Doze
  previsto: Doze; meta: Doze; real: Doze
  teto: number | null
  /** só tem conta certa ou pontual: não há o que cortar, a meta acompanha a previsão */
  fixa: boolean
  /** viagem e festa: aparece com o que custou de verdade nos dois anos, mas fica fora da comparação e da economia */
  aparte: boolean
}
export interface Item { id: string; categoria_id: string | null; descricao: string; tipo: Plano['tipo']; nota: string | null; meses: Doze; total: number; plano: Plano | null; previsto: Previsto | null }
export interface Entrada extends Item { real: Doze }
export interface DoPlano { ano: number; mes: number; linhas: Linha[]; itens: Item[]; entradas: Entrada[]; /** o que entrou e nenhum item explica */ outras: Doze; outrasAntes: Doze; parcelas: Map<string, Doze>; semCotacao: boolean }

const PARCELA = /^(.*?) - Parcela (\d+)\/(\d+)$/i
/** Parcelas de compras já feitas que ainda vão cair, por subcategoria e mês. Só olha lançamentos antes de limite e nada cai antes do mês piso. */
export function parcelasPorVir(ls: { l: Lancamento; sub: string; reais: number }[], fechaDia: Map<string, number>, limite: string, piso: number): Map<string, Map<number, number>> {
  const velho = maisDias(primeiro(piso), -50), r = new Map<string, Map<number, number>>()
  const ps = ls.flatMap(x => { const p = PARCELA.exec(x.l.descricao); return p && x.l.data < limite && x.l.data >= velho ? [{ ...x, nome: p[1].toLowerCase(), n: +p[2], t: +p[3] }] : [] })
  const usadas = new Set<string>()
  // a última parcela que apareceu de cada compra; duas compras iguais na mesma loja contam duas vezes
  for (const p of [...ps].sort((a, b) => a.n - b.n)) {
    const seguinte = ps.find(q => !usadas.has(q.l.id) && q.l.conta_id === p.l.conta_id && q.nome === p.nome && q.t === p.t && q.n === p.n + 1 && q.l.data >= p.l.data && Math.abs(q.reais - p.reais) <= 1)
    if (seguinte) { usadas.add(seguinte.l.id); continue }
    if (p.n >= p.t) continue
    // compra feita depois do fechamento só tem a segunda parcela um mês mais tarde
    const pula = p.n === 1 && +p.l.data.slice(8) > (fechaDia.get(p.l.conta_id) ?? 31) ? 1 : 0, um = Math.max(absoluto(p.l.data) + 1 + pula, piso), m = r.get(p.sub) ?? new Map<number, number>()
    for (let k = 0; k < p.t - p.n; k++) m.set(um + k, (m.get(um + k) ?? 0) + cent(p.reais))
    r.set(p.sub, m)
  }
  return r
}

export function planoDoAno(base: DaBase, gastos: Lancamento[], receitas: Lancamento[], ano: number, hoje: string): DoPlano {
  const moeda = new Map(base.contas.map(c => [c.id, c.moeda])), viagens = new Map(base.viagens.map(v => [v.id, v])), nomes = new Map(base.categorias.map(c => [c.id, c.nome]))
  const daViagem = base.categorias.find(c => c.nome === 'Viagem')?.id ?? SEM, agora = absoluto(hoje), zero = ano * 12
  let semCotacao = false
  const reais = (l: Lancamento) => { const m = moeda.get(l.conta_id) ?? 'BRL', c = m === 'BRL' ? 1 : viagens.get(l.viagem_id ?? '')?.cotacoes[m]; if (!c) { semCotacao = true; return 0 } return -l.valor * c }
  const meus = gastos.filter(l => l.data >= `${ano - 1}-01-01` && l.data <= `${ano}-12-31`).map(l => ({ l, sub: l.viagem_id && viagens.has(l.viagem_id) ? daViagem : nomes.has(l.categoria_id ?? '') ? l.categoria_id! : SEM, reais: reais(l) }))
  const catPontual = new Set(base.pontuais.flatMap(p => p.categoria_id ?? [])), lancPontual = new Set(base.pontuais.flatMap(p => p.lancamento_id ?? []))
  const ehPontual = (x: { l: Lancamento; sub: string }) => !!x.l.viagem_id || catPontual.has(x.sub) || lancPontual.has(x.l.id)

  const item = (p: Plano): Item => { const de = absoluto(p.inicio) - zero, meses = zeros().map((_, m) => m >= de && m < de + p.meses ? p.valor : 0); return { id: p.id, categoria_id: p.categoria_id, descricao: p.descricao, tipo: p.tipo, nota: p.nota, meses, total: somar(meses), plano: p, previsto: null } }
  const dePrevisto = (p: Previsto): Item => {
    const meses = zeros().map((_, m) => {
      const ini = primeiro(zero + m), vezes = datas({ ...p, pulados: [] }, ini, maisDias(maisMeses(ini, 1), -1)).length
      // mudar a próxima data não apaga do plano os meses que já passaram
      const passou = p.mensal && zero + m < agora && zero + m < absoluto(p.inicio) ? 1 : 0
      return (cent(-p.valor) * Math.max(vezes, passou)) / 100
    })
    return { id: p.id, categoria_id: p.categoria_id!, descricao: p.descricao, tipo: 'certo', nota: null, meses, total: somar(meses), plano: null, previsto: p }
  }
  const todos = [...base.previstos.filter(p => p.categoria_id && p.situacao === 'ativo' && p.valor < 0 && !p.para_conta_id).map(dePrevisto), ...base.planos.map(item)].filter(i => i.total > 0)
  const itens = todos.filter(i => i.categoria_id), fechaDia = new Map<string, number>()
  base.importacoes.filter(i => /^fatura:/.test(i.referencia)).sort((a, b) => a.fim < b.fim ? -1 : 1).forEach(i => fechaDia.set(i.conta_id, +i.fim.slice(8)))

  // parcelas: para um mês que já começou vale o que se sabia antes dele, para a previsão não mudar quando a parcela cai
  const parcelas = new Map<string, Doze>(), guarda = (v: Map<string, Map<number, number>>, m: number) => v.forEach((x, sub) => { const c = x.get(zero + m); if (c) { const a = parcelas.get(sub) ?? zeros(); a[m] = c / 100; parcelas.set(sub, a) } })
  const futuras = parcelasPorVir(meus, fechaDia, '9999', Math.max(agora, zero))
  for (let m = 0; m < 12; m++) guarda(zero + m <= agora ? parcelasPorVir(meus, fechaDia, primeiro(zero + m), zero + m) : futuras, m)

  const linhas = [...base.categorias, { id: SEM, nome: 'Sem categoria' }].map((c): Linha => {
    const ls = meus.filter(x => x.sub === c.id), dela = itens.filter(i => i.categoria_id === c.id && i.tipo !== 'fora'), a = zeros(), po = zeros(), re = zeros(), aparte = catPontual.has(c.id) || c.id === daViagem && c.id !== SEM; let base12 = 0
    for (const x of ls) {
      const m = absoluto(x.l.data) - zero, v = cent(x.reais)
      if (m >= 0) { re[m] += v; continue }
      if (!aparte && ehPontual(x)) { po[m + 12] += v; continue }
      a[m + 12] += v
      if (!dela.some(i => i.plano && combina(i.plano.padrao, x.l.descricao))) base12 += v
    }
    const troca = dela.some(i => i.previsto || i.plano?.troca_media), fixa = troca || aparte
    const med = fixa ? 0 : Math.max(0, Math.round(base12 / 12)), par = (parcelas.get(c.id) ?? zeros()).map(cent)
    const de = (t: Plano['tipo'], m: number) => dela.filter(i => i.tipo === t).reduce((s, i) => s + cent(i.meses[m]), 0)
    dela.filter(i => i.plano?.direto).forEach(i => i.meses.forEach((v, m) => { if (zero + m <= agora && !ls.some(x => absoluto(x.l.data) === zero + m && combina(i.plano!.padrao, x.l.descricao))) re[m] += cent(v) }))
    const certo = zeros().map((_, m) => de('certo', m) + par[m]), suposto = zeros().map((_, m) => de('suposicao', m)), media = par.map(p => Math.max(0, med - p)), previsto = certo.map((v, m) => v + suposto[m] + media[m])
    const t = base.limites.find(l => l.categoria_id === c.id && l.moeda === 'BRL'), teto = t ? Number(t.valor) : null
    // a meta nunca fica acima da previsão nem abaixo do que já está comprometido
    const meta = previsto.map((v, m) => fixa || teto === null ? v : Math.max(Math.min(cent(teto), v), certo[m])), r = (v: Doze) => v.map(x => x / 100)
    return { id: c.id, nome: c.nome, antes: r(a), pontual: r(po), certo: r(certo), media: r(media), suposto: r(suposto), previsto: r(previsto), meta: r(meta), real: r(re), teto, fixa, aparte }
  }).filter(x => [x.antes, x.pontual, x.previsto, x.meta, x.real].some(v => v.some(y => y !== 0)))

  const entradas = todos.filter(i => !i.categoria_id).map((i): Entrada => ({ ...i, real: zeros() })), outras = zeros(), outrasAntes = zeros()
  for (const l of receitas) {
    if ((moeda.get(l.conta_id) ?? 'BRL') !== 'BRL' || lancPontual.has(l.id)) continue // empréstimo que caiu na conta não é ganho
    const m = absoluto(l.data) - zero, dona = entradas.find(e => combina(e.plano?.padrao ?? null, l.descricao))
    if (m >= 0 && m < 12) (dona ? dona.real : outras)[m] += cent(l.valor)
    else if (m >= -12 && m < 0 && !dona) outrasAntes[m + 12] += cent(l.valor)
  }
  entradas.forEach(e => { e.real = e.real.map(v => v / 100) })
  return { ano, mes: Math.min(11, Math.max(0, agora - zero)), linhas, itens, entradas, outras: outras.map(v => v / 100), outrasAntes: outrasAntes.map(v => v / 100), parcelas, semCotacao }
}

/** Soma várias linhas em uma, para a categoria inteira ou o total. */
export function total(ls: Linha[], id = '', nome = ''): Linha {
  const s = (f: (l: Linha) => Doze) => zeros().map((_, m) => ls.reduce((x, l) => x + cent(f(l)[m]), 0) / 100)
  return { id, nome, antes: s(l => l.antes), pontual: s(l => l.pontual), certo: s(l => l.certo), media: s(l => l.media), suposto: s(l => l.suposto), previsto: s(l => l.previsto), meta: s(l => l.meta), real: s(l => l.real), teto: null, fixa: ls.every(l => l.fixa), aparte: ls.length > 0 && ls.every(l => l.aparte) }
}

export interface Falta { meta: Doze; /** a parte da meta que é viagem e festa */ aparte: Doze; extras: Doze; entra: Doze; talvez: Doze; /** por mês, no ano */ sem: number; com: number; sobra: Doze }
/** Quanto precisa entrar por fora para o ano fechar com a meta e os itens escolhidos. Não usa o dinheiro que já está em conta. */
export function falta(p: DoPlano): Falta {
  const s = (v: Item[]) => zeros().map((_, m) => v.reduce((x, i) => x + cent(i.meses[m]), 0) / 100)
  const meta = total(p.linhas).meta, extras = s(p.itens.filter(i => i.tipo === 'fora' && i.plano?.na_meta)), entra = s(p.entradas.filter(e => e.tipo !== 'fora')), talvez = s(p.entradas.filter(e => e.tipo === 'fora'))
  const ano = (somar(meta) + somar(extras) - somar(entra)), pormes = (v: number) => Math.max(0, Math.round(v / 12 * 100) / 100)
  return { meta, aparte: total(p.linhas.filter(l => l.aparte)).meta, extras, entra, talvez, sem: pormes(ano), com: pormes(ano - somar(talvez)), sobra: meta.map((v, m) => (cent(entra[m]) - cent(v) - cent(extras[m])) / 100) }
}
