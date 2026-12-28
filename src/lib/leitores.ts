import { hoje } from './dinheiro'
import { ErroApp } from './rede'
import type { Arquivo, Linha, Moeda } from './tipos'

export class ErroLeitura extends ErroApp {}

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']
const p2 = (n: number | string) => String(n).padStart(2, '0')
const iso = (a: number | string, m: number | string, d: number | string) => `${a}-${p2(m)}-${p2(d)}`
const vespera = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
const somar = (ls: Linha[]) => ls.reduce((s, l) => s + l.centavos, 0)
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate()

/** "1.234,56" ou "−R$ 10,00" em centavos, sem passar por ponto flutuante */
export function centavosBR(t: string): number {
  const neg = /[-−–]/.test(t)
  const m = t.replace(/[^\d,]/g, '').match(/^(\d+),(\d{2})$/)
  if (!m) throw new ErroLeitura(`Valor não reconhecido: ${t}`)
  const c = Number(m[1]) * 100 + Number(m[2])
  return neg ? -c : c
}
export function centavosPonto(t: string): number {
  if (t.includes(',')) return centavosBR(t) // Caixa e outros usam vírgula
  const m = t.trim().match(/^([+-]?)(\d+)(?:\.(\d{1,2})\d*)?$/)
  if (!m) throw new ErroLeitura(`Valor não reconhecido: ${t}`)
  const c = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'))
  return m[1] === '-' ? -c : c
}

const titulo = (s: string) => s.toLowerCase().replace(/(^|[\s.*/-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())

/** O Mercado Pago põe tipo e nome juntos, sem separador. Aqui ficam iguais aos dos outros bancos. */
const TIPOS_MP: [RegExp, string][] = [
  [/^(?:transferência pix enviada|pix enviado|pagamento com (?:qr )?pix) (?=\S)/i, 'Pix para '],
  [/^(?:transferência pix recebida|pix recebido) (?=\S)/i, 'Pix de '],
  [/^pagamento de conta (?=\S)/i, 'Boleto '], [/^pagamento em loja física (?=\S)/i, ''],
]
function descricaoMP(d: string): string {
  const achado = TIPOS_MP.find(([re]) => re.test(d))
  return achado ? achado[1] + titulo(d.replace(achado[0], '').replace(/^\d{2}\.\d{3}\.\d{3} |\s\d{11}$/g, '').trim()) : d
}
/** Descrição curta e sem CPF, banco, agência ou conta de ninguém. */
export function limparDescricao(d: string): string {
  const [tipo, ...resto] = d.replace(/\s+/g, ' ').trim().split(' - ')
  // MEIs aparecem com o CNPJ antes do nome ou o CPF depois
  const nome = titulo((resto[0] ?? '').replace(/^\d{2}\.\d{3}\.\d{3}\s+|\s+\d{11}$/g, '').trim())
  if (!nome) return tipo.trim()
  const t = tipo.toLowerCase()
  if (t.startsWith('transferência enviada')) return `${t.includes('pix') ? 'Pix' : 'Transferência'} para ${nome}`
  if (t.startsWith('transferência recebida')) return `${t.includes('pix') ? 'Pix' : 'Transferência'} de ${nome}`
  if (t.startsWith('pagamento de boleto')) return `Boleto ${nome}`
  if (t.startsWith('compra no débito')) return nome
  if (t.startsWith('valor adicionado')) return tipo.trim()
  return `${tipo.trim()}: ${nome}`
}

/** Pix no crédito: o valor entra na conta e sai no mesmo dia, e a compra já está na fatura. Marca o par como transferência. */
function marcarPixNoCredito(brutas: string[], linhas: Linha[]) {
  linhas.forEach((l, i) => {
    if (!/^valor adicionado na conta por cartão/i.test(brutas[i])) return
    l.natureza = 'transferencia'
    const par = linhas.find((x, j) => !x.natureza && x.data === l.data && x.centavos === -l.centavos && /^(transferência enviada|pagamento)/i.test(brutas[j]))
    if (par) { par.natureza = 'transferencia'; par.nota = 'Pix no crédito: conta como gasto na fatura do cartão.' }
  })
}

/** Alguns bancos repetem ou não mandam o identificador. */
function separarIguais(linhas: Linha[]) {
  const vezes = new Map<string, number>()
  linhas.forEach(l => { const n = (vezes.get(l.chave) ?? 0) + 1; vezes.set(l.chave, n); if (n > 1) l.chave += `#${n}` })
}

function montarConta(formato: 'ofx' | 'csv', moeda: Moeda, itens: { data: string; bruta: string; centavos: number; id: string }[], marcas: string[], inicio?: string, fim?: string): Arquivo {
  if (!itens.length && !inicio) throw new ErroLeitura('O arquivo não tem nenhuma movimentação.')
  // o OFX acrescenta ":reversal" ao identificador do CSV; aqui os dois formatos ficam com a mesma chave
  const puro = (id: string) => id.replace(/:.*$/, '')
  const contagem = new Map<string, number>()
  itens.forEach(i => contagem.set(puro(i.id), (contagem.get(puro(i.id)) ?? 0) + 1))
  const linhas: Linha[] = itens.filter(i => i.centavos !== 0).map(i => ({
    data: i.data, descricao: limparDescricao(i.bruta), centavos: i.centavos,
    chave: puro(i.id) + (contagem.get(puro(i.id))! > 1 ? (i.centavos < 0 ? ':saida' : ':entrada') : ''),
    ...(/\bsaque\b/i.test(i.bruta) && i.centavos < 0 ? { saque: true } : {}),
  }))
  separarIguais(linhas)
  marcarPixNoCredito(itens.filter(i => i.centavos !== 0).map(i => i.bruta), linhas)
  const datas = itens.map(i => i.data).sort()
  let ini = inicio ?? datas[0], f = fim ?? datas[datas.length - 1]
  if (!inicio) { // o CSV do Nubank é sempre de meses fechados
    ini = ini.slice(0, 8) + '01'
    f = f.slice(0, 8) + p2(ultimoDia(+f.slice(0, 4), +f.slice(5, 7)))
  }
  return { formato, tipoConta: 'conta', moeda, referencia: `extrato:${ini}:${f}`, inicio: ini, fim: f, linhas, marcas }
}

const digitos = (s: string) => s.replace(/\D/g, '').replace(/^0+/, '')
const marcaBanco = (banco: string, conta: string) => digitos(conta) ? [`banco:${digitos(banco) || banco.toLowerCase()}:${digitos(conta)}`] : []
/** O Nubank põe no nome do arquivo o número da conta (pessoal) ou um código fixo dela (empresa). */
function marcaNome(nome: string): string[] {
  const n = nome.match(/^NU_(\d+)_/), u = nome.match(/^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})-\d{4}/i)
  return n ? marcaBanco('260', n[1]) : u ? [`arquivo:${u[1].toLowerCase()}`] : []
}

/** Cartão em OFX ou CSV: compra é o sinal que mais aparece, porque cada banco usa um. */
function montarCartao(formato: 'ofx' | 'csv', moeda: Moeda, itens: { data: string; bruta: string; centavos: number; id: string }[], marcas: string[], inicio?: string, fim?: string): Arquivo {
  if (!itens.length) throw new ErroLeitura('O arquivo não tem nenhuma movimentação.')
  const compra = itens.filter(i => i.centavos < 0).length >= itens.length / 2 ? 1 : -1
  const linhas: Linha[] = itens.filter(i => i.centavos).map(i => ({
    data: i.data, descricao: i.bruta, centavos: i.centavos * compra, chave: i.id,
    natureza: i.centavos * compra > 0 && RE_PAGO.test(i.bruta) ? 'transferencia' : 'gasto',
  }))
  separarIguais(linhas)
  const datas = itens.map(i => i.data).sort(), ini = inicio ?? datas[0], f = fim ?? datas[datas.length - 1]
  return { formato, tipoConta: 'cartao', moeda, referencia: `cartao:${ini}:${f}`, inicio: ini, fim: f, linhas, marcas }
}
const RE_PAGO = /pagamento|pagto|\bpgto|para pagar sua fatura/i

export function lerOFX(texto: string, nome = ''): Arquivo {
  if (!/<OFX>/i.test(texto)) throw new ErroLeitura('Este arquivo não é um OFX válido.')
  const campo = (b: string, n: string) => b.match(new RegExp(`<${n}>([^<\\r\\n]*)`, 'i'))?.[1].trim() ?? ''
  const data = (t: string) => iso(t.slice(0, 4), t.slice(4, 6), t.slice(6, 8))
  const desfaz = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  const moeda = campo(texto, 'CURDEF') || 'BRL'
  if (!['BRL', 'ARS', 'USD', 'UYU'].includes(moeda)) throw new ErroLeitura(`Moeda ${moeda} ainda não é aceita.`)
  const itens = [...texto.matchAll(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi)].map(([, b]) => {
    const d = data(campo(b, 'DTPOSTED')), v = campo(b, 'TRNAMT'), m = desfaz(campo(b, 'MEMO') || campo(b, 'NAME') || 'Movimentação')
    return { data: d, bruta: m, centavos: centavosPonto(v), id: campo(b, 'FITID') || `${d}|${v}|${m}` }
  })
  const i = campo(texto, 'DTSTART'), f = campo(texto, 'DTEND'), banco = campo(texto, 'BANKID') || campo(texto, 'FID') || campo(texto, 'ORG')
  const marcas = [...marcaBanco(banco, campo(texto, 'ACCTID')), ...marcaNome(nome)]
  if (/<CREDITCARDMSGSRSV1>/i.test(texto)) {
    if (/nu pagamentos/i.test(texto)) throw new ErroLeitura('Para a fatura do Nubank, use o PDF.')
    return montarCartao('ofx', moeda as Moeda, itens.map(x => ({ ...x, bruta: x.bruta.trim() })), marcas, i ? data(i) : undefined, f ? data(f) : undefined)
  }
  const a = montarConta('ofx', moeda as Moeda, itens, marcas, i ? data(i) : undefined, f ? data(f) : undefined)
  const bal = texto.match(/<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>)/i)?.[1]
  if (bal && campo(bal, 'BALAMT')) {
    const em = campo(bal, 'DTASOF') ? data(campo(bal, 'DTASOF')) : a.fim, c = centavosPonto(campo(bal, 'BALAMT'))
    a.saldos = [...(em === a.fim ? [{ data: vespera(a.inicio), centavos: c - somar(a.linhas), inicial: true }] : []), { data: em, centavos: c }]
  }
  return a
}

function lerLinhas(texto: string, sep = ','): string[][] {
  const linhas: string[][] = [[]]
  let campo = '', aspas = false
  const t = texto.replace(/^\uFEFF/, '')
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (aspas) { if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++ } else aspas = false } else campo += c }
    else if (c === '"') aspas = true
    else if (c === sep) { linhas[linhas.length - 1].push(campo); campo = '' }
    else if (c === '\n') { linhas[linhas.length - 1].push(campo); campo = ''; linhas.push([]) }
    else if (c !== '\r') campo += c
  }
  linhas[linhas.length - 1].push(campo)
  return linhas.filter(l => l.some(c => c.trim()))
}
export function lerTabela(texto: string): Record<string, string>[] {
  const [cab, ...corpo] = lerLinhas(texto)
  return (corpo ?? []).map(l => Object.fromEntries(cab.map((n, i) => [n.trim(), l[i] ?? ''])))
}

const DATA = /^(?:(\d{2})[/.-](\d{2})[/.-](\d{4}|\d{2})|(\d{4})-(\d{2})-(\d{2}))\b/
function dataLivre(t: string): string | null {
  const m = t.trim().match(DATA)
  return !m ? null : m[4] ? iso(m[4], m[5], m[6]) : iso(m[3].length === 2 ? '20' + m[3] : m[3], m[2], m[1])
}
const valorLivre = (t: string) => {
  const s = t.replace(/R\$|\s/g, '')
  if (!/\d/.test(s)) return 0
  if (/,\d{1,2}$/.test(s)) return centavosBR(/,\d$/.test(s) ? s + '0' : s)
  return /^[-+]?[\d.]+$/.test(s) ? centavosPonto(/\.\d{3}$/.test(s) ? s.replace(/\./g, '') : s) : NaN
}

/** CSV de qualquer banco: procura as colunas de data, descrição e valor. Devolve null se não achar. */
function lerCSVLivre(texto: string, nome: string): Arquivo | null {
  const amostra = texto.slice(0, 3000), sep = (amostra.match(/;/g)?.length ?? 0) > (amostra.match(/,/g)?.length ?? 0) ? ';' : amostra.includes('\t') ? '\t' : ','
  const ls = lerLinhas(texto, sep), limpo = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
  const acha = (cab: string[], re: RegExp) => cab.findIndex(c => re.test(c))
  for (let n = 0; n < Math.min(20, ls.length); n++) {
    const cab = ls[n].map(limpo)
    const cd = acha(cab, /^(data|date|release_date|dt)/), cv = acha(cab, /^(valor|value|amount|transaction_net_amount|montante)/), ct = acha(cab, /^(desc|hist|lancamento|titulo|title|estabelecimento|transaction_type|detalhe|movimenta)/)
    const ce = acha(cab, /^(credito|entrada)/), cs = acha(cab, /^(debito|saida)/), ci = acha(cab, /^(reference_id|id$|identificador|documento|nr\.? ?doc)/)
    if (cd < 0 || ct < 0 || (cv < 0 && (ce < 0 || cs < 0))) continue
    const mp = cab.includes('transaction_net_amount')
    const itens = ls.slice(n + 1).flatMap(l => {
      const data = dataLivre(l[cd] ?? ''); if (!data) return []
      const centavos = cv >= 0 ? valorLivre(l[cv] ?? '') : Math.abs(valorLivre(l[ce] ?? '')) - Math.abs(valorLivre(l[cs] ?? ''))
      const bruta = (l[ct] ?? '').replace(/\s+/g, ' ').trim() || 'Movimentação'
      if (Number.isNaN(centavos)) throw new ErroLeitura(`Valor não reconhecido: ${l[cv]}`)
      if (!centavos || /^saldo\b/i.test(bruta)) return []
      return [{ data, bruta, centavos, id: mp && l[ci] ? `${l[ci]}|${centavos}` : `${data}|${centavos}|${bruta.toLowerCase()}|${ci >= 0 ? l[ci] : ''}` }]
    })
    if (!itens.length) return null
    const marcas = mp ? ['mercadopago:conta'] : marcaNome(nome)
    if (/cart[aã]o|fatura/i.test(nome) || /parcela/i.test(cab.join())) return montarCartao('csv', 'BRL', itens, marcas)
    const datas = itens.map(i => i.data).sort()
    const a = montarConta('csv', 'BRL', itens, marcas, datas[0], datas[datas.length - 1])
    if (mp) ajustarMP(a.linhas)
    return a
  }
  return null
}

export function lerCSV(texto: string, nome: string): Arquivo {
  const t = lerTabela(texto)
  if (!t.length) throw new ErroLeitura('O arquivo está vazio.')
  const cab = Object.keys(t[0])
  if (cab.includes('TransferWise ID')) { // Conta Global
    const moedas = new Set(t.map(l => l.Currency))
    if (moedas.size !== 1) throw new ErroLeitura('O arquivo mistura moedas. Baixe um extrato por moeda.')
    const moeda = [...moedas][0]
    if (!['BRL', 'ARS', 'USD', 'UYU'].includes(moeda)) throw new ErroLeitura(`Moeda ${moeda} ainda não é aceita.`)
    const linhas: Linha[] = t.map(l => {
      const [d, m, a] = l.Date.split('-'), det = l['Transaction Details Type']
      const c = centavosPonto(l.Amount), transf = c > 0 && /MONEY_ADDED|CONVERSION|DEPOSIT/.test(det)
      return {
        data: iso(a, m, d), centavos: c, chave: l['TransferWise ID'],
        descricao: det === 'CARD' && l.Merchant ? titulo(l.Merchant.replace(/\s+/g, ' ').trim()) : l.Description.replace(/\s+/g, ' ').trim(),
        ...(transf || (c < 0 && det === 'CONVERSION') ? { natureza: 'transferencia' as const } : {}),
        ...(/ATM|CASH/.test(det) && c < 0 ? { saque: true } : {}),
      }
    }).filter(l => l.centavos !== 0)
    const datas = linhas.map(l => l.data).sort()
    const p = nome.match(/(\d{2})-(\d{2})-(\d{4})_(\d{2})-(\d{2})-(\d{4})/)
    const ini = p ? iso(p[3], p[2], p[1]) : datas[0], fim = p ? iso(p[6], p[5], p[4]) : datas[datas.length - 1]
    const ordem = t.map((l, i) => ({ l, k: l['Date Time']?.replace(/^(\d+)-(\d+)-(\d+)/, '$3-$2-$1') || iso(...(l.Date.split('-').reverse() as [string, string, string])), i })).sort((a, b) => a.k < b.k ? -1 : a.k > b.k ? 1 : b.i - a.i)
    const correr = (l: Record<string, string>) => l['Running Balance'] ? centavosPonto(l['Running Balance']) : null
    const [prim, ult] = [ordem[0].l, ordem[ordem.length - 1].l], s0 = correr(prim), s1 = correr(ult)
    const saldos = s0 !== null && s1 !== null ? [{ data: vespera(ini), centavos: s0 - centavosPonto(prim.Amount), inicial: true }, { data: fim, centavos: s1 }] : undefined
    return { saldos, formato: 'csv', tipoConta: 'conta', moeda: moeda as Moeda, referencia: `global:${ini}:${fim}`, inicio: ini, fim, linhas, marcas: [`global:${moeda}`] }
  }
  if (cab.includes('Identificador') && cab.includes('Valor')) {
    return montarConta('csv', 'BRL', t.map(l => {
      const [d, m, a] = l.Data.split('/')
      return { data: iso(a, m, d), bruta: l['Descrição'], centavos: centavosPonto(l.Valor), id: l.Identificador }
    }), marcaNome(nome))
  }
  if (cab.includes('date') && cab.includes('title') && cab.includes('amount')) throw new ErroLeitura('Para a fatura do Nubank, use o PDF.')
  const livre = lerCSVLivre(texto, nome)
  if (livre) return livre
  throw new ErroLeitura('Não reconheci este CSV. Ele precisa ter as colunas de data, descrição e valor.')
}

const RE_LANC = new RegExp(`^(\\d{2}) (${MESES.join('|')}) (?:[•·.*]{4} ?\\d{4} )?(.+?) ([-−–]?) ?R\\$ ?([\\d.]+,\\d{2})$`)

/** Na conta Mercado Pago, não é gasto nem entrada: dinheiro guardado em reserva, empréstimo que cai na conta e pagamento devolvido. */
function ajustarMP(linhas: Linha[]) {
  const id = (l: Linha) => l.chave.split('|')[0]
  linhas.forEach(l => {
    l.descricao = descricaoMP(l.descricao)
    if (/^(dinheiro (reservado|retirado)|reserva\b|depósito do empréstimo)/i.test(l.descricao)) l.natureza = 'transferencia'
    if (linhas.some(x => x !== l && id(x) === id(l) && x.centavos === -l.centavos)) { l.natureza = 'transferencia'; l.nota = 'Pagamento devolvido no mesmo extrato.' }
  })
}

/** Extrato da conta Mercado Pago em PDF. A descrição ocupa várias linhas, metade acima e metade abaixo da linha com data e valor. */
function lerExtratoMP(ls: string[], tudo: string): Arquivo {
  const per = tudo.match(/Per[ií]odo: De (\d{2})-(\d{2})-(\d{4}) al? (\d{2})-(\d{2})-(\d{4})/i)
  const ini = tudo.match(/Saldo inicial: R\$ ?(-?[\d.]+,\d{2})/i), fim = tudo.match(/Saldo final: R\$ ?(-?[\d.]+,\d{2})/i)
  if (!per || !ini || !fim) throw new ErroLeitura('Reconheci o Mercado Pago, mas não achei período e saldos neste extrato.')
  const corpo = ls.slice(ls.findIndex(l => /^DETALHE DOS MOVIMENTOS/i.test(l)) + 1).filter(l => !/^(Data)+ (Descrição)+|^\d+\/\d+$/.test(l))
  const linhas: Linha[] = []
  let soltas: string[] = [], saldo = centavosBR(ini[1]), acima = 0, erro = 0
  const fechar = (sobra: string[]) => { // devolve o que já é da próxima
    const l = linhas[linhas.length - 1]
    if (l) l.descricao = [l.descricao, ...sobra.slice(0, acima)].join(' ').trim()
    return sobra.slice(l ? acima : 0)
  }
  for (const l of corpo) {
    if (/^Data de geração/i.test(l)) break
    const m = l.match(/^(\d{2})-(\d{2})-(\d{4}) (.*?) ?(\d{6,}) R\$ ?(-?[\d.]+,\d{2}) R\$ ?(-?[\d.]+,\d{2})$/)
    if (!m) { soltas.push(l); continue }
    soltas = fechar(soltas)
    const c = centavosBR(m[6])
    saldo += c
    if (saldo !== centavosBR(m[7])) { erro += Math.abs(centavosBR(m[7]) - saldo); saldo = centavosBR(m[7]) }
    linhas.push({ data: iso(m[3], m[2], m[1]), centavos: c, chave: `${m[5]}|${c}`, descricao: [...soltas, m[4]].join(' ').trim() })
    acima = soltas.length; soltas = []
  }
  if (fechar(soltas).length) erro += 1e6 // descrição que não encaixou em nenhuma linha
  ajustarMP(linhas); separarIguais(linhas)
  const inicio = iso(per[3], per[2], per[1]), ate = iso(per[6], per[5], per[4])
  return { formato: 'pdf', tipoConta: 'conta', moeda: 'BRL', referencia: `extrato:${inicio}:${ate}`, inicio, fim: ate, linhas, saldos: [{ data: vespera(inicio), centavos: centavosBR(ini[1]), inicial: true }, { data: ate, centavos: centavosBR(fim[1]) }], marcas: ['mercadopago:conta'], diferenca: erro + Math.abs(centavosBR(fim[1]) - saldo) }
}

/** Fatura do cartão Mercado Pago (Mercado Livre). */
function lerFaturaMP(ls: string[], tudo: string): Arquivo {
  const data = (re: RegExp) => { const m = tudo.match(re); return m ? iso(m[3], m[2], m[1]) : null }
  const venc = data(/(?:Vencimento:?|Vence em)[^\d]{0,60}(\d{2})\/(\d{2})\/(\d{4})/i)
  const fecha = data(/Fechamento da fatura:?\s*(\d{2})\/(\d{2})\/(\d{4})/i) ?? data(/Emitid[ao] em:?\s*(\d{2})\/(\d{2})\/(\d{4})/i)
  const tot = tudo.match(/Total da fatura de[^\n]*\nTotal R\$ ?([\d.]+,\d{2})/i) ?? tudo.match(/Total a pagar[^\d]{0,60}([\d.]+,\d{2})/i), de = tudo.match(/Consumos de (\d{2})\/(\d{2}) a \d{2}\/\d{2}/i)
  if (!venc || !fecha || !tot) throw new ErroLeitura('Reconheci o Mercado Pago, mas não achei vencimento, fechamento ou total nesta fatura.')
  const [aF, mF] = [+fecha.slice(0, 4), +fecha.slice(5, 7)], total = centavosBR(tot[1])
  const comAno = (d: string, m: string) => iso(+m > mF ? aF - 1 : aF, m, d)
  const nome = (s: string) => /[a-z]/.test(s) ? s : titulo(s)
  const linhas: Linha[] = [], vezes = new Map<string, number>()
  let parte: 'mov' | 'compras' | null = null, soma = 0, pago = 0
  for (const l of ls) {
    if (/^Movimentações na fatura/i.test(l)) { parte = 'mov'; continue }
    if (/^Cartão .*\[?[*•\s]+\d{4}\]?/i.test(l)) { parte = 'compras'; continue }
    const m = parte && l.match(/^(\d{2})\/(\d{2}) (.+?) ([-−–]?) ?R\$ ?([-−–]?)\s?([\d.]+,\d{2})$/)
    if (!m) continue
    const desc = m[3].trim(), v = centavosBR(m[6]), quita = RE_PAGO.test(desc)
    const volta = quita || !!m[4] || !!m[5] || /estorno|reembolso|devolu|cr[ée]dito/i.test(desc)
    const p = desc.match(/^(.*?) Parcela (\d+) de (\d+)$/i), dia = comAno(m[1], m[2])
    if (quita) pago += v; else soma += volta ? -v : v
    const base = `mp:${venc}|${dia}|${volta ? -v : v}|${p ? p[2] + '/' + p[3] : ''}`, n = (vezes.get(base) ?? 0) + 1
    vezes.set(base, n)
    linhas.push({
      data: p && +p[2] > 1 ? fecha : dia, centavos: volta ? v : -v, chave: `${base}|${n}`,
      descricao: p ? `${nome(p[1])} - Parcela ${p[2]}/${p[3]}` : nome(desc), natureza: quita ? 'transferencia' : 'gasto',
    })
  }
  if (!linhas.length) throw new ErroLeitura('Não encontrei lançamentos nesta fatura.')
  const ant = tudo.match(/(?:Total da fatura de|Fatura anterior|Saldo anterior)[^\n]*?([\d.]+,\d{2})/i)
  const dif = [soma - total, ...(ant ? [centavosBR(ant[1]) + soma - pago - total] : [])].sort((a, b) => Math.abs(a) - Math.abs(b))[0]
  const mesAntes = new Date(Date.UTC(aF, mF - 2, +fecha.slice(8) + 1)).toISOString().slice(0, 10)
  const inicio = de ? comAno(de[1], de[2]) : mesAntes
  const saldos = [...(ant ? [{ data: vespera(inicio), centavos: -centavosBR(ant[1]), inicial: true }] : []), { data: fecha, centavos: -total }]
  return { formato: 'pdf', tipoConta: 'cartao', moeda: 'BRL', referencia: `fatura:${venc}`, inicio, fim: fecha, linhas, saldos, diferenca: dif, marcas: ['mercadopago:cartao'] }
}

/** Extrato do RedotPay em PDF. Compra no cartão sai na moeda da loja; recarga e retirada, em dólar digital, são só transferência. */
function lerRedotPay(ls: string[], tudo: string): Arquivo {
  const per = tudo.match(/Statement Period: (\d{4}-\d{2}-\d{2}) - (\d{4}-\d{2}-\d{2})/), emitido = tudo.match(/Date Issued: (\d{4}-\d{2}-\d{2})/)
  if (!per) throw new ErroLeitura('Reconheci o RedotPay, mas não achei o período neste extrato.')
  const inicio = per[1], fim = emitido && emitido[1] < per[2] ? emitido[1] : per[2]
  const partes = new Map<string, Arquivo>(), vezes = new Map<string, number>()
  let soltas: string[] = [], ultima: Linha | null = null, acima = 0
  const fechar = () => { // o nome da loja ocupa o mesmo tanto de linhas acima e abaixo da linha com data e valor
    if (ultima && acima) ultima.descricao = titulo([ultima.descricao, ...soltas.slice(0, acima)].join(' ').trim())
    soltas = soltas.slice(ultima ? acima : 0)
  }
  for (const l of ls.slice(ls.findIndex(l => /^Date Description Merchant/.test(l)) + 1)) {
    if (/^(Date Description Merchant|Red Dot Technology|Room \d|https?:)/.test(l)) continue
    const m = l.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (Card \S+|\S+) ?(.*?) ?([-+−]?) ?([\d,]+\.\d+) ([A-Z]{3,5})$/)
    if (!m) { soltas.push(l); continue }
    fechar()
    const cartao = /^card/i.test(m[3]), loja = m[4] === '-' ? '' : m[4], moeda = /^USD[TC]$/.test(m[7]) ? 'USD' : m[7]
    const centavos = centavosPonto(m[6].replace(/,/g, '')) * (/[-−]/.test(m[5]) ? -1 : 1)
    acima = m[4] === '-' ? 0 : soltas.length
    const nome = [...soltas, loja].join(' ').trim()
    soltas = []; ultima = null
    if (!centavos) { acima = 0; continue }
    if (!['BRL', 'ARS', 'USD', 'UYU'].includes(moeda)) throw new ErroLeitura(`Moeda ${moeda} ainda não é aceita.`)
    const base = `redotpay:${m[1]}T${m[2]}|${centavos}`, n = (vezes.get(base) ?? 0) + 1
    vezes.set(base, n)
    // o extrato vem no horário de Greenwich
    const data = new Date(Date.parse(`${m[1]}T${m[2]}Z`) - 3 * 3600000).toISOString().slice(0, 10)
    const linha: Linha = { data, centavos, chave: `${base}|${n}`, ...(cartao ? { descricao: titulo(nome || m[3]), natureza: 'gasto' } : { descricao: { Deposit: 'Recarga', Withdrawal: 'Retirada' }[m[3]] ?? m[3], natureza: 'transferencia' }) }
    if (cartao) ultima = linha
    const tipoConta = cartao ? 'cartao' : 'conta', qual = `${tipoConta}:${moeda}`
    if (!partes.has(qual)) partes.set(qual, { formato: 'pdf', tipoConta, moeda: moeda as Moeda, referencia: `redotpay:${inicio}:${per[2]}`, inicio, fim, linhas: [], marcas: [`redotpay:${qual}`] })
    partes.get(qual)!.linhas.push(linha)
  }
  fechar()
  const quadro = tudo.match(/Available Balance\n([\s\S]*?)\nAs of/)?.[1], dolar = partes.get('conta:USD')
  if (quadro && dolar) { // o que não é dólar digital fica de fora
    const v = [...quadro.matchAll(/^USD[TC]?\n([\d,]+(?:\.\d+)?)$/gm)].map(m => centavosPonto(m[1].replace(/,/g, '')))
    if (v.length) dolar.saldos = [{ data: fim, centavos: v.reduce((a, b) => a + b, 0) }]
  }
  const [um, ...mais] = [...partes.values()].sort((a, b) => a.tipoConta.localeCompare(b.tipoConta))
  if (!um) throw new ErroLeitura('Não encontrei lançamentos neste extrato.')
  return mais.length ? { ...um, mais } : um
}

/** Fatura do Nubank ou do Mercado Pago, ou extrato da conta Mercado Pago, em PDF, já em linhas de texto. */
const MES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const TIPOS_CAIXA: [RegExp, string][] = [
  [/^(pix enviado|deb pix chave|deb pix qr cod (din|est)|pagamento pix) /i, 'Pix para '], [/^(pix recebido|cred pix chave|cred pix) (dados conta )?/i, 'Pix de '],
  [/^(pagamento de boleto|pag boleto ibc) /i, 'Boleto '], [/^(pagamento orgao governo|pag orgaos gov ibc) /i, ''], [/^pag prefeitura ibc /i, 'Prefeitura, '],
  [/^cobranca de juros$/i, 'Juros do cheque especial'], [/^deb juros de mora$/i, 'Juros de mora do cheque especial'], [/^debito de iof$/i, 'IOF do cheque especial'], [/^mensalidade cesta servico$/i, 'Cesta de serviços'],
]
export function descricaoCaixa(d: string): string {
  const t = d.replace(/\s+\d{11}\b/, '').replace(/\s+/g, ' ').trim(), a = TIPOS_CAIXA.find(([re]) => re.test(t))
  return a ? (a[1] + t.replace(a[0], '')).trim() : t
}
/** "Extrato por Período" salvo do app da Caixa no celular. Não traz a conta nem o período: vale o mês do lançamento mais antigo. */
function lerCaixa(ls: string[]): Arquivo {
  const linhas: Linha[] = [], saldoDo = new Map<string, number>()
  let dia = '', anterior: number | null = null, aberta: Linha | null = null, solta = ''
  for (const l of ls) {
    const d = l.match(/^(\d{2}) de (\p{L}+) de (\d{4}),/u), so = l.match(/^[-−]?R\$ ?[\d.]+,\d{2}$/), v = so ? [l, solta, l] : l.match(/^(.+?) ([-−]?R\$ ?[\d.]+,\d{2})$/)
    if (so && aberta && solta) aberta.descricao = aberta.descricao.slice(0, -solta.length - 1) // o valor veio em linha própria: o texto de cima já era deste lançamento
    if (d) { dia = iso(d[3], MES_LONGO.indexOf(d[2].toLowerCase()) + 1, d[1]); aberta = null }
    else if (v && /^saldo anterior$/i.test(v[1])) { anterior = centavosBR(v[2]); aberta = null }
    else if (v && /^saldo do dia$/i.test(v[1])) { saldoDo.set(dia, centavosBR(v[2])); aberta = null }
    else if (v?.[1] && dia) { aberta = { data: dia, descricao: v[1], centavos: centavosBR(v[2]), chave: '' }; linhas.push(aberta) }
    else if (aberta && !/^(compartilhar|voltar)$/i.test(l)) { // o nome quebra em várias linhas, com a data curta no meio dele
      const t = l.replace(/ ?\b\d{2}[A-Z]{3}$/, ''); if (t) aberta.descricao += ' ' + t
      solta = t; continue
    } else { solta = l; continue }
    solta = ''
  }
  if (anterior === null || !linhas.length) throw new ErroLeitura('Reconheci o extrato da Caixa, mas não achei o saldo anterior e os lançamentos.')
  const vezes = new Map<string, number>()
  linhas.forEach(l => { l.descricao = descricaoCaixa(l.descricao); const k = `caixa|${l.data}|${l.centavos}|${l.descricao}`, n = (vezes.get(k) ?? 0) + 1; vezes.set(k, n); l.chave = `${k}|${n}` })
  const datas = [...linhas.map(l => l.data), ...saldoDo.keys()].sort(), inicio = datas[0].slice(0, 8) + '01', ultimo = datas[datas.length - 1]
  const fimDoMes = datas[0].slice(0, 8) + p2(ultimoDia(+datas[0].slice(0, 4), +datas[0].slice(5, 7))), ontem = vespera(hoje())
  const fim = [ultimo, fimDoMes < ontem ? fimDoMes : ontem].sort()[1], final = saldoDo.get(ultimo) ?? anterior + somar(linhas)
  return { formato: 'pdf', tipoConta: 'conta', moeda: 'BRL', referencia: `extrato:${inicio}:${fim}`, inicio, fim, linhas, marcas: ['caixa:app'], diferenca: anterior + somar(linhas) - final,
    saldos: [{ data: vespera(inicio), centavos: anterior, inicial: true }, { data: fim, centavos: final }] }
}

export function lerFatura(textos: string[]): Arquivo {
  const ls = textos.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const tudo = ls.join('\n')
  if (/^Extrato por Per[ií]odo$/im.test(tudo) && /^Saldo do dia /m.test(tudo)) return lerCaixa(ls)
  if (/redotpay\.com/i.test(tudo) && /^Date Description Merchant/m.test(tudo)) return lerRedotPay(ls, tudo)
  if (/mercado ?pago/i.test(tudo) && /^EXTRATO DE CONTA/im.test(tudo)) return lerExtratoMP(ls, tudo)
  if (/mercado ?pago/i.test(tudo) && /Movimentações|Detalhes de consumo/i.test(tudo) && /Vencimento|Vence em/i.test(tudo) && !/EMISSÃO E ENVIO/.test(tudo)) return lerFaturaMP(ls, tudo)
  const dataLonga = (re: RegExp) => { const m = tudo.match(re); return m && MESES.includes(m[2]) ? iso(m[3], MESES.indexOf(m[2]) + 1, m[1]) : null }
  const venc = dataLonga(/Data de vencimento: (\d{2}) ([A-Z]{3}) (\d{4})/)
  const fecha = dataLonga(/EMISSÃO E ENVIO (\d{2}) ([A-Z]{3}) (\d{4})/)
  const per = tudo.match(/Período vigente: (\d{2}) ([A-Z]{3}) a (\d{2}) ([A-Z]{3})/)
  if (!venc || !fecha || !per) throw new ErroLeitura('Não reconheci este PDF. Aceito as faturas do Nubank e do Mercado Pago e os extratos da conta Mercado Pago, da Caixa (salvo pelo celular) e do RedotPay; para outra conta, use o OFX ou o CSV.')
  const [aF, mF] = [+fecha.slice(0, 4), +fecha.slice(5, 7)]
  const comAno = (d: string, mes: string) => { const m = MESES.indexOf(mes) + 1; return iso(m > mF ? aF - 1 : aF, m, d) }
  const quadro = tudo.slice(tudo.indexOf('RESUMO DA FATURA ATUAL'))
  const resumo = (r: RegExp) => { const m = quadro.match(r); return m ? centavosBR(m[1]) : null }
  const anterior = resumo(/Fatura anterior ([-−]?R\$ ?[\d.]+,\d{2})/), total = resumo(/\nTotal a pagar ([-−]?R\$ ?[\d.]+,\d{2})/)

  const linhas: Linha[] = [], vezes = new Map<string, number>()
  let soma = 0, dentro = false
  ls.forEach((l, i) => {
    if (/^TRANSAÇÕES/.test(l)) dentro = true
    const m = dentro && l.match(RE_LANC)
    if (!m) return
    const [, dia, mes, desc0, sinal, v] = m
    const c = centavosBR(v) * (sinal ? -1 : 1) // na fatura, positivo é gasto
    soma += c
    if (!c) return
    const desc = desc0.trim(), parcela = desc.match(/ - Parcela (\d+)\/(\d+)$/)
    const dataLinha = comAno(dia, mes)
    // da 2ª parcela em diante, o gasto é da fatura que a cobra
    const data = parcela && +parcela[1] > 1 ? fecha : dataLinha
    const base = `fat:${venc}|${dataLinha}|${c}|${parcela ? parcela[1] + '/' + parcela[2] : ''}`
    const n = (vezes.get(base) ?? 0) + 1
    vezes.set(base, n)
    const pix = ls[i + 1]?.match(/^Total a pagar: R\$ ?[\d.,]+ \(valor da transação de R\$ ?([\d.]+,\d{2})/)
    linhas.push({
      data, centavos: -c, chave: `${base}|${n}`, descricao: pix ? `Pix no crédito para ${titulo(desc)}` : desc,
      ...(/^(Pagamento em \d|Saldo restante da fatura|(Saldo em|Crédito de) (atraso|rotativo)$)/.test(desc) ? { natureza: 'transferencia' as const } : { natureza: 'gasto' as const }),
      ...(pix ? { nota: `R$ ${pix[1]} do Pix mais IOF e juros do cartão.` } : {}),
    })
  })
  if (!linhas.length) throw new ErroLeitura('Não encontrei lançamentos nesta fatura.')
  return {
    formato: 'pdf', tipoConta: 'cartao', moeda: 'BRL', referencia: `fatura:${venc}`,
    inicio: comAno(per[1], per[2]), fim: fecha, linhas,
    marcas: [...new Set(ls.flatMap(l => l.match(/^\d{2} [A-Z]{3} [•·.*]{4} ?(\d{4}) /)?.[1] ?? []))].map(n => `nubank:final:${n}`),
    // o período começa no dia em que a fatura anterior fechou
    ...(anterior !== null && total !== null ? { diferenca: anterior + soma - total, saldos: [{ data: comAno(per[1], per[2]), centavos: -anterior, inicial: true }, { data: fecha, centavos: -total }] } : {}),
  }
}
