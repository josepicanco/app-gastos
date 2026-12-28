// Só lê: pega contas e lançamentos no Pluggy e devolve ao app o mínimo. Quem grava é o app, com o login do dono.
// As chaves do Pluggy vivem nos segredos do servidor e nunca saem daqui, nem em mensagem de erro.
export interface Ambiente { id?: string; segredo?: string; supabase: string }
const API = 'https://api.pluggy.ai', UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ORIGENS = ['https://josepicanco.github.io', 'http://localhost:5173']
class Aviso extends Error { constructor(m: string, readonly status = 400) { super(m) } }
// deno-lint-ignore no-explicit-any
type Json = any

export async function tratar(req: Request, amb: Ambiente, buscar: typeof fetch): Promise<Response> {
  const origem = req.headers.get('origin') ?? ''
  const cab = { 'Access-Control-Allow-Origin': ORIGENS.includes(origem) ? origem : ORIGENS[0], 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST', Vary: 'Origin', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  const responder = (corpo: Json, status = 200) => new Response(JSON.stringify(corpo), { status, headers: cab })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cab })
  try {
    if (req.method !== 'POST') throw new Aviso('Pedido inválido.', 405)
    await soQuemTemAcesso(req, amb, buscar)
    const p: Json = await req.json().catch(() => null)
    if (!amb.id || !amb.segredo) throw new Aviso('As chaves do Pluggy ainda não foram guardadas no servidor.', 409)
    if (p?.acao === 'contas' && UUID.test(p.item)) return responder(await contas(p.item, amb, buscar))
    if (p?.acao === 'lancamentos' && UUID.test(p.item) && UUID.test(p.externa) && /^\d{4}-\d\d-\d\d$/.test(p.desde)) return responder(await lancamentos(p.item, p.externa, p.desde, amb, buscar))
    throw new Aviso('Código da ligação inválido.')
  } catch (e) {
    return e instanceof Aviso ? responder({ erro: e.message }, e.status) : responder({ erro: 'Não consegui falar com o Pluggy. Tente de novo mais tarde.' }, 502)
  }
}

/** O login serve a outros sistemas: só passa quem tem acesso ao app de gastos, conferido pelas próprias regras do banco. */
async function soQuemTemAcesso(req: Request, amb: Ambiente, buscar: typeof fetch) {
  const autorizacao = req.headers.get('authorization') ?? '', apikey = req.headers.get('apikey') ?? ''
  const r = await buscar(`${amb.supabase}/rest/v1/gastos_contas?select=id&limit=1`, { headers: { Authorization: autorizacao, apikey } })
  const achou: Json = r.ok ? await r.json() : null
  if (!Array.isArray(achou) || !achou.length) throw new Aviso('Este login não tem acesso ao app de gastos.', 403)
}

async function entrar(amb: Ambiente, buscar: typeof fetch) {
  const r = await buscar(`${API}/auth`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: amb.id, clientSecret: amb.segredo }) })
  if (r.status === 401 || r.status === 403 || r.status === 400) throw new Aviso('O Pluggy não aceitou as chaves guardadas. Confira se foram copiadas inteiras.', 409)
  if (!r.ok) throw new Error()
  const { apiKey } = await r.json()
  return async (caminho: string): Promise<Json> => {
    const x = await buscar(API + caminho, { headers: { 'X-API-KEY': apiKey } })
    if (x.status === 404 || x.status === 403) throw new Aviso('O Pluggy não achou esta ligação. Confira o código e se ela está liberada em Acesso via API.', 404)
    if (x.status === 429) throw new Aviso('O Pluggy pediu para esperar um pouco. Tente de novo em alguns minutos.', 429)
    if (!x.ok) throw new Error()
    return x.json()
  }
}

const situacao = (i: Json) => ({ banco: i.connector?.name ?? null, lido: i.lastUpdatedAt ?? null, vence: i.consentExpiresAt ?? null, problema: i.status === 'LOGIN_ERROR' || i.status === 'OUTDATED' || i.status === 'WAITING_USER_INPUT' ? i.status : null })

async function contas(item: string, amb: Ambiente, buscar: typeof fetch) {
  const ler = await entrar(amb, buscar), [i, c] = [await ler(`/items/${item}`), await ler(`/accounts?itemId=${item}`)]
  // do número, só o final, para você reconhecer qual é
  return { ...situacao(i), contas: (c.results ?? []).map((a: Json) => ({ externa: a.id, tipo: a.type === 'CREDIT' ? 'cartao' : 'conta', nome: String(a.marketingName || a.name || 'Conta').slice(0, 60), final: String(a.number ?? '').replace(/\D/g, '').slice(-4), moeda: a.currencyCode ?? 'BRL' })) }
}

async function lancamentos(item: string, externa: string, desde: string, amb: Ambiente, buscar: typeof fetch) {
  const ler = await entrar(amb, buscar), i = await ler(`/items/${item}`), c = await ler(`/accounts/${externa}`)
  if (c.itemId && c.itemId !== item) throw new Aviso('Esta conta não é desta ligação.')
  const itens: Json[] = []
  // no máximo 20 páginas de 500; se houver mais, é melhor parar do que gravar pela metade
  for (let caminho: string | null = `?accountId=${externa}&dateFrom=${desde}`, n = 0; caminho; n++) {
    if (n === 20) throw new Aviso('O banco mandou lançamentos demais de uma vez.')
    const p: Json = await ler(`/v2/transactions${caminho}`)
    itens.push(...(p.results ?? [])); caminho = p.next || null
  }
  return {
    ...situacao(i), tipo: c.type === 'CREDIT' ? 'cartao' : 'conta', moeda: c.currencyCode ?? 'BRL', saldo: typeof c.balance === 'number' ? c.balance : null,
    // sem CPF, CNPJ, agência ou conta de ninguém
    itens: itens.map(t => ({
      id: t.id, data: t.date, texto: t.descriptionRaw || t.description || '', valor: t.amount, valorNaConta: t.amountInAccountCurrency ?? null, moeda: t.currencyCode ?? null, sentido: t.type, pendente: t.status === 'PENDING', operacao: t.operationType ?? null,
      quem: (t.type === 'CREDIT' ? t.paymentData?.payer?.name : t.paymentData?.receiver?.name) ?? null, loja: t.merchant?.name ?? null,
      parcela: t.creditCardMetadata?.installmentNumber ?? null, parcelas: t.creditCardMetadata?.totalInstallments ?? null, compra: t.creditCardMetadata?.purchaseDate ?? null, faturada: !!t.creditCardMetadata?.billId,
    })),
  }
}
