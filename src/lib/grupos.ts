import type { Assunto, PorMoeda } from './assuntos'
import type { Categoria, Lancamento } from './tipos'

/** Na tela, "categoria" é este grupo e "subcategoria" é o que cada lançamento guarda. Regras, limites e palpites continuam na subcategoria. */
export interface Grupo { id: string; nome: string; subs: Categoria[] }
const MARCA = 'g:'
export const nomeGrupo = (c: Categoria) => c.grupo?.trim() || c.nome
/** Na ordem em que a primeira subcategoria aparece. Quem não tem grupo fica sozinha, com o próprio nome. */
export function grupos(categorias: Categoria[]): Grupo[] {
  const m = new Map<string, Categoria[]>()
  categorias.forEach(c => { const n = nomeGrupo(c), x = m.get(n); if (x) x.push(c); else m.set(n, [c]) })
  return [...m].map(([nome, subs]) => ({ id: MARCA + nome, nome, subs }))
}
/** Transporte dentro de Transporte não precisa aparecer duas vezes. */
export const temSubs = (g: Grupo) => g.subs.length > 1 || g.subs[0].nome !== g.nome
/** O que um id abre: uma categoria inteira ou uma subcategoria só. */
export function escolha(id: string, categorias: Categoria[]): { nome: string; ids: Set<string>; grupo: Grupo | null } | null {
  const grupo = grupos(categorias).find(g => g.id === id)
  if (grupo) return { nome: grupo.nome, ids: new Set(grupo.subs.map(s => s.id)), grupo }
  const c = categorias.find(x => x.id === id)
  return c ? { nome: c.nome, ids: new Set([c.id]), grupo: null } : null
}
/** De qual grupo é um lançamento; sem categoria, nenhum. */
export function grupoDe(categorias: Categoria[]): (l: Pick<Lancamento, 'categoria_id'>) => string | null {
  const m = new Map(grupos(categorias).flatMap(g => g.subs.map(s => [s.id, g.id] as const)))
  return l => m.get(l.categoria_id ?? '') ?? null
}

export interface Bloco { id: string; nome: string; itens: Assunto[]; reais: number; fora: PorMoeda[] }
/** Junta a lista de assuntos em grupos. A viagem entra no grupo da subcategoria Viagem, e a soma dos blocos é a soma da lista. */
export function blocos(v: Assunto[], categorias: Categoria[], juntar: (x: Assunto[]) => { reais: number; fora: PorMoeda[] }): Bloco[] {
  const gs = grupos(categorias), dasViagens = gs.find(g => g.subs.some(s => s.nome === 'Viagem')), m = new Map<string, { nome: string; itens: Assunto[] }>()
  v.forEach(a => {
    const g = a.viagem ? dasViagens : gs.find(x => x.subs.some(s => s.id === a.id)), id = g?.id ?? a.id, x = m.get(id)
    if (x) x.itens.push(a); else m.set(id, { nome: g?.nome ?? a.nome, itens: [a] })
  })
  return [...m].map(([id, x]) => ({ id, nome: x.nome, itens: x.itens.sort((a, b) => b.reais - a.reais), ...juntar(x.itens) })).sort((a, b) => b.reais - a.reais)
}
