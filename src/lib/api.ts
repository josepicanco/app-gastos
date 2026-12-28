import { createClient } from '@supabase/supabase-js'
import type { Arquivo, Categoria, Conferencia, Conta, Importacao, Lancamento, Ligacao, Limite, Natureza, Posicao, Previsto, Regra, Viagem } from './tipos'
import { classificar, type Classificada } from './classificar'
import { buscarDesde, diaDoBanco, lerDesde, linhasDoBanco, paraGravar, type DoBanco, type LinhaBanco } from './bancos'
import { hoje } from './dinheiro'
import { maisMeses } from './previsao'
import { comEspera, ErroApp, traduzir } from './rede'

export const supa = createClient(import.meta.env.VITE_GASTOS_URL, import.meta.env.VITE_GASTOS_CHAVE, {
  global: { fetch: comEspera((url, opcoes) => fetch(url, opcoes)) },
})
type Resp<T> = PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>
async function ok<T>(p: Resp<T>): Promise<T> {
  const { data, error } = await p
  if (error) throw new ErroApp(traduzir(error))
  return data as T
}
export interface Base { contas: Conta[]; categorias: Categoria[]; limites: Limite[]; regras: Regra[]; importacoes: Importacao[]; viagens: Viagem[]; posicao: Posicao[]; conferencia: Conferencia[]; previstos: Previsto[]; ligacoes: Ligacao[]; recentes: Lancamento[] }
const num = (v: number | null) => v === null ? null : Number(v)
/** Quanto havia em cada conta no fim de um dia; em cartão, quanto se devia. */
export const carregarPosicao = async (ate: string) => (await ok<Posicao[]>(supa.rpc('gastos_posicao', { p_ate: ate }))).map(p => ({ ...p, base_valor: num(p.base_valor), saldo: num(p.saldo) }))
export async function carregarBase(): Promise<Base> {
  const [contas, categorias, limites, regras, importacoes, viagens, posicao, conferencia, previstos, ligacoes, recentes] = await Promise.all([
    ok<Conta[]>(supa.from('gastos_contas').select('id,nome,tipo,moeda,titular,marcas,paga_por').order('criado_em').order('nome')),
    ok<Categoria[]>(supa.from('gastos_categorias').select('id,nome,ordem').order('ordem').order('nome')),
    ok<Limite[]>(supa.from('gastos_limites').select('categoria_id,moeda,valor')),
    ok<Regra[]>(supa.from('gastos_regras').select('padrao,categoria_id,natureza,titular')),
    ok<Importacao[]>(supa.from('gastos_importacoes').select('id,conta_id,referencia,formato,inicio,fim,novos').order('fim')),
    ok<Viagem[]>(supa.from('gastos_viagens').select('id,nome,inicio,fim,cotacoes,nota').order('inicio')),
    carregarPosicao(hoje()),
    ok<Conferencia[]>(supa.rpc('gastos_conferencia')),
    ok<Previsto[]>(supa.from('gastos_previstos').select('id,conta_id,para_conta_id,descricao,valor,tipo,inicio,mensal,vezes,fim,pulados,padrao,situacao').order('inicio').order('id')),
    ok<Ligacao[]>(supa.from('gastos_ligacoes').select('conta_id,item,externa,nome,corte,lida_em')),
    carregarDe(maisMeses(hoje().slice(0, 8) + '01', -4), hoje()),
  ])
  if (!contas.length) throw new ErroApp('Este login não tem acesso ao app de gastos.')
  const peso = (c: Conta) => (c.titular === 'empresa' ? 100 : 0) + ['BRL', 'ARS', 'USD', 'UYU'].indexOf(c.moeda) * 10 + ['dinheiro', 'cartao', 'conta'].indexOf(c.tipo) // real antes de peso
  contas.sort((a, b) => peso(a) - peso(b))
  // o que o banco já trouxe conta como período coberto, igual a um extrato
  const doBanco = ligacoes.flatMap(g => g.lida_em ? [{ id: `banco:${g.conta_id}`, conta_id: g.conta_id, referencia: 'banco', formato: 'banco', inicio: g.corte, fim: diaDoBanco(g.lida_em), novos: 0 }] : [])
  return { contas, categorias, limites, regras, importacoes: [...importacoes, ...doBanco], viagens, posicao, conferencia: conferencia.map(c => ({ ...c, diferenca: Number(c.diferenca) })), previstos: previstos.map(p => ({ ...p, valor: Number(p.valor) })), ligacoes, recentes }
}
const CAMPOS = 'id,importacao_id,conta_id,data,descricao,valor,natureza,categoria_id,chave,par_id,nota,viagem_id,aguarda'
export const carregarViagem = async (id: string) => (await ok<Lancamento[]>(supa.from('gastos_lancamentos').select(CAMPOS).eq('viagem_id', id).order('data', { ascending: false }).order('id'))).map(l => ({ ...l, valor: Number(l.valor) }))
/** O ano inteiro e o dezembro anterior, para janeiro ter com o que comparar. */
export const carregarAno = (ano: number) => carregarDe(`${ano - 1}-12-01`, `${ano}-12-31`)
async function carregarDe(inicio: string, fim: string): Promise<Lancamento[]> {
  const tudo: Lancamento[] = []
  for (let de = 0; ; de += 1000) { // a API devolve no máximo 1000 por vez
    const parte = await ok<Lancamento[]>(supa.from('gastos_lancamentos').select(CAMPOS)
      .gte('data', inicio).lte('data', fim).order('data', { ascending: false }).order('id').range(de, de + 999))
    tudo.push(...parte.map(l => ({ ...l, valor: Number(l.valor) })))
    if (parte.length < 1000) return tudo
  }
}
/** Só o hash sai do aparelho: o número da conta não é guardado. */
export async function hashMarcas(marcas: string[]): Promise<string[]> {
  const { data } = await supa.auth.getSession()
  return Promise.all(marcas.map(async m => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${data.session?.user.id}|${m}`)))].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('')))
}
export const desfazerImportacao = (id: string) => ok(supa.rpc('gastos_desfazer_importacao', { p_id: id }))
export async function importar(conta: string, a: Arquivo, itens: Classificada[], marcas: string[]) {
  const n = await ok<{ novos: number; repetidos: number; ligados: number; desfazer: string | null }>(supa.rpc('gastos_importar', {
    p_conta: conta, p_referencia: a.referencia, p_formato: a.formato, p_inicio: a.inicio, p_fim: a.fim, p_marcas: marcas,
    p_itens: itens.map(i => ({ data: i.data, descricao: i.descricao, valor: (i.centavos / 100).toFixed(2), natureza: i.natureza, categoria_id: i.categoria_id, chave: i.chave, saque: !!i.saque, nota: i.nota ?? null })),
  }))
  if (a.saldos) await ok(supa.rpc('gastos_guardar_saldos', { p_conta: conta, p_referencia: a.referencia, p_saldos: a.saldos.map(s => ({ data: s.data, valor: (s.centavos / 100).toFixed(2), inicial: !!s.inicial })) }))
  return n
}
export const informarSaldo = (conta_id: string, data: string, valor: number) =>
  ok(supa.from('gastos_saldos').upsert({ conta_id, data, valor, fonte: 'manual', importacao_id: null }, { onConflict: 'user_id,conta_id,data' }))
export const salvarPrevisto = (p: Partial<Previsto>, id?: string) => id ? ok(supa.from('gastos_previstos').update(p).eq('id', id)) : ok(supa.from('gastos_previstos').insert(p))
export const salvarPrevistos = (p: Partial<Previsto>[]) => ok(supa.from('gastos_previstos').insert(p))
export const salvarManual = (l: { conta_id: string; data: string; descricao: string; valor: number; natureza: Natureza; categoria_id: string | null }) =>
  ok(supa.from('gastos_lancamentos').insert(l))
export const mudarManual = (id: string, l: Partial<Lancamento>) => ok(supa.from('gastos_lancamentos').update(l).eq('id', id))
export const apagarManual = (l: Lancamento) => ok(supa.from('gastos_lancamentos').delete().in('id', l.par_id ? [l.id, l.par_id] : [l.id]).is('chave', null))
export const registrarSaque = (conta: string, data: string, valor: number) => ok(supa.rpc('gastos_registrar_saque', { p_conta: conta, p_data: data, p_valor: valor }))
export const classificarNoBanco = (id: string, categoria: string | null, natureza: Natureza, padrao: string | null) =>
  ok<number>(supa.rpc('gastos_classificar', { p_id: id, p_categoria: categoria, p_natureza: natureza, p_padrao: padrao }))
export const definirLimite = (categoria_id: string, moeda: string, valor: number | null) => valor
  ? ok(supa.from('gastos_limites').upsert({ categoria_id, moeda, valor }, { onConflict: 'categoria_id,moeda' }))
  : ok(supa.from('gastos_limites').delete().eq('categoria_id', categoria_id).eq('moeda', moeda))
export const criarCategoria = (nome: string) => ok(supa.from('gastos_categorias').insert({ nome, ordem: 90 }))
export const criarConta = (nome: string, tipo: string, moeda: string, titular: string) => ok(supa.from('gastos_contas').insert({ nome, tipo, moeda, titular }))
// Só neste aparelho: o mesmo login serve a outros sistemas e eles continuam abertos.
export const sair = () => supa.auth.signOut({ scope: 'local' })

/** O servidor só repassa a leitura do Pluggy; as chaves ficam lá. */
async function noBanco<T>(body: object): Promise<T> {
  const { data, error } = await supa.functions.invoke('gastos-bancos', { body })
  if (!error) return data as T
  const r = (error as { context?: Response }).context
  const dito = r instanceof Response ? await r.json().catch(() => null) as { erro?: string } | null : null
  throw new ErroApp(dito?.erro ?? 'Não consegui falar com o servidor. Tente de novo.')
}
export interface ContaNoBanco { externa: string; tipo: 'conta' | 'cartao'; nome: string; final: string; moeda: string }
interface Situacao { banco: string | null; lido: string | null; vence: string | null; problema: string | null }
export const contasDoItem = (item: string) => noBanco<Situacao & { contas: ContaNoBanco[] }>({ acao: 'contas', item })
export const ligarBanco = (conta: string, item: string, externa: string, nome: string) => ok<string>(supa.rpc('gastos_ligar', { p_conta: conta, p_item: item, p_externa: externa, p_nome: nome }))
export const desligarBanco = (conta: string) => ok(supa.from('gastos_ligacoes').delete().eq('conta_id', conta))
export interface Sincronia extends Situacao { novos: number; ligados: number; antes: number; sumidos: number }
export async function sincronizar(base: Base, g: Ligacao): Promise<Sincronia> {
  const c = base.contas.find(x => x.id === g.conta_id)
  if (!c) throw new ErroApp('Conta não encontrada.')
  const cartao = c.tipo === 'cartao', desde = lerDesde(g.corte, hoje(), cartao), r = await noBanco<Situacao & { itens: DoBanco[]; saldo: number | null; tipo: string }>({ acao: 'lancamentos', item: g.item, externa: g.externa, desde: buscarDesde(desde, cartao) })
  if (r.tipo !== c.tipo) throw new ErroApp('Esta conta foi ligada ao tipo errado. Desligue e ligue de novo.')
  const temFatura = base.importacoes.some(i => base.contas.some(x => x.id === i.conta_id && x.tipo === 'cartao' && x.titular === c.titular && x.moeda === c.moeda)) || base.ligacoes.some(i => base.contas.some(x => x.id === i.conta_id && x.tipo === 'cartao' && x.titular === c.titular && x.moeda === c.moeda))
  const linhas = classificar(linhasDoBanco(r.itens, c, desde, hoje()), base.regras, base.categorias, c.titular, temFatura) as (Classificada & LinhaBanco)[]
  const n = await ok<{ novos: number; ligados: number; antes: number; sumidos: number }>(supa.rpc('gastos_sincronizar', { p_conta: c.id, p_desde: desde, p_itens: paraGravar(linhas), p_saldo: cartao ? null : r.saldo, p_dia: hoje() }))
  return { ...n, banco: r.banco, lido: r.lido, vence: r.vence, problema: r.problema }
}
