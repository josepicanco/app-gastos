import { describe, expect, it } from 'vitest'
import { centavosBR, lerCSV, lerFatura, lerOFX, limparDescricao } from '../src/lib/leitores'
import { cobertura } from '../src/lib/cobertura'
import { lerValor } from '../src/lib/dinheiro'

// Todos os dados abaixo são inventados.
const CSV = `Data,Valor,Identificador,Descrição
01/03/2026,-20.50,aaa,Compra no débito - PADARIA EXEMPLO
02/03/2026,-100.00,bbb,Saque - CAIXA
03/03/2026,50.00,ccc,Valor adicionado na conta por cartão de crédito
03/03/2026,-50.00,ddd,Transferência enviada pelo Pix - FULANO DE TAL - •••.111.222-•• - BANCO X Agência: 1 Conta: 2-3`
const mov = (d: string, v: string, id: string, m: string) => `<STMTTRN><DTPOSTED>${d}<TRNAMT>${v}<FITID>${id}<MEMO>${m}</STMTTRN>`
const OFX = `<OFX><CURDEF>BRL<DTSTART>20260301<DTEND>20260331${mov('20260301', '-20.50', 'aaa', 'Compra no débito - PADARIA EXEMPLO')}${mov('20260302', '-100.00', 'bbb:x', 'Saque - CAIXA')}</OFX>`
const FATURA = ['Data de vencimento: 10 FEV 2026', 'EMISSÃO E ENVIO 03 FEV 2026', 'Período vigente: 03 JAN a 03 FEV', 'RESUMO DA FATURA ATUAL', 'Fatura anterior R$ 10,00', 'Total a pagar R$ 75,00',
  'TRANSAÇÕES DE 03 JAN A 03 FEV', '28 DEZ Loja Antiga - Parcela 2/3 R$ 30,00', '05 JAN •••• 0000 Café Exemplo R$ 5,00', '05 JAN •••• 0000 Café Exemplo R$ 5,00', '06 JAN Mercado Exemplo R$ 35,00', '10 JAN Pagamento em 10 JAN −R$ 10,00']

describe('extrato da conta', () => {
  it('dá as mesmas chaves em CSV e OFX', () => {
    const c = lerCSV(CSV, 'x.csv'), o = lerOFX(OFX)
    expect(o.linhas.map(l => l.chave)).toEqual(['aaa', 'bbb'])
    expect(c.linhas.slice(0, 2)).toEqual(o.linhas)
    expect([c.inicio, c.fim]).toEqual(['2026-03-01', '2026-03-31'])
  })
  it('marca saque e não conta o Pix no crédito duas vezes', () => {
    const l = lerCSV(CSV, 'x.csv').linhas
    expect(l[1].saque).toBe(true)
    expect(l.slice(2).map(x => x.natureza)).toEqual(['transferencia', 'transferencia'])
  })
  it('tira CPF e dados bancários da descrição', () => {
    expect(limparDescricao('Transferência enviada pelo Pix - FULANO DE TAL - •••.111.222-•• - BANCO X Agência: 1 Conta: 2-3')).toBe('Pix para Fulano De Tal')
    expect(limparDescricao('Transferência enviada pelo Pix - FULANO DE TAL 11122233344 - 11.222.333/0001-44 - BANCO X')).toBe('Pix para Fulano De Tal')
  })
})
describe('fatura', () => {
  const f = lerFatura(FATURA)
  it('confere com o total', () => expect(f.diferenca).toBe(0))
  it('separa compras iguais no mesmo dia', () => expect(new Set(f.linhas.map(l => l.chave)).size).toBe(5))
  it('lança a parcela no mês da fatura', () => expect(f.linhas[0].data).toBe('2026-02-03'))
  it('não conta o pagamento da fatura', () => expect(f.linhas[4].natureza).toBe('transferencia'))
  it('recusa outro PDF', () => expect(() => lerFatura(['qualquer coisa'])).toThrow(/Não reconheci/))
})
it('cobertura mostra o que falta', () => {
  expect(cobertura([{ inicio: '2026-01-01', fim: '2026-02-10' }], 2026, '2026-03-15').slice(0, 4)).toEqual(['tem', 'parte', 'falta', 'futuro'])
})
it('valores digitados', () => {
  expect(['1.234,56', '12,5', '1500', '1.500', '12.50', '0', 'abc'].map(lerValor)).toEqual([1234.56, 12.5, 1500, 1500, 12.5, null, null])
  expect(centavosBR('−R$ 1.234,56')).toBe(-123456)
})
