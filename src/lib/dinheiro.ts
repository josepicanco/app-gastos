import type { Moeda } from './tipos'
const local: Record<Moeda, string> = { BRL: 'pt-BR', ARS: 'es-AR', USD: 'en-US', UYU: 'es-UY' }
export const SIMBOLO: Record<Moeda, string> = { BRL: 'R$', ARS: 'AR$', USD: 'US$', UYU: 'UY$' }
export const NOME_MOEDA: Record<Moeda, string> = { BRL: 'Real', ARS: 'Peso', USD: 'Dólar', UYU: 'Peso uruguaio' }
export function dinheiro(v: number, m: Moeda, curto = false) {
  const casas = curto && Math.abs(v) >= 100 ? 0 : 2
  return `${v < 0 ? '−' : ''}${SIMBOLO[m]} ${Math.abs(v).toLocaleString(local[m] === 'en-US' ? 'pt-BR' : local[m], { minimumFractionDigits: casas, maximumFractionDigits: casas })}`
}
/** Aceita 1500 · 12,5 · 1.234,56 · 12.50 */
export function lerValor(t: string): number | null {
  let s = t.replace(/[^\d.,]/g, '')
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(s)) return null
  const n = Number(s)
  return n > 0 && n < 1e10 ? Math.round(n * 100) / 100 : null
}
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const p2 = (n: number) => String(n).padStart(2, '0')
export const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` }
export const diaBR = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
