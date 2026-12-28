import type { Conta, Importacao, Lancamento, Posicao, Previsto } from './tipos'

/** Tudo em reais e só com contas em reais. Nada daqui vira lançamento nem entra nos totais de gasto. */
const cent = (v: number) => Math.round(v * 100)
const soma = (v: number[]) => v.reduce((s, x) => s + cent(x), 0) / 100
const DIA = 86400000, t = (d: string) => Date.parse(d + 'T00:00:00Z'), iso = (n: number) => new Date(n).toISOString().slice(0, 10)
export const maisDias = (d: string, n: number) => iso(t(d) + n * DIA)
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m + 1, 0)).getUTCDate()
/** Mesma data n meses depois; dia 31 vira o último dia do mês. */
export function maisMeses(d: string, n: number, dia = +d.slice(8)) {
  const x = +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1 + n, a = Math.floor(x / 12), m = x % 12
  return `${a}-${String(m + 1).padStart(2, '0')}-${String(Math.min(dia, ultimoDia(a, m))).padStart(2, '0')}`
}
const diaUtil = (d: string) => { let x = d; while (x.slice(5) === '01-01' || [0, 6].includes(new Date(t(x)).getUTCDay())) x = maisDias(x, 1); return x }
export const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n ? (s[Math.floor((n - 1) / 2)] + s[Math.ceil((n - 1) / 2)]) / 2 : 0 }
const PARCELA = / - Parcela (\d+)\/(\d+)$/
const CHEQUE = /cheque especial/i, ENCARGO = /^(iof|juros|multa|rendimento|encerramento|estorno|ajuste)/i
/** O miolo do nome: "Boleto Fulano S.A" e "Pix para Fulano SA" viram a mesma coisa. */
export const miolo = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/^(boleto|pix (para|de)|transferencia (para|de)|pagamento( de)?|debito por divida) /, '').replace(/[^a-z0-9]/g, '').slice(0, 12)

export interface Evento { data: string; conta_id: string; valor: number; nome: string; detalhe?: string; tipo: 'previsto' | 'fatura' | 'estimativa' | 'juros'; atrasado?: boolean; previsto?: Previsto; vence?: string; cartao?: string; partes?: { nome: string; valor: number }[] }

/** Datas em que um previsto cai, de de até ate, já sem as encerradas e as tiradas. */
export function datas(p: Previsto, de: string, ate: string): string[] {
  const r: string[] = [], n = p.mensal ? p.vezes ?? 600 : 1
  for (let i = 0; i < n; i++) { const d = maisMeses(p.inicio, i); if (d > ate || (p.fim && d > p.fim)) break; if (d >= de && !p.pulados.includes(d)) r.push(d) }
  return r
}
/** O previsto já apareceu no extrato? Mesmo nome (ou mesmo valor), perto da data. */
const apareceu = (p: Previsto, d: string, ls: Lancamento[]) => ls.some(l => l.conta_id === p.conta_id && l.valor * p.valor > 0 && Math.abs(t(l.data) - t(d)) <= 7 * DIA
  && (cent(l.valor) === cent(p.valor) || (!!p.padrao && miolo(l.descricao).startsWith(miolo(p.padrao)))))

export interface Fatura { cartao: Conta; fecha: string; vence: string; valor: number; partes: { nome: string; valor: number }[]; fechada: boolean }
/** A fatura fechada que falta pagar e as próximas, com o que já se sabe delas: compras feitas, parcelas, assinaturas e a estimativa do resto. */
export function faturas(c: Conta, pos: Posicao | undefined, imps: Importacao[], ls: Lancamento[], previstos: Previsto[], ate: string, hoje: string): Fatura[] {
  const minhas = imps.filter(i => i.conta_id === c.id && /^fatura:\d{4}-\d\d-\d\d/.test(i.referencia)).sort((a, b) => a.fim < b.fim ? 1 : -1), ult = minhas[0]
  if (!ult) return []
  const vencDe = (i: Importacao) => i.referencia.slice(7, 17), diaVence = Math.min(...minhas.slice(0, 6).map(i => +vencDe(i).slice(8))), fechaAntes = maisMeses(ult.fim, -1)
  // a compra de poucos dias antes do fechamento que o banco mostra na fatura aberta é da próxima
  const doBanco = imps.some(i => i.conta_id === c.id && i.referencia === 'banco'), ficouFora = (l: Lancamento) => doBanco && !l.importacao_id && !l.chave && l.data <= ult.fim && l.data >= maisDias(ult.fim, -10)
  const meus = ls.filter(l => l.conta_id === c.id && l.natureza === 'gasto'), daUltima = meus.filter(l => l.importacao_id ? l.importacao_id === ult.id : l.data > fechaAntes && l.data <= ult.fim && !ficouFora(l))
  const novas = meus.flatMap(l => l.importacao_id === ult.id ? [] : l.data > ult.fim ? [l] : ficouFora(l) ? [{ ...l, data: maisDias(ult.fim, 1) }] : []), r: Fatura[] = []
  const deve = soma([pos?.saldo ?? 0, -soma(novas.map(l => l.valor))])
  if (deve < 0) r.push({ cartao: c, fecha: ult.fim, vence: vencDe(ult), valor: deve, partes: [], fechada: true })
  let sobra = Math.max(0, deve) // pago além da última fatura importada: abate das que fecharam depois dela
  const parcelas = (de: Lancamento[], k: number) => soma(de.flatMap(l => { const p = PARCELA.exec(l.descricao); return p && +p[1] + k <= +p[2] ? [l.valor] : [] }))
  const doCartao = previstos.filter(p => p.conta_id === c.id && p.situacao === 'ativo'), fixos = doCartao.filter(p => p.tipo === 'fixo'), estima = doCartao.filter(p => p.tipo === 'estimativa')
  const ehFixo = (l: Lancamento) => fixos.some(p => p.padrao && miolo(l.descricao).startsWith(miolo(p.padrao)))
  const porFatura: Lancamento[][] = [daUltima] // compras de cada fatura, a partir da última importada
  for (let k = 1; k < 40; k++) {
    const vence = maisMeses(vencDe(ult), k, diaVence); if (vence > ate) break
    const de = maisDias(maisMeses(ult.fim, k - 1), 1), fecha = maisMeses(ult.fim, k), feitas = novas.filter(l => l.data >= de && l.data <= fecha), jaFechou = fecha < hoje
    // a parcela que o banco já lançou não soma de novo com a que se esperava
    const veio = feitas.some(l => +(PARCELA.exec(l.descricao)?.[1] ?? 1) > 1) || jaFechou
    const esperadas = veio ? 0 : parcelas(porFatura[k - 1], 1)
    const assin = jaFechou ? 0 : soma(fixos.flatMap(p => datas(p, de, fecha).filter(d => !apareceu(p, d, feitas)).map(() => p.valor)))
    const soltas = feitas.filter(l => +(PARCELA.exec(l.descricao)?.[1] ?? 1) === 1 && !ehFixo(l))
    const teto = jaFechou ? 0 : soma(estima.flatMap(p => datas(p, de, fecha).map(() => p.valor))), resto = Math.min(0, soma([teto, -soma(soltas.map(l => l.valor))]))
    porFatura.push(veio ? feitas : [...feitas, ...porFatura[k - 1].flatMap(l => { const p = PARCELA.exec(l.descricao); return p && +p[1] < +p[2] ? [{ ...l, descricao: l.descricao.replace(PARCELA, ` - Parcela ${+p[1] + 1}/${p[2]}`) }] : [] })])
    const partes = [{ nome: 'Compras já feitas', valor: soma(feitas.map(l => l.valor)) }, { nome: 'Parcelas', valor: esperadas }, { nome: 'Repetem todo mês', valor: assin }, { nome: 'Estimativa do resto', valor: jaFechou ? 0 : resto }].filter(p => p.valor)
    const cheia = soma(partes.map(p => p.valor)), usa = jaFechou ? Math.min(sobra, -cheia) : 0; sobra = soma([sobra, -usa])
    const valor = soma([cheia, usa])
    if (valor < 0) r.push({ cartao: c, fecha, vence, valor, partes: jaFechou ? [] : partes, fechada: jaFechou })
  }
  return r
}

/** Saldo no fim de cada dia, voltando do saldo de um dia conhecido. */
export function diario(ls: Lancamento[], saldoFim: number, de: string, ate: string) {
  const porDia = new Map<string, number>(); ls.forEach(l => porDia.set(l.data, (porDia.get(l.data) ?? 0) + cent(l.valor)))
  const r: { data: string; saldo: number }[] = []
  for (let d = ate, s = cent(saldoFim); d >= de; d = maisDias(d, -1)) { r.push({ data: d, saldo: s / 100 }); s -= porDia.get(d) ?? 0 }
  return r.reverse()
}
const negativo = (d: { saldo: number }[]) => -soma(d.map(x => Math.min(0, x.saldo)))

/** O banco cobra o cheque especial no começo do mês seguinte: estima a próxima cobrança pelo uso deste mês e pelo preço da última. */
export function jurosPorVir(conta: Conta, pos: Posicao | undefined, ls: Lancamento[], hoje: string): Evento | null {
  if (pos?.saldo == null || !pos.base_data) return null
  const meus = ls.filter(l => l.conta_id === conta.id), cobr = meus.filter(l => CHEQUE.test(l.descricao) && l.valor < 0), ult = cobr.map(l => l.data).sort().pop()
  if (!ult) return null
  const mes = ult.slice(0, 8) + '01', cobrado = -soma(cobr.filter(l => l.data.slice(0, 7) === ult.slice(0, 7)).map(l => l.valor)), fim = maisDias(maisMeses(mes, 1), -1), vence = diaUtil(maisMeses(mes, 1))
  if (pos.base_data >= vence || maisDias(vence, 7) < hoje) return null
  const dias = diario(meus.filter(l => l.data <= hoje), pos.saldo, maisMeses(mes, -1), hoje), antes = negativo(dias.filter(d => d.data < mes)), agora = negativo(dias.filter(d => d.data >= mes && d.data <= fim))
  if (!antes || !agora) return null
  return { data: vence < hoje ? hoje : vence, conta_id: conta.id, valor: -Math.round(cobrado * agora / antes * 100) / 100, nome: 'Juros do cheque especial', detalhe: 'Estimativa pelo que você usou no mês', tipo: 'juros', atrasado: vence < hoje }
}

export interface Previa { eventos: Evento[]; dias: { data: string; total: number }[]; contas: { conta: Conta; hoje: number; menor: number; quando: string; primeiro: string | null; fim: number }[]; semSaldo: Conta[]; faturas: Fatura[]; hoje: number }
export function prever({ contas: todas, posicao, importacoes, previstos, ls, hoje, ate }: { contas: Conta[]; posicao: Posicao[]; importacoes: Importacao[]; previstos: Previsto[]; ls: Lancamento[]; hoje: string; ate: string }): Previa {
  const contas = todas.filter(c => c.moeda === 'BRL'), pos = new Map(posicao.map(p => [p.conta_id, p])), bancos = contas.filter(c => c.tipo === 'conta' && pos.get(c.id)?.saldo != null), ids = new Set(bancos.map(c => c.id))
  const ativos = previstos.filter(p => p.situacao === 'ativo'), ev: Evento[] = [], dentro = (d: string) => d < hoje ? hoje : d
  const fats = contas.filter(c => c.tipo === 'cartao').flatMap(c => faturas(c, pos.get(c.id), importacoes, ls, previstos, ate, hoje))
  fats.forEach(f => { if (f.cartao.paga_por && ids.has(f.cartao.paga_por) && f.vence <= ate) ev.push({ data: dentro(f.vence), vence: f.vence, conta_id: f.cartao.paga_por, valor: f.valor, nome: `Fatura ${f.cartao.nome}`, tipo: 'fatura', cartao: f.cartao.id, atrasado: f.vence < hoje, partes: f.partes, detalhe: f.fechada ? 'Fechada' : 'Previsão, ainda não fechou' }) })
  for (const p of ativos) {
    if (!ids.has(p.conta_id) && !(p.para_conta_id && ids.has(p.para_conta_id))) continue
    const base = pos.get(p.conta_id)?.base_data ?? hoje
    if (p.tipo === 'estimativa') { // sem data certa: o que falta gastar no mês, dividido em quatro datas
      for (let m = hoje.slice(0, 8) + '01'; m <= ate; m = maisMeses(m, 1)) {
        if (!datas(p, m, maisDias(maisMeses(m, 1), -1)).length) continue
        const jaFoi = ls.filter(l => l.conta_id === p.conta_id && l.natureza === 'gasto' && l.data.slice(0, 7) === m.slice(0, 7) && !ENCARGO.test(l.descricao) && !ativos.some(q => q.tipo === 'fixo' && q.padrao && miolo(l.descricao).startsWith(miolo(q.padrao))))
        const falta = Math.min(0, soma([p.valor, -soma(jaFoi.map(l => l.valor))])), ds = [7, 14, 21, 28].map(d => maisMeses(m, 0, d)).filter(d => d >= hoje)
        if (falta && !ds.length) ds.push(hoje)
        const parte = Math.trunc(cent(falta) / Math.max(1, ds.length)) / 100
        ds.forEach((d, i) => { if (falta && d <= ate) ev.push({ data: d, conta_id: p.conta_id, valor: i ? parte : soma([falta, -parte * (ds.length - 1)]), nome: p.descricao, detalhe: 'Estimativa', tipo: 'estimativa', previsto: p }) })
      }
      continue
    }
    for (const d of datas(p, maisDias(base, 1), ate)) {
      if (d <= maisDias(hoje, 7) && apareceu(p, d, ls)) continue
      const e = { data: dentro(d), vence: d, nome: p.descricao, tipo: 'previsto' as const, previsto: p, atrasado: d < hoje }
      if (ids.has(p.conta_id)) ev.push({ ...e, conta_id: p.conta_id, valor: p.valor })
      if (p.para_conta_id && ids.has(p.para_conta_id)) ev.push({ ...e, conta_id: p.para_conta_id, valor: -p.valor })
    }
  }
  bancos.forEach(c => { const j = jurosPorVir(c, pos.get(c.id), ls, hoje); if (j && j.data <= ate) ev.push(j) })
  ev.sort((a, b) => a.data < b.data ? -1 : a.data > b.data ? 1 : b.valor - a.valor)
  const saldo = new Map(bancos.map(c => [c.id, cent(pos.get(c.id)!.saldo!)])), rel = new Map(bancos.map(c => { const s = saldo.get(c.id)!; return [c.id, { menor: s, quando: hoje, primeiro: s < 0 ? hoje as string | null : null }] }))
  const inicio = [...saldo.values()].reduce((a, b) => a + b, 0), dias: Previa['dias'] = []
  for (let d = hoje, i = 0; d <= ate; d = maisDias(d, 1)) {
    for (; i < ev.length && ev[i].data === d; i++) saldo.set(ev[i].conta_id, saldo.get(ev[i].conta_id)! + cent(ev[i].valor))
    saldo.forEach((s, id) => { const r = rel.get(id)!; if (s < r.menor) { r.menor = s; r.quando = d } if (s < 0 && !r.primeiro) r.primeiro = d })
    dias.push({ data: d, total: [...saldo.values()].reduce((a, b) => a + b, 0) / 100 })
  }
  return { eventos: ev, dias, faturas: fats, hoje: inicio / 100, semSaldo: contas.filter(c => c.tipo === 'conta' && !ids.has(c.id)),
    contas: bancos.map(c => { const r = rel.get(c.id)!; return { conta: c, hoje: pos.get(c.id)!.saldo!, menor: r.menor / 100, quando: r.quando, primeiro: r.primeiro, fim: saldo.get(c.id)! / 100 } }) }
}

export interface Sugestao { chave: string; conta_id: string; descricao: string; valor: number; tipo: 'fixo' | 'estimativa'; inicio: string; padrao: string | null; porque: string }
/** O que se repetiu em pelo menos três dos últimos quatro meses, com valor parecido, e quanto costuma sair além disso. */
export function sugerir(ls: Lancamento[], contas: Conta[], importacoes: Importacao[], previstos: Previsto[], hoje: string): Sugestao[] {
  const reais = new Map(contas.filter(c => c.moeda === 'BRL' && c.tipo !== 'dinheiro').map(c => [c.id, c])), r: Sugestao[] = [], de = maisMeses(hoje.slice(0, 8) + '01', -4)
  const vale = ls.filter(l => reais.has(l.conta_id) && l.data >= de && l.data <= hoje && !PARCELA.test(l.descricao) && !ENCARGO.test(l.descricao) && !CHEQUE.test(l.descricao))
  const grupos = new Map<string, Lancamento[]>()
  vale.filter(l => l.natureza === 'gasto' || l.natureza === 'receita').forEach(l => { const m = miolo(l.descricao); if (m.length < 4) return; const k = `${reais.get(l.conta_id)!.titular}|${l.natureza}|${m}`; grupos.set(k, [...grupos.get(k) ?? [], l]) })
  const ehPrevisto = (l: Lancamento) => previstos.some(p => p.padrao && miolo(l.descricao).startsWith(miolo(p.padrao))), fixas = new Set<string>()
  grupos.forEach((g, k) => {
    const meses = new Map<string, Lancamento[]>(); g.forEach(l => meses.set(l.data.slice(0, 7), [...meses.get(l.data.slice(0, 7)) ?? [], l]))
    const totais = [...meses.values()].map(m => soma(m.map(l => l.valor))), med = mediana(totais), ult = [...g].sort((a, b) => a.data < b.data ? 1 : -1)[0]
    if (meses.size < 3 || [...meses.values()].some(m => m.length > 2) || t(hoje) - t(ult.data) > 62 * DIA) return
    if (totais.filter(v => Math.abs(v - med) <= Math.abs(med) * .15).length < 3) return
    fixas.add(k)
    if (ehPrevisto(ult)) return
    const primeiros = [...meses.values()].map(m => +m.map(l => l.data).sort()[0].slice(8)), dia = Math.round(mediana(primeiros))
    let inicio = maisMeses(ult.data, 0, dia); while (inicio <= ult.data || t(inicio) - t(ult.data) < 15 * DIA) inicio = maisMeses(inicio, 1, dia)
    const dois = [...meses.values()].filter(m => m.length > 1).length * 2 > meses.size
    r.push({ chave: k, conta_id: ult.conta_id, descricao: ult.descricao.replace(/^(boleto|pix para|pix de) /i, ''), valor: dois ? med : ult.valor, tipo: 'fixo', inicio, padrao: ult.descricao.toLowerCase().slice(0, 120), porque: `Apareceu em ${meses.size} meses` })
  })
  // o resto, sem data certa: mediana por fatura ou por mês inteiro
  reais.forEach(c => {
    if (previstos.some(p => p.tipo === 'estimativa' && p.conta_id === c.id)) return
    const solto = ls.filter(l => l.conta_id === c.id && l.natureza === 'gasto' && !ENCARGO.test(l.descricao) && !CHEQUE.test(l.descricao) && +(PARCELA.exec(l.descricao)?.[1] ?? 1) === 1 && !fixas.has(`${c.titular}|gasto|${miolo(l.descricao)}`) && !ehPrevisto(l))
    const periodos = c.tipo === 'cartao' ? importacoes.filter(i => i.conta_id === c.id && /^fatura:/.test(i.referencia)).sort((a, b) => a.fim < b.fim ? 1 : -1).slice(0, 3).map(i => solto.filter(l => l.importacao_id ? l.importacao_id === i.id : l.data > maisMeses(i.fim, -1) && l.data <= i.fim))
      : [1, 2, 3].map(n => maisMeses(hoje.slice(0, 8) + '01', -n)).filter(m => importacoes.some(i => i.conta_id === c.id && i.inicio <= maisDias(maisMeses(m, 1), -1) && i.fim >= m)).map(m => solto.filter(l => l.data.slice(0, 7) === m.slice(0, 7)))
    const med = Math.round(mediana(periodos.map(p => soma(p.map(l => l.valor)))))
    if (periodos.length < 3 || med > -100) return
    r.push({ chave: `estimativa|${c.id}`, conta_id: c.id, descricao: c.tipo === 'cartao' ? `Outras compras no ${c.nome}` : `Outros gastos pela conta ${c.nome}`, valor: med, tipo: 'estimativa', inicio: hoje.slice(0, 8) + '01', padrao: null, porque: `O normal ${c.tipo === 'cartao' ? 'das 3 últimas faturas' : 'dos 3 últimos meses'}` })
  })
  return r.sort((a, b) => a.tipo === b.tipo ? Math.abs(b.valor) - Math.abs(a.valor) : a.tipo === 'estimativa' ? -1 : 1)
}

export interface Cheque { conta: Conta; dias: number; menor: number; quando: string; juros: number; porMes: number[]; agora: number; ultimo: string }
/** Quanto uma conta ficou no negativo no ano, até onde há extrato, e quanto isso custou. */
export function cheque(ls: Lancamento[], conta: Conta, inicio: number, ano: number, ate: string): Cheque | null {
  const meus = ls.filter(l => l.conta_id === conta.id && l.data >= `${ano}-01-01` && l.data <= ate), d = diario(meus, soma([inicio, ...meus.map(l => l.valor)]), `${ano}-01-01`, ate), neg = d.filter(x => x.saldo < 0)
  const cobr = meus.filter(l => l.natureza === 'gasto' && CHEQUE.test(l.descricao)), porMes = Array.from({ length: 12 }, (_, m) => -soma(cobr.filter(l => +l.data.slice(5, 7) === m + 1).map(l => l.valor)) || 0)
  if (!neg.length && !cobr.length) return null
  const pior = neg.reduce((a, b) => b.saldo < a.saldo ? b : a, neg[0] ?? { data: ate, saldo: 0 })
  return { conta, dias: neg.length, menor: pior.saldo, quando: pior.data, juros: soma(porMes), porMes, agora: d[d.length - 1]?.saldo ?? inicio, ultimo: neg[neg.length - 1]?.data ?? '' }
}
