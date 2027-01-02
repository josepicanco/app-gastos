import type { Fonte } from '../src/App'
import type { Base } from '../src/lib/api'
import type { Conta, Lancamento, Natureza, Posicao, Viagem } from '../src/lib/tipos'

// Tudo inventado: nomes, valores e datas. Serve para os testes e para ver as telas sem dado de ninguém.
const conta = (id: string, nome: string, tipo: Conta['tipo'], titular: Conta['titular'] = 'pessoal', moeda: Conta['moeda'] = 'BRL', paga_por: string | null = null): Conta => ({ id, nome, tipo, moeda, titular, marcas: [], paga_por })
export const contas: Conta[] = [conta('ba', 'Banco Azul', 'conta'), conta('ca', 'Cartão Azul', 'cartao', 'pessoal', 'BRL', 'ba'), conta('bv', 'Banco Verde', 'conta'), conta('ps', 'Conta em pesos', 'conta', 'pessoal', 'ARS'), conta('be', 'Conta da empresa', 'conta', 'empresa'), conta('ce', 'Cartão da empresa', 'cartao', 'empresa', 'BRL', 'be'), conta('dd', 'Dinheiro', 'dinheiro')]
const CATS: [string, string, number, number][] = [['me', 'Mercado', 9, 190], ['re', 'Restaurante e lanche', 8, 85], ['tr', 'Transporte', 6, 120], ['sa', 'Saúde', 3, 140], ['as', 'Assinaturas', 5, 48], ['co', 'Compras', 3, 260], ['la', 'Lazer', 2, 130], ['fi', 'Filhos', 2, 170], ['pe', 'Pet', 1, 210], ['vi', 'Viagem', 1, 380]]
const GRUPO: Record<string, string> = { me: 'Alimentação', re: 'Alimentação', tr: 'Transporte', sa: 'Família e saúde', fi: 'Família e saúde', pe: 'Família e saúde', as: 'Assinaturas e estudo', la: 'Viagens e festas', vi: 'Viagens e festas' }
const p2 = (n: number) => String(n).padStart(2, '0')
export function exemplo(ano: number, hoje: string) {
  let semente = 7; const ale = () => (semente = semente * 16807 % 2147483647) / 2147483647
  const ls: Lancamento[] = []; let n = 0
  const add = (conta_id: string, data: string, descricao: string, valor: number, natureza: Natureza, categoria_id: string | null = null) => { if (data <= hoje) ls.push({ id: `l${++n}`, conta_id, data, descricao, valor: Math.round(valor * 100) / 100, natureza, categoria_id, chave: `k${n}`, par_id: null, nota: null, viagem_id: null, aguarda: null }) }
  const viagem: Viagem = { id: 'v1', nome: 'Cidade Exemplo', inicio: `${ano}-12-20`, fim: `${ano + 1}-01-03`, cotacoes: { ARS: .0035 }, nota: null }
  const meses = [[ano - 1, 12], ...Array.from({ length: 12 }, (_, i) => [ano, i + 1])]
  let fatura = 2400, faturaE = 900
  for (const [a, m] of meses) {
    const d = (x: number) => `${a}-${p2(m)}-${p2(x)}`, extra = m === 7 ? 1.7 : m === 12 ? 1.4 : m === 2 ? .8 : 1
    add('be', d(4), 'Pix de Cliente Exemplo', 11000 + ale() * 6000, 'receita'); if (m % 3 === 0) add('be', d(14), 'Pix de Outro Cliente', 5200, 'receita')
    const paga = Math.round((7200 + ale() * 1500) * 100) / 100
    add('be', d(5), 'Pix para Pessoa Exemplo', -paga, 'repasse'); add('ba', d(5), 'Pix de Empresa Exemplo', paga, 'repasse')
    add('ba', d(6), 'Pagamento de fatura', -fatura, 'transferencia'); add('ca', d(6), 'Pagamento recebido', fatura, 'transferencia')
    add('be', d(6), 'Pagamento de fatura', -faturaE, 'transferencia'); add('ce', d(6), 'Pagamento recebido', faturaE, 'transferencia')
    fatura = faturaE = 0
    add('ba', d(10), 'Boleto Aluguel Exemplo', -1850, 'gasto', 'ca1'); add('ba', d(12), 'Boleto Escola Exemplo', -640, 'gasto', 'ed'); add('be', d(20), 'Simples Nacional', -780 - ale() * 300, 'gasto', 'im')
    add('ba', d(8), 'Transferência para Banco Verde', -600, 'transferencia'); add('bv', d(8), 'Transferência de Banco Azul', 600, 'transferencia')
    for (const [id, nome, vezes, medio] of CATS) for (let i = 0; i < vezes; i++) {
      const v = Math.round(medio * (.5 + ale()) * (id === 'vi' && m !== 7 && m !== 12 ? .4 : extra) * 100) / 100, em = d(1 + Math.floor(ale() * 28)), emp = id === 'as' && i < 3, c = emp ? 'ce' : id === 'me' && i % 3 === 0 ? 'bv' : 'ca'
      add(c, em, `${nome} ${i + 1}`, -v, 'gasto', id); if (c === 'ca') fatura += v; if (c === 'ce') faturaE += v
    }
    fatura = Math.round(fatura * 100) / 100; faturaE = Math.round(faturaE * 100) / 100
    if (m === 12 && a === ano) { add('ps', d(21), 'Dinheiro adicionado à conta', 420000, 'transferencia'); add('ps', d(22), 'Parrilla Exemplo', -61500, 'gasto', 're'); add('ps', d(23), 'Museo Exemplo', -14000, 'gasto', 'la') }
  }
  for (const [a, m, v, j] of [[ano, 9, 1500, 0], [ano, 10, 0, 84.2], [ano, 11, 900, 0], [ano, 12, 700, 51.7]]) { const d = (x: number) => `${a}-${p2(m)}-${p2(x)}`; if (j) add('bv', d(1), 'Juros do cheque especial', -j, 'gasto', 'im'); if (v) add('bv', d(3), 'Pix para Loja Exemplo', -v, 'gasto', 'co') }
  ls.forEach(l => { if (l.conta_id === 'ps' && l.natureza === 'gasto' || l.categoria_id === 'vi' && l.data >= `${ano}-10-01`) l.viagem_id = viagem.id })
  ls.sort((x, y) => x.data < y.data ? 1 : -1)
  const inicial: Record<string, number> = { ba: 6200, bv: 900, be: 21000, ca: -2400, ce: -900, ps: 0 }
  const fimMes = `${ano}-12-26`, base0 = `${ano - 1}-12-01`
  const saldo = (id: string, ate: string): Posicao => id in inicial ? { conta_id: id, base_data: ate < fimMes ? ate : fimMes, base_valor: 0, fonte: 'extrato', saldo: Math.round((inicial[id] + ls.filter(l => l.conta_id === id && l.data >= base0 && l.data <= ate).reduce((s, l) => s + l.valor, 0)) * 100) / 100 } : { conta_id: id, base_data: null, base_valor: null, fonte: null, saldo: null }
  const posicao = (ate: string) => contas.map(c => { const p = saldo(c.id, ate); return { ...p, base_valor: p.saldo } })
  const base: Base = {
    contas, limites: [{ categoria_id: 'me', moeda: 'BRL', valor: 1800 }], regras: [], viagens: [viagem],
    categorias: [...CATS.map(([id, nome], ordem) => ({ id, nome, ordem, grupo: GRUPO[id] ?? null })), { id: 'ca1', nome: 'Casa', ordem: 20, grupo: 'Moradia' }, { id: 'ed', nome: 'Educação', ordem: 21, grupo: 'Assinaturas e estudo' }, { id: 'im', nome: 'Impostos', ordem: 22 }],
    importacoes: contas.filter(c => c.tipo !== 'dinheiro').map(c => ({ id: 'i' + c.id, conta_id: c.id, referencia: c.tipo === 'cartao' ? `fatura:${ano + 1}-01-05` : 'x', formato: 'ofx', inicio: `${ano - 1}-12-01`, fim: c.tipo === 'cartao' ? `${ano}-12-18` : fimMes, novos: 1 })),
    ligacoes: [{ conta_id: 'ba', item: 'i', externa: 'e', nome: 'Banco Azul', corte: `${ano}-12-26`, lida_em: `${hoje}T10:00:00Z` }],
    planos: [], pontuais: [],
    recentes: ls.filter(l => l.data >= `${ano}-08-01` && l.data <= hoje),
    previstos: [
      { id: 'p1', conta_id: 'ba', para_conta_id: null, descricao: 'Empréstimo Exemplo', valor: -900, tipo: 'fixo', inicio: `${ano + 1}-01-11`, mensal: true, vezes: 8, fim: null, pulados: [], padrao: null, situacao: 'ativo' },
      { id: 'p2', conta_id: 'be', para_conta_id: null, descricao: 'Pix de Cliente Exemplo', valor: 12000, tipo: 'fixo', inicio: `${ano + 1}-01-05`, mensal: true, vezes: null, fim: null, pulados: [], padrao: 'pix de cliente exemplo', situacao: 'ativo' },
    ],
    posicao: posicao(hoje), conferencia: contas.filter(c => c.id in inicial).map(c => ({ conta_id: c.id, de: `${ano - 1}-12-31`, ate: fimMes, diferenca: 0 })),
  }
  const fonte: Fonte = { base: async () => base, ano: async () => ({ ls, inicio: posicao(`${ano - 1}-12-31`), fim: posicao(hoje) }), gastos: async () => ls.filter(l => l.natureza === 'gasto'), viagem: async id => ls.filter(l => l.viagem_id === id), receitas: async () => ls.filter(l => l.natureza === 'receita') }
  return { ls, base, fonte, posicao }
}
