import { describe, expect, it } from 'vitest'
import { cheque, datas, faturas, jurosPorVir, maisMeses, prever, sugerir } from '../src/lib/previsao'
import type { Conta, Importacao, Lancamento, Posicao, Previsto } from '../src/lib/tipos'

// Tudo inventado.
const conta = (id: string, tipo: Conta['tipo'], paga_por: string | null = null, titular: Conta['titular'] = 'pessoal'): Conta => ({ id, nome: id, tipo, moeda: 'BRL', titular, marcas: [], paga_por })
let n = 0
const l = (conta_id: string, data: string, descricao: string, valor: number, natureza: Lancamento['natureza'] = 'gasto', importacao_id: string | null = null): Lancamento => ({ id: `${++n}`, conta_id, data, descricao, valor, natureza, categoria_id: null, chave: `${n}`, par_id: null, nota: null, viagem_id: null, aguarda: null, importacao_id })
const pos = (conta_id: string, base_data: string, saldo: number, base_valor = saldo): Posicao => ({ conta_id, base_data, base_valor, fonte: 'extrato', saldo })
const pr = (x: Partial<Previsto>): Previsto => ({ id: `p${++n}`, conta_id: 'banco', para_conta_id: null, descricao: 'x', valor: -100, tipo: 'fixo', inicio: '2027-01-11', mensal: true, vezes: null, fim: null, pulados: [], padrao: null, situacao: 'ativo', ...x })
const fat = (id: string, vence: string, inicio: string, fim: string): Importacao => ({ id, conta_id: 'cartao', referencia: `fatura:${vence}`, formato: 'pdf', inicio, fim, novos: 1 })
const contas = [conta('banco', 'conta'), conta('cartao', 'cartao', 'banco')], imps = [fat('f12', '2026-12-28', '2026-11-18', '2026-12-18'), fat('f11', '2026-11-25', '2026-10-18', '2026-11-18')]

describe('previsão', () => {
  it('datas: mês curto, vezes, encerrado e tirada', () => {
    expect(maisMeses('2027-01-31', 1)).toBe('2027-02-28')
    expect(datas(pr({ vezes: 3 }), '2027-01-01', '2027-12-31')).toEqual(['2027-01-11', '2027-02-11', '2027-03-11'])
    expect(datas(pr({ fim: '2027-01-31' }), '2027-01-01', '2027-12-31')).toEqual(['2027-01-11'])
    expect(datas(pr({ pulados: ['2027-01-11'], vezes: 2 }), '2027-01-01', '2027-12-31')).toEqual(['2027-02-11'])
    expect(datas(pr({ mensal: false }), '2027-01-01', '2027-12-31')).toEqual(['2027-01-11'])
  })
  const ls = [l('cartao', '2026-12-18', 'Loja A - Parcela 2/4', -50, 'gasto', 'f12'), l('cartao', '2026-12-18', 'Loja B - Parcela 3/3', -70, 'gasto', 'f12'), l('cartao', '2026-12-10', 'Mercado', -180, 'gasto', 'f12'),
    l('cartao', '2026-12-20', 'Loja C - Parcela 1/2', -30), l('cartao', '2026-12-21', 'Padaria', -10), l('cartao', '2026-12-22', 'Filmes Exemplo', -20)]
  it('faturas: a fechada, as parcelas, a assinatura que já veio e a estimativa do que falta', () => {
    const previstos = [pr({ conta_id: 'cartao', valor: -20, inicio: '2026-12-22', padrao: 'filmes exemplo' }), pr({ conta_id: 'cartao', valor: -200, tipo: 'estimativa', inicio: '2026-12-01' })]
    const f = faturas(contas[1], pos('cartao', '2026-12-18', -360, -300), imps, ls, previstos, '2027-03-31', '2026-12-28')
    expect(f.map(x => [x.vence, x.valor, x.fechada])).toEqual([
      ['2026-12-28', -300, true],
      ['2027-01-25', -270, false], // 60 já feitas + parcela 3/4 de 50 + 160 que faltam da estimativa (200 menos 30 e 10)
      ['2027-02-25', -300, false], // 4/4 de 50 + 2/2 de 30 + assinatura 20 + 200
      ['2027-03-25', -220, false],
    ])
  })
  it('com o banco ligado: a fatura que fechou depois da última importada, já paga em parte, e a parcela que o banco lançou', () => {
    const mais = [...ls, l('cartao', '2027-01-10', 'Loja A - Parcela 3/4', -50), l('cartao', '2027-01-20', 'Padaria', -5)]
    // devia 300, pagou 300 e mais 100 da seguinte: saldo = -(60 + 50 + 5) + 100
    const f = faturas(contas[1], pos('cartao', '2026-12-18', -15, -300), imps, mais, [], '2027-03-31', '2027-01-21')
    expect(f.map(x => [x.vence, x.valor, x.fechada])).toEqual([['2027-01-25', -10, true], ['2027-02-25', -85, false]]) // 5 + 4/4 de 50 + 2/2 de 30
  })
  it('compra de antes do fechamento que ficou na fatura aberta é da próxima, e não da que já foi paga', () => {
    const fora = { ...l('cartao', '2026-12-17', 'Café - Parcela 1/2', -25), chave: null }, banco: Importacao = { id: 'banco:cartao', conta_id: 'cartao', referencia: 'banco', formato: 'banco', inicio: '2026-12-18', fim: '2026-12-28', novos: 0 }
    const f = faturas(contas[1], pos('cartao', '2026-12-18', -85, -300), [...imps, banco], [...ls, fora], [], '2027-02-28', '2026-12-28')
    expect(f.map(x => [x.vence, x.valor, x.fechada])).toEqual([['2027-01-25', -135, false], ['2027-02-25', -105, false]]) // 85 + 3/4 de 50; depois 4/4 de 50 + 2/2 de 30 e de 25
  })
  it('saldo dia a dia, conta que fica negativa e o que já aconteceu não repete', () => {
    const r = prever({ contas, posicao: [pos('banco', '2026-12-26', 1000), pos('cartao', '2026-12-18', -300)], importacoes: imps, previstos: [pr({ valor: -900, inicio: '2027-01-11', vezes: 2 }), pr({ valor: -80, inicio: '2026-12-27', padrao: 'boleto luz' }), pr({ valor: 500, inicio: '2027-01-05', mensal: false })],
      ls: [l('banco', '2026-12-27', 'Boleto Luz Exemplo', -83)], hoje: '2026-12-28', ate: '2027-01-20' })
    expect(r.eventos.map(e => [e.data, e.valor])).toEqual([['2026-12-28', -300], ['2027-01-05', 500], ['2027-01-11', -900]])
    expect(r.dias[0].total).toBe(700); expect(r.contas[0]).toMatchObject({ hoje: 1000, menor: 300, primeiro: null, fim: 300 })
    const s = prever({ contas, posicao: [pos('banco', '2026-12-26', 100)], importacoes: [], previstos: [pr({ valor: -150, inicio: '2026-12-27', mensal: false })], ls: [], hoje: '2026-12-28', ate: '2027-01-05' })
    expect(s.eventos[0]).toMatchObject({ data: '2026-12-28', vence: '2026-12-27', atrasado: true }); expect(s.contas[0].primeiro).toBe('2026-12-28')
  })
  it('passar entre contas não muda o total, e só um lado muda quando se olha um só', () => {
    const cs = [conta('banco', 'conta'), conta('firma', 'conta', null, 'empresa')], posicao = [pos('banco', '2026-12-28', 0), pos('firma', '2026-12-28', 1000)], previstos = [pr({ conta_id: 'firma', para_conta_id: 'banco', valor: -400, inicio: '2027-01-02', mensal: false })]
    const f = (contas: Conta[]) => prever({ contas, posicao, importacoes: [], previstos, ls: [], hoje: '2026-12-28', ate: '2027-01-05' }).dias.pop()!.total
    expect([f(cs), f([cs[0]]), f([cs[1]])]).toEqual([1000, 400, 600])
  })
  it('estimativa do mês desconta o que já foi gasto', () => {
    const r = prever({ contas: [contas[0]], posicao: [pos('banco', '2027-01-10', 5000)], importacoes: [], previstos: [pr({ valor: -1000, tipo: 'estimativa', inicio: '2027-01-01' })], ls: [l('banco', '2027-01-08', 'Padaria', -100)], hoje: '2027-01-10', ate: '2027-01-31' })
    expect(r.eventos.map(e => [e.data, e.valor])).toEqual([['2027-01-14', -300], ['2027-01-21', -300], ['2027-01-28', -300]])
  })
  it('cheque especial: dias, pior saldo, custo e a próxima cobrança', () => {
    const c = contas[0], mov = [l('banco', '2026-11-02', 'Pix para Alguém', -1100), l('banco', '2026-12-01', 'Juros do cheque especial', -29), l('banco', '2026-12-11', 'Pix de Alguém', 2000, 'receita')]
    expect(cheque(mov, c, 100, 2026, '2026-12-27')).toMatchObject({ dias: 39, menor: -1029, quando: '2026-12-01', juros: 29, agora: 971, ultimo: '2026-12-10' })
    const j = jurosPorVir(c, pos('banco', '2026-12-27', 971), mov, '2026-12-28')!
    expect(j.data).toBe('2027-01-04'); expect(j.valor).toBeCloseTo(-29 * 10290 / 29000, 2)
    expect(jurosPorVir(c, pos('banco', '2027-01-05', 971), mov, '2027-01-05')).toBeNull()
  })
  it('sugere o que se repete e a estimativa do resto, sem repetir o que já foi aceito', () => {
    const mov = [9, 10, 11, 12].flatMap(m => [l('banco', `2026-${String(m).padStart(2, '0')}-10`, m % 2 ? 'Boleto Aluguel Exemplo S.A' : 'Pix para Aluguel Exemplo SA', -1000 - m), l('banco', `2026-${String(m).padStart(2, '0')}-15`, 'Mercado da Esquina', -90 * m), l('banco', `2026-${String(m).padStart(2, '0')}-16`, 'Mercado da Esquina', -90), l('banco', `2026-${String(m).padStart(2, '0')}-17`, 'Mercado da Esquina', -90)])
    const imp: Importacao[] = [{ id: 'e', conta_id: 'banco', referencia: 'extrato', formato: 'ofx', inicio: '2026-01-01', fim: '2026-12-26', novos: 1 }], s = sugerir(mov, contas, imp, [], '2026-12-28')
    expect(s.map(x => [x.tipo, x.valor, x.inicio])).toEqual([['estimativa', -1080, '2026-12-01'], ['fixo', -1012, '2027-01-10']])
    expect(sugerir(mov, contas, imp, s.map(x => pr({ ...x, situacao: 'recusado' })), '2026-12-28')).toEqual([])
  })
})
