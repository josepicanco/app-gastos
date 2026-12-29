import type { Base } from './lib/api'
import { resumo, soma, type Lado } from './lib/analise'
import { cobertura } from './lib/cobertura'
import { dinheiro, hoje } from './lib/dinheiro'
import type { Lancamento, Moeda, Viagem as V } from './lib/tipos'

export interface Vista { todos: Lancamento[]; ls: Lancamento[]; ano12: Lancamento[]; antes: Lancamento[]; base: Base; moeda: Moeda; ano: number; lado: Lado; abrirViagem: (v: V) => void; abrirCategoria: (id: string) => void }

/** O que entrou menos o que saiu no período. Não é o saldo da conta: compra no cartão conta aqui antes de ser paga. */
export function Placar({ titulo, ls, base, moeda, lado }: { titulo: string; ls: Lancamento[]; base: Base; moeda: Moeda; lado: Lado }) {
  const r = resumo(ls, base.contas, lado), outro = lado === 'pessoal' ? 'empresa' : 'pessoal'
  return (
    <>
      <p>{titulo}</p><strong className={r.sobrou < 0 ? 'perigo' : ''}>{dinheiro(r.sobrou, moeda)}</strong>
      <dl className="placar">
        <div><dt>Entrou</dt><dd className="mais">{dinheiro(r.entrou, moeda, true)}</dd></div>
        <div><dt>Saiu</dt><dd>{dinheiro(r.saiu, moeda, true)}</dd></div>
      </dl>
      {r.veio > 0 && <p className="menor">No que entrou, {dinheiro(r.veio, moeda, true)} {outro === 'empresa' ? 'vieram da empresa' : 'vieram de você'}.</p>}
      {r.foi > 0 && <p className="menor">No que saiu, {dinheiro(r.foi, moeda, true)} {outro === 'empresa' ? 'foram para a empresa' : 'foram para você'}.</p>}
    </>
  )
}

export function PorConta({ ls, base, moeda }: { ls: Lancamento[]; base: Base; moeda: Moeda }) {
  const v = base.contas.map(c => { const x = ls.filter(l => l.conta_id === c.id && l.natureza !== 'transferencia'); return { c, saiu: -soma(x.filter(l => l.natureza === 'gasto' || l.valor < 0)), entrou: soma(x.filter(l => l.natureza !== 'gasto' && l.valor > 0)) } }).filter(x => x.saiu || x.entrou)
  return v.length ? (
    <section className="cartao"><h2>Por conta e cartão</h2>
      <ul className="lista-simples contas">{v.map(({ c, saiu, entrou }) => <li key={c.id}><span><i className={`ponto ${c.tipo}`} aria-hidden="true" />{c.nome}</span><span>{entrou !== 0 && <b className="mais">+{dinheiro(entrou, moeda, true)}</b>}{saiu !== 0 && <b>{dinheiro(-saiu, moeda, true)}</b>}</span></li>)}</ul>
    </section>
  ) : null
}

/** De quem veio o dinheiro, do maior para o menor. */
export function Entradas({ ls, moeda }: { ls: Lancamento[]; moeda: Moeda }) {
  const m = new Map<string, number>()
  ls.filter(l => l.natureza === 'receita').forEach(l => { const n = l.descricao.replace(/^(Pix|Transferência) de /, ''), k = n.toLowerCase(); const chave = [...m.keys()].find(x => x.toLowerCase() === k) ?? n; m.set(chave, (m.get(chave) ?? 0) + Math.round(l.valor * 100)) })
  const v = [...m].sort((a, b) => b[1] - a[1])
  return v.length ? <section className="cartao"><h2>De onde veio</h2><ul className="lista-simples">{v.slice(0, 12).map(([n, x]) => <li key={n}><span>{n}</span><span>{dinheiro(x / 100, moeda)}</span></li>)}</ul></section> : null
}

export const CartaoViagem = ({ v, abrir }: { v: V; abrir: (v: V) => void }) => <button className="cartao viagem" onClick={() => abrir(v)}><span>Viagem {v.nome}</span><span className="texto">Ver total</span></button>

export function PorCategoria({ gastos, base, moeda, meses, filtro, filtrar }: { gastos: Lancamento[]; base: Base; moeda: Moeda; meses: number; filtro?: string | null; filtrar?: (id: string | null) => void }) {
  const linhas = [...base.categorias.map(c => ({ id: c.id as string | null, nome: c.nome })), { id: null, nome: 'Sem categoria' }]
    .map(c => ({ ...c, v: -soma(gastos.filter(l => l.categoria_id === c.id)), lim: Number(base.limites.find(l => l.categoria_id === c.id && l.moeda === moeda)?.valor ?? 0) * meses }))
    .filter(c => c.v !== 0 || c.lim).sort((a, b) => b.v - a.v)
  const maior = Math.max(1, ...linhas.map(l => l.v))
  return (
    <ul className="categorias">{linhas.map(c => {
      const passou = c.lim > 0 && c.v > c.lim
      const corpo = <>
        <span className="nome">{c.nome}</span><span className="num">{dinheiro(c.v, moeda)}</span>
        <span className="barra" aria-hidden="true"><i className={passou ? 'passou' : ''} style={{ width: `${Math.min(100, Math.max(0, c.v / (c.lim || maior) * 100))}%` }} /></span>
        {c.lim > 0 && <span className={`aviso${passou ? ' passou' : ''}`}>{passou ? `Passou ${dinheiro(c.v - c.lim, moeda)} do limite de ${dinheiro(c.lim, moeda, true)}` : `Restam ${dinheiro(c.lim - c.v, moeda)} de ${dinheiro(c.lim, moeda, true)}`}</span>}
      </>
      return <li key={c.id ?? '-'}>{filtrar && c.id ? <button aria-pressed={filtro === c.id} onClick={() => filtrar(filtro === c.id ? null : c.id)}>{corpo}</button> : <div>{corpo}</div>}</li>
    })}</ul>
  )
}

export function Falta({ base, moeda, ano, mes, lado }: { base: Base; moeda: Moeda; ano: number; mes?: number; lado: Lado }) {
  const nomes = base.contas.filter(c => c.moeda === moeda && c.tipo !== 'dinheiro' && (lado === 'tudo' || c.titular === lado)).flatMap(c => {
    const s = cobertura(base.importacoes.filter(i => i.conta_id === c.id), ano, hoje())
    return (mes ? s[mes - 1] === 'falta' : s.includes('falta')) ? [c.nome] : []
  })
  return nomes.length ? <p className="menor falta-aviso">Ainda falta extrato de {nomes.join(', ').replace(/, ([^,]*)$/, ' e $1')} {mes ? 'deste mês' : 'em alguns meses'}, então os valores podem mudar.</p> : null
}
