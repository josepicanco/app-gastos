import { expect, it } from 'vitest'
import { classificar } from '../src/lib/classificar'
import { lerCSV, lerFatura, lerOFX } from '../src/lib/leitores'
import { consertarLetras } from '../src/lib/pdf'
import type { Regra } from '../src/lib/tipos'

// Todos os dados abaixo são inventados.
const mov = (d: string, v: string, id: string, m: string) => `<STMTTRN><DTPOSTED>${d}<TRNAMT>${v}<FITID>${id}<MEMO>${m}</STMTTRN>`
it('OFX da Caixa: vírgula no valor e identificador repetido', () => {
  const a = lerOFX(`<OFX><CURDEF>BRL<BANKID>0104<ACCTID>0001-2<DTSTART>20260101<DTEND>20260131${mov('20260105', '-1234,56', '000001', 'PAG BOLETO')}${mov('20260106', '500,00', '000001', 'CRED PIX')}${mov('20260107', '-9,90', '000001', 'TARIFA')}</OFX>`)
  expect(a.linhas.map(l => l.centavos)).toEqual([-123456, 50000, -990])
  expect(new Set(a.linhas.map(l => l.chave)).size).toBe(3)
  expect([a.tipoConta, a.marcas]).toEqual(['conta', ['banco:104:12']])
})
it('OFX de cartão com compra positiva ou negativa dá o mesmo sinal', () => {
  const f = (s: string, t: string) => lerOFX(`<OFX><CREDITCARDMSGSRSV1><CURDEF>BRL<ACCTID>99${mov('20260105', s + '10.00', 'a', 'LOJA')}${mov('20260106', s + '20.00', 'b', 'POSTO')}${mov('20260107', t + '99.00', 'c', 'PAGAMENTO RECEBIDO')}</OFX>`)
  for (const a of [f('-', ''), f('', '-')]) {
    expect(a.linhas.map(l => l.centavos)).toEqual([-1000, -2000, 9900])
    expect(a.linhas[2].natureza).toBe('transferencia')
  }
})
it('CSV do Mercado Pago', () => {
  const a = lerCSV(`INITIAL_BALANCE;CREDITS;DEBITS;FINAL_BALANCE\n10,00;1.500,00;-80,50;1.429,50\n\nRELEASE_DATE;TRANSACTION_TYPE;REFERENCE_ID;TRANSACTION_NET_AMOUNT;PARTIAL_BALANCE\n02-02-2026;Transferência Pix recebida Fulano;111;1.500,00;1.510,00\n03-02-2026;Pagamento Loja;222;-50,50;1.459,50\n04-02-2026;Dinheiro reservado;333;-30,00;1.429,50`, 'x.csv')
  expect(a.linhas.map(l => [l.data, l.centavos, l.natureza])).toEqual([['2026-02-02', 150000, undefined], ['2026-02-03', -5050, undefined], ['2026-02-04', -3000, 'transferencia']])
  expect(a.marcas).toEqual(['mercadopago:conta'])
})
it('CSV com crédito e débito em colunas separadas', () => {
  expect(lerCSV('Data;Histórico;Documento;Crédito;Débito\n01/02/2026;SALDO ANTERIOR;;10,00;\n02/02/2026;VENDA;1;5,00;\n03/02/2026;LUZ;2;;7,50', 'y.csv').linhas.map(l => l.centavos)).toEqual([500, -750])
})
it('fatura do Mercado Pago confere com o total', () => {
  const f = lerFatura(['Mercado Pago', 'Emitido em: 05/02/2026', 'Vence em 10/02/2026', 'Total a pagar R$ 90,00', 'Consumos de 06/01 a 05/02', 'Movimentações na fatura', '10/01 Pagamento da fatura de janeiro/2026 R$ 40,00', 'Cartão Visa [************0000]', '20/12 LOJA A Parcela 2 de 3 R$ 30,00', '08/01 LOJA B R$ 60,00'])
  expect(f.diferenca).toBe(0)
  expect(f.linhas.map(l => [l.data, l.centavos, l.natureza])).toEqual([['2026-01-10', 4000, 'transferencia'], ['2026-02-05', -3000, 'gasto'], ['2026-01-08', -6000, 'gasto']])
})
it('entre pessoal e empresa, e fatura ainda sem detalhe', () => {
  const regras: Regra[] = [{ padrao: '*fulano dono', categoria_id: null, natureza: 'repasse', titular: 'empresa' }, { padrao: '*fulano dono', categoria_id: null, natureza: 'transferencia', titular: 'pessoal' }]
  const cats = [{ id: 'f', nome: 'Fatura sem detalhe' }] as Parameters<typeof classificar>[2]
  const l = [{ data: '2026-01-01', descricao: 'Pix para Fulano Dôno', centavos: -100, chave: 'a' }, { data: '2026-01-01', descricao: 'Pagamento de fatura', centavos: -100, chave: 'b' }]
  expect(classificar(l, regras, cats, 'empresa', false).map(x => x.natureza)).toEqual(['repasse', 'gasto'])
  expect(classificar(l, regras, cats, 'pessoal', true).map(x => x.natureza)).toEqual(['transferencia', 'transferencia'])
})
it('desfaz a troca de letras de algumas faturas do Mercado Pago', () => {
  const certo = ['Emitido em: 10/02/2026', 'Olá, você fica em dia', 'Data Movimentações Valor em R$', '05/01 LOJA EXEMPLO R$ 1.234,56 78,90']
  // a tabela da fonte pula a letra ligada "fi": dali em diante cada letra sai como a seguinte
  const glifos = certo.map(t => t.replace(/fi/g, '\u0001')), ordem = [...new Set(glifos.join(''))], tabela = [...ordem.filter(c => c !== '\u0001'), '#']
  const saiu = glifos.map(t => [...t].map(c => tabela[ordem.indexOf(c)]).join(''))
  expect(saiu).not.toEqual(certo)
  expect(consertarLetras(saiu)).toEqual(certo)
  expect(consertarLetras(certo)).toEqual(certo)
})
it('fatura do Mercado Pago: crédito diminui o gasto, multa é gasto, e o limite não é o total', () => {
  const f = lerFatura(['Mercado Pago', 'Total a pagar Vence em Limite total', '10/02/2026 R$ 5.000,00', 'R$ 72,00', 'Consumos de 06/01 a 05/02 R$ 80,00', 'Total da fatura de janeiro R$ 40,00', 'Total R$ 72,00', 'Fechamento da fatura 05/02/2026', 'Vencimento: 10/02/2026', 'Movimentações na fatura', '10/01 Pagamento da fatura de janeiro/2026 R$ 30,00', '11/01 Crédito concedido R$ 10,00', '12/01 Débito para pagar sua fatura R$ 10,00', '05/02 Multa por atraso R$ 2,00', 'Cartão Visa [************0000]', '08/01 LOJA B R$ 80,00', 'Total R$ 80,00'])
  expect(f.diferenca).toBe(0)
  expect(f.linhas.map(l => [l.descricao, l.centavos, l.natureza])).toEqual([['Pagamento da fatura de janeiro/2026', 3000, 'transferencia'], ['Crédito concedido', 1000, 'gasto'], ['Débito para pagar sua fatura', 1000, 'transferencia'], ['Multa por atraso', -200, 'gasto'], ['Loja B', -8000, 'gasto']])
})
it('extrato da conta Mercado Pago em PDF: junta a descrição de várias linhas e confere o saldo', () => {
  const pdf = (saldo: string) => ['EXTRATO DE CONTA', 'Mercado Pago', 'Periodo: De 01-02-2026 al 28-02-2026', 'Entradas: R$ 130,00', `Saldo inicial: R$ 10,00 Saldo final: R$ ${saldo}`, 'DETALHE DOS MOVIMENTOS', 'Data Descrição ID da operação Valor Saldo',
    '02-02-2026 Rendimentos 1000001 R$ 1,00 R$ 11,00', 'Pix recebido FULANO', '03-02-2026 DE TAL COMERCIO E 1000002 R$ 100,00 R$ 111,00', 'SERVICOS LTDA', 'Pagamento de conta', '04-02-2026 1000003 R$ -20,00 R$ 91,00', 'ESCOLA EXEMPLO', '1/2', 'DataData DescriçãoDescrição ID da operaçãoID da operação ValorValor SaldoSaldo',
    'Reembolso de pagamento de', '04-02-2026 1000003 R$ 20,00 R$ 111,00', 'conta ESCOLA EXEMPLO', '05-02-2026 Pagamento Cartão de crédito 1000004 R$ -50,00 R$ 61,00', '06-02-2026 Dinheiro reservado Férias 1000005 R$ -9,00 R$ 52,00', 'Débito por dívida', '07-02-2026 1000006 R$ -2,00 R$ 50,00', 'Empréstimos Mercado Pago', 'Data de geração: 01-03-2026', 'Ajuda']
  const a = lerFatura(pdf('50,00'))
  expect([a.tipoConta, a.diferenca, a.inicio, a.fim, a.marcas]).toEqual(['conta', 0, '2026-02-01', '2026-02-28', ['mercadopago:conta']])
  expect(a.linhas.map(l => [l.descricao, l.centavos, l.natureza])).toEqual([['Rendimentos', 100, undefined], ['Pix de Fulano De Tal Comercio E Servicos Ltda', 10000, undefined], ['Boleto Escola Exemplo', -2000, 'transferencia'], ['Reembolso de pagamento de conta ESCOLA EXEMPLO', 2000, 'transferencia'],
    ['Pagamento Cartão de crédito', -5000, undefined], ['Dinheiro reservado Férias', -900, 'transferencia'], ['Débito por dívida Empréstimos Mercado Pago', -200, undefined]])
  expect(classificar(a.linhas, [], [], 'pessoal', true).map(l => l.natureza)).toEqual(['receita', 'receita', 'transferencia', 'transferencia', 'transferencia', 'transferencia', 'gasto'])
  expect(lerFatura(pdf('51,00')).diferenca).toBe(100)
})

it('pagamento da fatura cobrado como dívida da conta não vira gasto', () => {
  const l = (descricao: string) => ({ data: '2026-03-10', descricao, centavos: -1000, chave: descricao })
  const [a, b] = classificar([l('Débito por dívida Pagamento mínimo da fatura Cartão Exemplo'), l('Débito por dívida Empréstimos Exemplo')], [], [{ id: 'e', nome: 'Empréstimos' }] as any, 'pessoal', true)
  expect([a.natureza, b.natureza, b.categoria_id]).toEqual(['transferencia', 'gasto', 'e'])
})

it('extrato do RedotPay: compra na moeda da loja, recarga em dólar digital é transferência, nome em duas linhas', () => {
  const a = lerFatura(['Statement Period: 2026-02-01 - 2026-02-28', 'Date Issued: 2026-02-20', 'Available Balance', 'Transactions', 'Date Description Merchant Transaction Amount',
    '2026-02-12 23:00:00 Withdrawal - -20.129999 USDT', 'LOJA', '2026-02-11 01:30:00 Card spending -1,500.00 ARS', 'EXEMPLO', '2026-02-10 15:00:00 Card spending PADARIA -200.00 ARS', '2026-02-09 12:00:00 Card upgrade - 0.00 USD', '2026-02-09 11:00:00 Deposit - +100.456789 USDT', 'Red Dot Technology Limited', "Room 1, 1/F 1/1", 'https://www.redotpay.com'])
  expect([a.tipoConta, a.moeda, a.inicio, a.fim]).toEqual(['cartao', 'ARS', '2026-02-01', '2026-02-20'])
  expect(a.linhas.map(l => [l.data, l.descricao, l.centavos, l.natureza])).toEqual([['2026-02-10', 'Loja Exemplo', -150000, 'gasto'], ['2026-02-10', 'Padaria', -20000, 'gasto']])
  expect(a.mais!.map(x => [x.tipoConta, x.moeda, x.linhas.map(l => [l.descricao, l.centavos, l.natureza])])).toEqual([['conta', 'USD', [['Retirada', -2012, 'transferencia'], ['Recarga', 10045, 'transferencia']]]])
})

it('extrato da Caixa salvo pelo celular: nome quebrado em linhas, valor em linha própria e saldo do dia', () => {
  const pdf = (saldo: string) => ['Extrato por Período', '02 de fevereiro de 2026, segunda', 'Juros cheque especial -R$ 10,00', 'Pix enviado FULANO', 'DE TAL 02FEV', '-R$ 40,00', `Saldo do dia R$ ${saldo}`, '05 de janeiro de 2026, segunda', 'Pix recebido EMPRESA R$ 100,00', 'Saldo do dia R$ 120,00', 'Saldo anterior R$ 20,00', 'Compartilhar']
  const a = lerFatura(pdf('70,00'))
  expect([a.tipoConta, a.diferenca, a.inicio, a.fim, a.marcas]).toEqual(['conta', 0, '2026-01-01', '2026-02-02', ['caixa:app']])
  expect(a.linhas.map(l => [l.data, l.centavos])).toEqual([['2026-02-02', -1000], ['2026-02-02', -4000], ['2026-01-05', 10000]])
  expect(a.saldos).toEqual([{ data: '2025-12-31', centavos: 2000, inicial: true }, { data: '2026-02-02', centavos: 7000 }])
  expect(lerFatura(pdf('71,00')).diferenca).toBe(-100)
})
