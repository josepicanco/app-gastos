import { describe, expect, it } from 'vitest'
import { buscarDesde, descricaoDoBanco, diaDoBanco, lerDesde, linhasDoBanco, type DoBanco } from '../src/lib/bancos'
import { tratar } from '../supabase/functions/gastos-bancos/tratar'

// Tudo inventado.
const t = (x: Partial<DoBanco>): DoBanco => ({ id: 'a', data: '2026-12-27T15:00:00.000Z', texto: 'Loja', valor: 10, valorNaConta: null, moeda: 'BRL', sentido: 'DEBIT', pendente: false, operacao: null, quem: null, loja: null, parcela: null, parcelas: null, compra: null, faturada: false, ...x })
const ler = (x: Partial<DoBanco>, tipo = 'conta') => linhasDoBanco([t(x)], { tipo, moeda: 'BRL' }, '2026-12-01', '2026-12-28')[0]
describe('linhas que vêm do banco', () => {
  it('dia certo no Brasil e de onde começar a ler', () => {
    expect([diaDoBanco('2026-12-28T01:30:00.000Z'), diaDoBanco('2026-12-28T00:00:00.000Z')]).toEqual(['2026-12-27', '2026-12-28'])
    expect([lerDesde('2026-12-26', '2026-12-28', false), lerDesde('2026-12-18', '2026-12-28', true), lerDesde('2026-01-01', '2026-12-28', false)]).toEqual(['2026-12-19', '2026-12-08', '2026-09-29'])
    expect([buscarDesde('2026-12-19', false), buscarDesde('2026-12-19', true)]).toEqual(['2026-12-19', '2025-11-14'])
  })
  it('na conta, o sentido decide o sinal; no cartão, positivo é compra', () => {
    expect([ler({}).centavos, ler({ sentido: 'CREDIT' }).centavos, ler({ valor: -10 }).centavos]).toEqual([-1000, 1000, -1000])
    expect([ler({}, 'cartao').centavos, ler({ valor: -10, sentido: 'CREDIT', texto: 'Pagamento recebido' }, 'cartao')]).toMatchObject([-1000, { centavos: 1000, natureza: 'transferencia' }])
    expect(ler({ moeda: 'USD', valor: 5, valorNaConta: 27.5 }, 'cartao').centavos).toBe(-2750)
  })
  it('nomes iguais aos dos extratos, sem CPF nem número de conta', () => {
    expect(descricaoDoBanco(t({ texto: 'Transferência enviada|FULANO DE TAL 123.456.789-00', operacao: 'PIX' }), false)).toBe('Pix para Fulano De Tal')
    expect(descricaoDoBanco(t({ texto: 'Pagamento de fatura' }), false)).toBe('Pagamento de fatura')
    expect(descricaoDoBanco(t({ texto: 'LOJA EXEMPLO 2/10', parcela: 2, parcelas: 10 }), true)).toBe('Loja Exemplo - Parcela 2/10')
  })
  it('parcela com a data da compra vai para o mês dela; futuro, agendado e antigo ficam fora', () => {
    expect(ler({ data: '2026-11-10', compra: '2026-11-10', parcela: 2, parcelas: 3 }, 'cartao').data).toBe('2026-12-10')
    expect([ler({ data: '2026-11-10', compra: '2026-11-10', parcela: 3, parcelas: 3 }, 'cartao'), ler({ pendente: true }), ler({ data: '2026-11-01' })]).toEqual([undefined, undefined, undefined])
  })
})

describe('função do servidor', () => {
  const amb = { id: 'chave-id', segredo: 'chave-secreta', supabase: 'https://x.exemplo' }, item = '11111111-1111-4111-8111-111111111111', externa = '22222222-2222-4222-8222-222222222222'
  const falso = (rotas: Record<string, [number, unknown]>, vistos: string[] = []) => (async (u: string) => { vistos.push(String(u)); const k = Object.keys(rotas).find(r => String(u).includes(r)); return new Response(JSON.stringify(k ? rotas[k][1] : {}), { status: k ? rotas[k][0] : 404 }) }) as unknown as typeof fetch
  const pedir = (corpo: unknown, f: typeof fetch, a: typeof amb | { supabase: string } = amb) => tratar(new Request('https://x.exemplo/f', { method: 'POST', headers: { origin: 'https://josepicanco.github.io', authorization: 'Bearer t' }, body: JSON.stringify(corpo) }), a, f)
  const dentro = { 'gastos_contas': [200, [{ id: '1' }]], '/auth': [200, { apiKey: 'k' }] } as Record<string, [number, unknown]>
  it('quem não tem acesso ao app não chega ao Pluggy', async () => {
    const vistos: string[] = [], r = await pedir({ acao: 'contas', item }, falso({ gastos_contas: [200, []] }, vistos))
    expect(r.status).toBe(403); expect(vistos).toHaveLength(1)
  })
  it('sem chaves, com chave errada ou código inválido, diz o que fazer e nunca mostra a chave', async () => {
    const a = await pedir({ acao: 'contas', item }, falso(dentro), { supabase: 'https://x.exemplo' }), b = await pedir({ acao: 'contas', item }, falso({ ...dentro, '/auth': [401, {}] })), c = await pedir({ acao: 'contas', item: '../x' }, falso(dentro))
    expect([a.status, b.status, c.status]).toEqual([409, 409, 400])
    for (const r of [a, b, c]) expect(await r.text()).not.toMatch(/chave-secreta|chave-id/)
  })
  it('contas só com o final do número, e lançamentos de todas as páginas sem documento de ninguém', async () => {
    const rotas: Record<string, [number, unknown]> = { ...dentro, '/items/': [200, { connector: { name: 'Banco Exemplo' }, status: 'UPDATED' }], '/accounts?': [200, { results: [{ id: externa, type: 'BANK', name: 'Conta', number: '0001/12345-6', currencyCode: 'BRL' }] }], [`/accounts/${externa}`]: [200, { itemId: item, type: 'BANK', balance: 5, currencyCode: 'BRL' }],
      'pagina=2': [200, { results: [{ id: 'b', date: '2026-12-27', amount: 1, type: 'DEBIT' }], next: null }], '/v2/transactions': [200, { results: [{ id: 'a', date: '2026-12-26', amount: 2, type: 'CREDIT', paymentData: { payer: { name: 'Fulano', documentNumber: { value: '123' } } } }], next: '?accountId=x&pagina=2' }] }
    const c = await (await pedir({ acao: 'contas', item }, falso(rotas))).json(); expect(c.contas).toEqual([{ externa, tipo: 'conta', nome: 'Conta', final: '3456', moeda: 'BRL' }])
    const texto = await (await pedir({ acao: 'lancamentos', item, externa, desde: '2026-12-19' }, falso(rotas))).text(), l = JSON.parse(texto)
    expect(l.itens.map((x: DoBanco) => [x.id, x.quem])).toEqual([['a', 'Fulano'], ['b', null]]); expect(l.saldo).toBe(5); expect(texto).not.toMatch(/documentNumber|"123"/)
  })
})
