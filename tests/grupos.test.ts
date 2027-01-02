import { expect, it } from 'vitest'
import { comparar, porMes } from '../src/lib/analise'
import { assuntos, juntar, SEM } from '../src/lib/assuntos'
import { blocos, escolha, grupoDe, grupos, temSubs } from '../src/lib/grupos'
import { exemplo } from './exemplo'

const { ls, base } = exemplo(2026, '2026-12-28'), gastos = ls.filter(l => l.natureza === 'gasto'), cats = base.categorias, cent = (v: number) => Math.round(v * 100)

it('cada subcategoria fica em um grupo só, e quem não tem grupo fica sozinha', () => {
  const g = grupos(cats), ids = g.flatMap(x => x.subs.map(s => s.id))
  expect(ids.length).toBe(cats.length); expect(new Set(ids).size).toBe(cats.length)
  expect(g.find(x => x.nome === 'Alimentação')!.subs.map(s => s.nome)).toEqual(['Mercado', 'Restaurante e lanche'])
  expect(temSubs(g.find(x => x.nome === 'Transporte')!)).toBe(false); expect(temSubs(g.find(x => x.nome === 'Impostos')!)).toBe(false)
})
it('os blocos somam o mesmo que a lista, com a viagem dentro do grupo de Viagem', () => {
  const v = assuntos([...gastos, { ...gastos[0], id: 'x', conta_id: 'ba', valor: -7, categoria_id: null, viagem_id: null }], base), b = blocos(v, cats, juntar)
  expect(b.reduce((s, x) => s + cent(x.reais), 0)).toBe(cent(juntar(v).reais)); expect(b.flatMap(x => x.itens).length).toBe(v.length)
  expect(b.find(x => x.nome === 'Viagens e festas')!.itens.map(i => i.nome).sort()).toEqual(['Lazer', 'Viagem', 'Viagem Cidade Exemplo'])
  expect(b.find(x => x.id === SEM)!.reais).toBe(7)
})
it('um id abre a categoria inteira ou uma subcategoria', () => {
  expect([...escolha('g:Alimentação', cats)!.ids]).toEqual(['me', 're']); expect([...escolha('me', cats)!.ids]).toEqual(['me']); expect(escolha(SEM, cats)).toBeNull()
})
it('comparar por grupo explica a mesma diferença', () => {
  const g = gastos.filter(l => l.data >= '2026-01-01' && l.conta_id !== 'ps'), m = porMes(g)
  expect(comparar(g, 5, 6, grupoDe(cats)).reduce((s, x) => s + cent(x.dif), 0)).toBe(cent(m[5] - m[6]))
})
