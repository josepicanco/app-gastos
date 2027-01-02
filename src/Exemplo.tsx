import { Dentro } from './App'
import { exemplo } from '../tests/exemplo'
import type { Plano } from './lib/tipos'

// Tudo inventado, só para ver a tela.
const e = exemplo(2026, '2026-12-28')
const pl = (id: string, categoria_id: string | null, descricao: string, valor: number, inicio: string, meses: number, tipo: Plano['tipo'], mais: Partial<Plano> = {}): Plano => ({ id, categoria_id, descricao, valor, inicio, meses, tipo, troca_media: false, padrao: null, direto: false, na_meta: false, nota: null, ...mais })
const planos = [
  pl('a', 'fi', 'Escola Exemplo', 900, '2027-01-01', 12, 'suposicao', { nota: 'Ainda não foi escolhida.' }), pl('b', 'sa', 'Plano de saúde Exemplo', 420, '2027-02-01', 11, 'certo', { direto: true }),
  pl('c', null, 'Cliente Exemplo, fixo', 7000, '2027-02-01', 11, 'certo', { padrao: 'cliente exemplo', nota: 'O primeiro é em fevereiro.' }), pl('d', null, 'Cliente B Exemplo', 4000, '2027-01-01', 12, 'suposicao', { padrao: 'outro cliente' }), pl('e', null, 'Extras do cliente', 2500, '2027-01-01', 12, 'fora'),
  pl('f', 'im', 'Parcelamento Exemplo', 300, '2027-01-01', 6, 'certo', { troca_media: true }), pl('g', 'vi', 'Serra Exemplo, passagens', 800, '2027-04-01', 3, 'suposicao'), pl('h', 'co', 'Celular Exemplo, em 10 vezes', 410, '2027-02-01', 10, 'fora', { na_meta: true }), pl('i', 'vi', 'Praia Exemplo', 2600, '2027-10-01', 1, 'fora'),
]
const limites = [['me', 1800], ['re', 500], ['co', 600], ['tr', 600], ['fi', 1200], ['as', 200], ['sa', 800]].map(([categoria_id, valor]) => ({ categoria_id: String(categoria_id), moeda: 'BRL' as const, valor: Number(valor) }))
export const Exemplo = () => <Dentro fonte={{ ...e.fonte, base: async () => ({ ...e.base, planos, limites, pontuais: [{ categoria_id: 'vi', lancamento_id: null, motivo: 'x' }], previstos: e.base.previstos.map(p => p.id === 'p1' ? { ...p, categoria_id: 'ca1' } : p) }) }} />
