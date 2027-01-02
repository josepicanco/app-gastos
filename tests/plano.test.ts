import { expect, it } from 'vitest'
import { falta, planoDoAno, somar, total } from '../src/lib/plano'
import type { Lancamento, Plano } from '../src/lib/tipos'
import { exemplo } from './exemplo'

// Tudo inventado.
const { base } = exemplo(2026, '2026-12-28')
let n = 0
const g = (data: string, valor: number, categoria_id: string | null, descricao = 'Compra', mais: Partial<Lancamento> = {}): Lancamento => ({ id: `t${++n}`, conta_id: 'ca', data, descricao, valor: -valor, natureza: 'gasto', categoria_id, chave: null, par_id: null, nota: null, viagem_id: null, aguarda: null, ...mais })
const plano = (p: Partial<Plano>): Plano => ({ id: `p${++n}`, categoria_id: null, descricao: 'Item', valor: 100, inicio: '2027-01-01', meses: 12, tipo: 'certo', troca_media: false, padrao: null, direto: false, na_meta: false, nota: null, ...p })
const limpa = { ...base, previstos: [], limites: [{ categoria_id: 'me', moeda: 'BRL' as const, valor: 90 }] }
const acha = (p: ReturnType<typeof planoDoAno>, id: string) => p.linhas.find(l => l.id === id)!

it('a média deixa de fora viagem, categoria pontual e lançamento pontual', () => {
  const ls = [g('2026-03-10', 1200, 'me'), g('2026-04-10', 600, 'me'), g('2026-05-10', 500, 'me', 'Viagem', { viagem_id: 'v1' }), g('2026-06-10', 700, 'la')]
  const p = planoDoAno({ ...limpa, pontuais: [{ categoria_id: null, lancamento_id: ls[1].id, motivo: 'x' }, { categoria_id: 'la', lancamento_id: null, motivo: 'x' }] }, ls, [], 2027, '2027-01-02')
  const me = acha(p, 'me')
  expect(me.antes[2]).toBe(1200); expect(me.pontual[3]).toBe(600); expect(me.previsto).toEqual(Array(12).fill(100)); expect(me.meta[0]).toBe(90)
  expect(acha(p, 'la').previsto.every(v => v === 0)).toBe(true); expect(acha(p, 'vi').antes[4]).toBe(500); expect(acha(p, 'vi').aparte).toBe(true)
})
it('item que combina com o extrato sai da média, e o que troca a média vale sozinho', () => {
  const ls = [g('2026-01-10', 1200, 'tr', 'Boleto Consorcio X'), g('2026-01-11', 2400, 'tr', 'Posto'), g('2026-02-01', 1200, 'im')]
  const p = planoDoAno({ ...limpa, planos: [plano({ categoria_id: 'tr', valor: 120, padrao: 'consorcio|outro' }), plano({ categoria_id: 'im', valor: 40, meses: 2, troca_media: true })] }, ls, [], 2027, '2027-01-02')
  expect(acha(p, 'tr').certo[5]).toBe(120); expect(acha(p, 'tr').media[5]).toBe(200); expect(acha(p, 'tr').previsto[5]).toBe(320)
  expect(acha(p, 'im').previsto.slice(0, 3)).toEqual([40, 40, 0]); expect(acha(p, 'im').meta).toEqual(acha(p, 'im').previsto)
})
it('parcelas futuras: seguem a última vista, não somam à média e seguram a meta', () => {
  const ls = [g('2026-11-20', 150, 'me', 'Loja - Parcela 1/4'), g('2026-12-18', 150.01, 'me', 'Loja - Parcela 2/4'), g('2026-12-20', 30, 'me', 'Tarde - Parcela 1/2'), g('2026-05-10', 9, 'me', 'Antiga - Parcela 1/12')]
  const p = planoDoAno(limpa, ls, [], 2027, '2027-01-02'), me = acha(p, 'me')
  expect(me.certo.slice(0, 3)).toEqual([150.01, 180.01, 0]) // a comprada depois do fechamento (dia 18) cai um mês mais tarde
  expect(me.previsto[0]).toBe(150.01); expect(me.meta[0]).toBe(150.01); expect(me.meta[2]).toBe(28.25) // média de 2026, abaixo da meta de 90
})
it('a previsão de um mês não muda quando a parcela dele aparece', () => {
  const ls = [g('2026-12-18', 50, 'me', 'Loja - Parcela 1/3')], antes = acha(planoDoAno(limpa, ls, [], 2027, '2027-01-02'), 'me')
  const depois = acha(planoDoAno(limpa, [...ls, g('2027-01-18', 50, 'me', 'Loja - Parcela 2/3')], [], 2027, '2027-01-20'), 'me')
  expect(depois.certo).toEqual(antes.certo); expect(depois.real[0]).toBe(50)
})
it('previsto com categoria entra como certo e para quando é encerrado', () => {
  const pr = { ...base.previstos[0], categoria_id: 'im', vezes: 8 }
  expect(acha(planoDoAno({ ...limpa, previstos: [pr] }, [], [], 2027, '2027-01-02'), 'im').previsto.filter(v => v === 900).length).toBe(8)
  expect(somar(acha(planoDoAno({ ...limpa, previstos: [{ ...pr, fim: '2027-02-20' }] }, [], [], 2027, '2027-01-02'), 'im').previsto)).toBe(1800)
})
it('quanto ganhar por fora: gastos da meta mais o que foi marcado, menos as entradas', () => {
  const planos = [plano({ categoria_id: 'im', valor: 1000, troca_media: true }), plano({ valor: 500, padrao: 'cliente a', tipo: 'suposicao' }), plano({ valor: 200, tipo: 'fora' }), plano({ categoria_id: 'vi', valor: 1200, meses: 1, tipo: 'fora', na_meta: true }), plano({ categoria_id: 'vi', valor: 9999, meses: 1, tipo: 'fora' })]
  const r = (data: string, valor: number, descricao: string): Lancamento => ({ ...g(data, 0, null, descricao), valor, natureza: 'receita' })
  const emprestimo = r('2026-02-02', 5000, 'Empréstimo')
  const p = planoDoAno({ ...limpa, limites: [], planos, pontuais: [{ categoria_id: null, lancamento_id: emprestimo.id, motivo: 'x' }] }, [], [emprestimo, r('2026-02-01', 1200, 'Pix de Outro'), r('2026-02-01', 700, 'Pix de Cliente A'), r('2027-01-01', 300, 'Pix de Outro')], 2027, '2027-01-02'), f = falta(p)
  expect(f.sem).toBe(600); expect(f.com).toBe(400); expect(f.sobra[0]).toBe(-1700); expect(f.sobra[1]).toBe(-500)
  expect(somar(p.outrasAntes)).toBe(1200); expect(p.outras[0]).toBe(300)
})
it('o que é descontado direto conta como gasto do mês que já começou', () => {
  const p = planoDoAno({ ...limpa, planos: [plano({ categoria_id: 'sa', valor: 80, direto: true })] }, [], [], 2027, '2027-02-02')
  expect(acha(p, 'sa').real.slice(0, 3)).toEqual([80, 80, 0])
  const q = planoDoAno({ ...limpa, planos: [plano({ categoria_id: 'sa', valor: 80, direto: true, padrao: 'plano x' })] }, [g('2027-01-05', 82, 'sa', 'Plano X')], [], 2027, '2027-02-02')
  expect(acha(q, 'sa').real.slice(0, 3)).toEqual([82, 80, 0]) // se alguém lançou, não conta de novo
})
it('a soma das linhas é o total, e a previsão é certo mais média mais suposição', () => {
  const { ls } = exemplo(2026, '2026-12-28'), p = planoDoAno(base, ls.filter(l => l.natureza === 'gasto'), [], 2027, '2027-01-02'), t = total(p.linhas)
  t.previsto.forEach((v, m) => expect(v).toBeCloseTo(t.certo[m] + t.media[m] + t.suposto[m], 2))
  expect(somar(t.antes) + somar(t.pontual)).toBeCloseTo(ls.filter(l => l.natureza === 'gasto' && l.data >= '2026-01-01').reduce((s, l) => s - l.valor * (l.conta_id === 'ps' ? .0035 : 1), 0), 1)
})
