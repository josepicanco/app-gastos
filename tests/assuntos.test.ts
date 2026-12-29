import { expect, it } from 'vitest'
import { assuntos, emReais, juntar, periodo, porMesAno, SEM } from '../src/lib/assuntos'
import type { Lancamento } from '../src/lib/tipos'
import { contas, exemplo } from './exemplo'

const { ls, base } = exemplo(2026, '2026-12-28'), gastos = ls.filter(l => l.natureza === 'gasto'), v = assuntos(gastos, base)
const moeda = (l: Lancamento) => contas.find(c => c.id === l.conta_id)!.moeda, cent = (x: number) => Math.round(x * 100)

it('cada gasto aparece uma vez só, na viagem ou na categoria', () => {
  const ids = v.flatMap(a => a.ls.map(l => l.id))
  expect(ids.length).toBe(gastos.length); expect(new Set(ids).size).toBe(gastos.length)
  expect(v[0].nome).toBe('Viagem Cidade Exemplo'); expect(v.slice(1).every(a => a.ls.every(l => !l.viagem_id))).toBe(true)
})
it('a soma da lista é a soma dos gastos, com o que a viagem converteu', () => {
  const reais = gastos.filter(l => moeda(l) === 'BRL').reduce((s, l) => s - cent(l.valor), 0), pesos = gastos.filter(l => moeda(l) === 'ARS').reduce((s, l) => s - l.valor, 0)
  expect(pesos).toBeGreaterThan(0); expect(cent(juntar(v).reais)).toBe(reais + cent(pesos * .0035)); expect(juntar(v).fora).toEqual([])
})
it('pega todos os meses, e os meses somam o total', () => {
  const a = v.find(x => x.id === 'me')!, m = porMesAno(a.ls)
  expect(m.length).toBe(13); expect(m[0].mes).toBe('2026-12'); expect(m[12].mes).toBe('2025-12')
  expect(m.reduce((s, x) => s + cent(emReais(x.ls, contas).reais), 0)).toBe(cent(a.reais))
  expect(periodo(a.ls)).toEqual([a.ls[a.ls.length - 1].data, a.ls[0].data])
})
it('moeda sem cotação fica à parte, estorno diminui e gasto sem categoria também abre', () => {
  const l = (conta_id: string, valor: number, categoria_id: string | null, viagem_id: string | null = null) => ({ id: `${conta_id}${valor}`, conta_id, valor, categoria_id, viagem_id, data: '2026-03-02' }) as Lancamento
  const x = assuntos([l('ba', -50, 'me'), l('ba', 20.5, 'me'), l('ps', -1000, 'me'), l('ba', -7, null), l('ba', -3, 'me', 'apagada')], base)
  expect(x.map(a => [a.id, a.reais, a.fora])).toEqual([['me', 32.5, [{ moeda: 'ARS', valor: 1000 }]], [SEM, 7, []]])
})
