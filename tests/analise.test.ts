import { expect, it } from 'vitest'
import { acumulado, caminho, comparar, de, eixo, estados, marcas, media, porMes, resumo, soma } from '../src/lib/analise'
import type { Lancamento } from '../src/lib/tipos'
import { lerCSV, lerFatura, lerOFX } from '../src/lib/leitores'
import { contas, exemplo } from './exemplo'

const { ls, base, posicao } = exemplo(2026, '2026-12-28')
const reais = new Set(contas.filter(c => c.moeda === 'BRL').map(c => c.id)), ano = ls.filter(l => l.data >= '2026-01-01' && reais.has(l.conta_id)), dono = (t: string) => ano.filter(l => contas.find(c => c.id === l.conta_id)!.titular === t)
it('os meses somam o ano, em cada lado', () => {
  for (const lado of ['pessoal', 'empresa', 'tudo'] as const) {
    const meses = Array.from({ length: 12 }, (_, m) => resumo(ano.filter(l => +l.data.slice(5, 7) === m + 1), contas, lado)), t = resumo(ano, contas, lado)
    for (const k of ['entrou', 'saiu', 'sobrou'] as const) expect(meses.reduce((s, x) => s + Math.round(x[k] * 100), 0)).toBe(Math.round(t[k] * 100))
  }
})
it('transferência e pagamento de fatura não entram; repasse conta só de um lado e some em Tudo', () => {
  const t = resumo(ano, contas, 'tudo'), p = resumo(ano, contas, 'pessoal'), e = resumo(ano, contas, 'empresa')
  expect(t.saiu).toBe(-soma(de(ano, 'gasto'))); expect(p.veio).toBe(e.foi); expect(p.veio).toBeGreaterThan(0)
  expect(Math.round((p.saidas + e.saidas) * 100)).toBe(Math.round(t.saidas * 100))
})
it('mês corrente e mês com extrato pela metade ficam fora da média', () => {
  const minhas = contas.filter(c => c.tipo !== 'dinheiro')
  expect(estados(minhas, base.importacoes, 2026, '2026-12-28')).toEqual([...Array(11).fill('completo'), 'parcial'])
  expect(estados(minhas, base.importacoes, 2026, '2027-01-10')[11]).toBe('parcial')
  expect(estados(minhas, base.importacoes, 2027, '2027-01-10').slice(0, 2)).toEqual(['parcial', 'futuro'])
  expect(media([10, 20, 90], ['completo', 'completo', 'parcial'])).toBe(15)
})
it('conta que só começou no meio do ano não deixa os meses de antes incompletos', () => {
  const [c] = contas; expect(estados([c], [{ id: '1', conta_id: c.id, referencia: 'x', formato: 'ofx', inicio: '2026-03-01', fim: '2026-04-30', novos: 1 }], 2026, '2026-06-10').slice(0, 6)).toEqual(['completo', 'completo', 'completo', 'completo', 'parcial', 'parcial'])
})
it('comparar dois meses explica toda a diferença, com estorno e sem categoria', () => {
  const g = de(dono('pessoal'), 'gasto'), m = porMes(g), r = comparar(g, 5, 6)
  expect(r.reduce((s, x) => s + Math.round(x.dif * 100), 0)).toBe(Math.round((m[5] - m[6]) * 100))
  const l = (data: string, valor: number, categoria_id: string | null) => ({ data, valor, categoria_id }) as Lancamento
  expect(comparar([l('2026-01-02', -10, 'a'), l('2026-02-02', -30, null), l('2026-02-03', 5, 'a')], 0, 1)).toEqual([{ id: null, a: 0, b: 30, dif: 30 }, { id: 'a', a: 10, b: -5, dif: -15 }])
})
it('o acumulado termina no total do mês', () => {
  const g = de(dono('pessoal'), 'gasto').filter(l => l.data.startsWith('2026-07')); expect(acumulado(g, 31)[30]).toBe(-soma(g))
})
it('do saldo do começo ao de agora, os passos explicam tudo', () => {
  for (const lado of ['pessoal', 'empresa', 'tudo'] as const) {
    const cs = contas.filter(c => c.tipo === 'conta' && c.moeda === 'BRL' && (lado === 'tudo' || c.titular === lado)), ids = new Set(cs.map(c => c.id)), s = (d: string) => posicao(d).filter(p => ids.has(p.conta_id)).reduce((a, p) => a + Math.round(p.saldo! * 100), 0)
    const passos = caminho(ano.filter(l => ids.has(l.conta_id)), contas, lado)
    expect(s('2025-12-31') + passos.reduce((a, p) => a + Math.round(p.valor * 100), 0)).toBe(s('2026-12-28'))
    expect(passos.some(p => p.nome === 'Outras contas suas')).toBe(false) // as duas contas se anulam
  }
})
it('eixo com números redondos', () => {
  expect(marcas(18200)).toEqual([0, 5000, 10000, 15000, 20000]); expect(marcas(0)).toEqual([0, 1]); expect([950, 2500, 20000, 1500000].map(eixo)).toEqual(['950', '2,5 mil', '20 mil', '1,5 mi'])
})
it('saldos lidos dos arquivos', () => {
  const mov = (d: string, v: string, i: string) => `<STMTTRN><DTPOSTED>${d}<TRNAMT>${v}<FITID>${i}<MEMO>X</STMTTRN>`
  const ofx = (em: string) => lerOFX(`<OFX><CURDEF>BRL<BANKID>1<ACCTID>2<DTSTART>20260101<DTEND>20260131${mov('20260105', '-10.00', 'a')}${mov('20260106', '50.00', 'b')}<LEDGERBAL><BALAMT>140.00<DTASOF>${em}</LEDGERBAL></OFX>`).saldos
  expect(ofx('20260131')).toEqual([{ data: '2025-12-31', centavos: 10000, inicial: true }, { data: '2026-01-31', centavos: 14000 }]); expect(ofx('20260215')).toEqual([{ data: '2026-02-15', centavos: 14000 }])
  const w = 'TransferWise ID,Date,Date Time,Amount,Currency,Description,Running Balance,Transaction Details Type,Merchant\n'
  expect(lerCSV(`${w}C-2,03-02-2026,03-02-2026 10:00:00,-30.00,ARS,Loja,70.00,CARD,Loja\nT-1,02-02-2026,02-02-2026 09:00:00,100.00,ARS,Entrou,100.00,MONEY_ADDED,\n`, 'x_01-02-2026_28-02-2026.csv').saldos).toEqual([{ data: '2026-01-31', centavos: 0, inicial: true }, { data: '2026-02-28', centavos: 7000 }])
  const f = lerFatura(['Mercado Pago', 'Consumos de 06/01 a 05/02 R$ 80,00', 'Total da fatura de janeiro R$ 40,00', 'Total R$ 80,00', 'Fechamento da fatura 05/02/2026', 'Vencimento: 10/02/2026', 'Movimentações na fatura', '10/01 Pagamento da fatura de janeiro/2026 R$ 40,00', 'Cartão Visa [************0000]', '08/01 LOJA B R$ 80,00'])
  expect(f.saldos).toEqual([{ data: '2026-01-05', centavos: -4000, inicial: true }, { data: '2026-02-05', centavos: -8000 }])
})
