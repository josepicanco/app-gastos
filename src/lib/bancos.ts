import type { Classificada } from './classificar'
import type { Linha, Moeda } from './tipos'

/** O que a função do servidor devolve de cada lançamento do Pluggy. */
export interface DoBanco {
  id: string; data: string; texto: string; valor: number; valorNaConta: number | null; moeda: string | null; sentido: 'DEBIT' | 'CREDIT'; pendente: boolean; operacao: string | null
  quem: string | null; loja: string | null; parcela: number | null; parcelas: number | null; compra: string | null; faturada: boolean
}
export interface LinhaBanco extends Linha { pendente: boolean; aberta: boolean }

const soma = (d: string, dias: number) => new Date(Date.parse(d + 'T00:00:00Z') + dias * 86400000).toISOString().slice(0, 10)
/** O Pluggy manda a hora em UTC. Meia-noite exata é só o dia, sem hora. */
export const diaDoBanco = (t: string) => /T00:00:00(\.0+)?Z$/.test(t) || t.length === 10 ? t.slice(0, 10) : new Date(Date.parse(t) - 3 * 3600000).toISOString().slice(0, 10)
const maisMeses = (d: string, n: number) => {
  const [a, m, dia] = d.split('-').map(Number), ultimo = new Date(Date.UTC(a, m + n, 0)).getUTCDate()
  return new Date(Date.UTC(a, m - 1 + n, Math.min(dia, ultimo))).toISOString().slice(0, 10)
}
const titulo = (s: string) => s.toLowerCase().replace(/(^|[\s.*/-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
// alguns bancos põem CPF, CNPJ ou o número da conta no meio do texto
const semNumeros = (s: string) => s.replace(/\d{2,3}\.\d{3}\.\d{3}([-/]\d+(-\d+)?)?|\b\d{6,}(-\d+)?\b|[•*]{2,}[\d.*•-]*/g, ' ').replace(/\s+/g, ' ').replace(/^[\s|:-]+|[\s|:-]+$/g, '')

/** De onde ler: uma folga antes do corte, para reconhecer o que o extrato já trouxe, e no máximo 90 dias. */
export const lerDesde = (corte: string, hoje: string, cartao: boolean) => { const a = soma(corte, cartao ? -10 : -7), b = soma(hoje, -90); return a > b ? a : b }
/** Alguns bancos datam toda parcela com o dia da compra, então no cartão é preciso olhar mais para trás. */
export const buscarDesde = (desde: string, cartao: boolean) => cartao ? soma(desde, -400) : desde

export function descricaoDoBanco(t: DoBanco, cartao: boolean): string {
  const bruta = semNumeros(t.texto), op = (t.operacao ?? '').toUpperCase(), pix = /pix/i.test(op + ' ' + bruta)
  if (cartao) {
    const base = titulo((bruta || t.loja || 'Compra').replace(/\s*[-(]?\s*(parc(ela)?\.?\s*)?\d{1,2}\s*(\/|de)\s*\d{1,2}\)?\s*$/i, '')) || 'Compra'
    return t.parcela && t.parcelas && t.parcelas > 1 ? `${base} - Parcela ${t.parcela}/${t.parcelas}` : base
  }
  if (/pagamento.*(fatura|cart[aã]o de cr[eé]dito)|^fatura/i.test(bruta) || op === 'PAGAMENTO_FATURA') return 'Pagamento de fatura'
  const nome = t.quem ? titulo(semNumeros(t.quem)) : (bruta.match(/^(?:pix|ted|doc|transfer[êe]ncia)[^|:]*[|:]\s*(.+)$/i)?.[1] ?? '') // Nubank: "Transferência enviada|Fulano"
  if (nome && (pix || /TED|DOC|TRANSFERENCIA/.test(op) || /transfer[êe]ncia/i.test(bruta))) return `${pix ? 'Pix' : 'Transferência'} ${t.sentido === 'DEBIT' ? 'para' : 'de'} ${titulo(nome)}`
  if (/boleto/i.test(op + ' ' + bruta) && nome) return `Boleto ${titulo(nome)}`
  return bruta.replace(/\s*\|\s*/g, ' ') || t.loja || 'Movimentação'
}

/** Converte para as linhas do app: negativo sai, positivo entra. Fica de fora o que é futuro ou de antes da folga. */
export function linhasDoBanco(itens: DoBanco[], conta: { tipo: string; moeda: Moeda }, desde: string, hoje: string): LinhaBanco[] {
  const cartao = conta.tipo === 'cartao'
  return itens.flatMap(t => {
    if (!cartao && t.pendente) return [] // agendado ou bloqueado: ainda não saiu do saldo
    const v = Math.round((t.moeda && t.moeda !== conta.moeda && t.valorNaConta !== null ? t.valorNaConta : t.valor) * 100)
    const centavos = cartao ? -v : t.sentido === 'DEBIT' ? -Math.abs(v) : Math.abs(v)
    if (!centavos) return []
    let data = diaDoBanco(t.data)
    const compra = t.compra ? diaDoBanco(t.compra) : data
    if (cartao && t.parcela && t.parcela > 1 && data <= compra) data = maisMeses(compra, t.parcela - 1) // a parcela conta no mês dela
    if (data > hoje || data < desde) return []
    const descricao = descricaoDoBanco(t, cartao).slice(0, 300)
    const quita = cartao && centavos > 0 && ((t.operacao ?? '').toUpperCase() === 'PAGAMENTO_FATURA' || /^pagamento|^pgto/i.test(descricao))
    return [{ data, descricao, centavos, chave: t.id, pendente: t.pendente, aberta: cartao && !t.faturada,
      ...(quita ? { natureza: 'transferencia' as const } : cartao ? { natureza: 'gasto' as const } : /^saque/i.test(descricao) && centavos < 0 ? { saque: true } : {}) }]
  })
}
export const paraGravar = (ls: (Classificada & LinhaBanco)[]) => ls.map(l => ({ externo: l.chave, data: l.data, descricao: l.descricao, valor: (l.centavos / 100).toFixed(2), natureza: l.natureza, categoria_id: l.categoria_id, nota: l.nota ?? null, saque: !!l.saque, pendente: l.pendente, aberta: l.aberta }))
