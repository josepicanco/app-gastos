import { createClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'
import { comEspera, traduzir } from '../src/lib/rede'

const futuro = () => new Response(JSON.stringify({ code: 'PGRST303', message: 'JWT issued at future' }), { status: 401, headers: { 'content-type': 'application/json' } })
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } })
function servidor(respostas: (() => Response)[]) {
  const pedidos: { metodo?: string; corpo: unknown }[] = [], esperas: number[] = []
  const buscar = comEspera(async (_, o) => { pedidos.push({ metodo: o?.method, corpo: o?.body }); return respostas[Math.min(pedidos.length, respostas.length) - 1]() }, async ms => { esperas.push(ms) })
  return { pedidos, esperas, supa: createClient('https://exemplo.test', 'chave', { global: { fetch: buscar }, auth: { persistSession: false } }) }
}
it('leitura recusada logo após o login é repetida e chega', async () => {
  const s = servidor([futuro, futuro, () => json([{ id: 1 }])])
  const { data, error } = await s.supa.from('x').select('id')
  expect([data, error, s.pedidos.length, s.esperas]).toEqual([[{ id: 1 }], null, 3, [1000, 2000]])
})
it('gravação recusada é repetida com o mesmo conteúdo', async () => {
  const s = servidor([futuro, () => new Response(null, { status: 201 })])
  const { error } = await s.supa.from('x').insert({ valor: 5 })
  expect(error).toBe(null)
  expect(s.pedidos).toEqual([{ metodo: 'POST', corpo: '{"valor":5}' }, { metodo: 'POST', corpo: '{"valor":5}' }])
})
it('desiste depois de três repetições e mostra o aviso em português', async () => {
  const s = servidor([futuro])
  const { error } = await s.supa.from('x').select('id')
  expect([s.pedidos.length, s.esperas]).toEqual([4, [1000, 2000, 3000]])
  expect(traduzir(error!)).toMatch(/^O servidor ainda não reconheceu/)
})
it('outro erro não é repetido', async () => {
  for (const r of [() => json({ code: 'PGRST303', message: 'JWT expired' }, 401), () => json({ code: 'P0001', message: 'Conta não encontrada.' }, 400), () => json({ message: 'x' }, 500)]) {
    const s = servidor([r]); await s.supa.from('x').insert({ a: 1 }); expect(s.pedidos.length).toBe(1)
  }
})
it('avisos em português', () => {
  expect(traduzir({ message: 'TypeError: Load failed', code: '' })).toBe('Sem conexão. Tente de novo.')
  expect(traduzir({ message: 'JWT expired', code: 'PGRST303' })).toBe('Sua entrada expirou. Saia e entre de novo.')
  expect(traduzir({ message: 'Conta não encontrada.', code: 'P0001' })).toBe('Conta não encontrada.')
  expect(traduzir({ message: 'duplicate key value', code: '23505' })).toBe('Já existe com esse nome.')
  expect(traduzir({ message: 'new row violates check constraint', code: '23514' })).toBe('Algo deu errado. Tente de novo. (código 23514)')
})
