import { useState } from 'react'
import type { Base } from './lib/api'
import { assuntos, convertido, emReais, juntar, periodo, porMesAno, SEM, type Assunto, type PorMoeda } from './lib/assuntos'
import { blocos, escolha } from './lib/grupos'
import { diaBR, dinheiro, MESES } from './lib/dinheiro'
import type { Lancamento, Viagem as V } from './lib/tipos'
import { Folha, Icone } from './ui'

const quantos = (n: number) => `${n} ${n === 1 ? 'lançamento' : 'lançamentos'}`
const mesAno = (d: string) => `${MESES[+d.slice(5, 7) - 1]} de ${d.slice(0, 4)}`
const Mais = ({ fora }: { fora: PorMoeda[] }) => fora.length ? <p className="menor">Mais {fora.map(x => dinheiro(x.valor, x.moeda)).join(' e ')}, sem converter.</p> : null

/** Os lançamentos com o total de cada mês. Tocar em um abre para mudar a categoria. */
export function Lista({ ls, base, cotacoes, editar }: { ls: Lancamento[]; base: Base; cotacoes?: V['cotacoes']; editar: (l: Lancamento) => void }) {
  const [busca, setBusca] = useState(''), b = busca.trim().toLowerCase(), contas = new Map(base.contas.map(c => [c.id, c]))
  const vistos = b ? ls.filter(l => l.descricao.toLowerCase().includes(b)) : ls, soma = (x: Lancamento[]) => { const { reais, fora } = emReais(x, base.contas, cotacoes); return [...(reais || !fora.length ? [dinheiro(reais, 'BRL')] : []), ...fora.map(f => dinheiro(f.valor, f.moeda))].join(' + ') }
  return (
    <>
      {ls.length > 12 && <input type="search" aria-label="Buscar" placeholder="Buscar nestes gastos" value={busca} onChange={e => setBusca(e.target.value)} />}
      {b && <p className="menor" role="status">{vistos.length ? `${quantos(vistos.length)}, ${soma(vistos)}` : 'Nada encontrado.'}</p>}
      {porMesAno(vistos).map(m => (
        <div key={m.mes} className="dia"><h3 className="mes-soma"><span>{mesAno(m.mes)}</span><span className="num">{soma(m.ls)}</span></h3>
          <ul>{m.ls.map(l => { const c = contas.get(l.conta_id); return <li key={l.id}><button onClick={() => editar(l)}>
            <i className={`ponto ${c?.tipo}`} aria-hidden="true" />
            <span className="desc">{l.descricao}<small>{diaBR(l.data).slice(0, 5)}, {c?.nome}{l.aguarda ? ', provisório' : ''}</small></span>
            <span className={`num${l.valor > 0 ? ' entra' : ''}`}>{dinheiro(-l.valor, c?.moeda ?? 'BRL')}</span></button></li> })}</ul></div>
      ))}
    </>
  )
}

function Linhas({ itens, base, abrir }: { itens: Assunto[]; base: Base; abrir: (a: Assunto) => void }) {
  return (
    <ul className="assuntos">{itens.map(a => <li key={a.id}><button onClick={() => abrir(a)}>
      <span className="nome">{a.nome}<small>{quantos(a.ls.length)}</small></span>
      <span className="num">{dinheiro(a.reais, 'BRL')}{convertido(a, base.contas) && <small>aproximado</small>}{a.fora.map(x => <small key={x.moeda}>e {dinheiro(x.valor, x.moeda)}</small>)}</span>
      <Icone n="prox" /></button></li>)}</ul>
  )
}

/** Tudo o que já foi gasto, de qualquer mês, por categoria. Dentro de cada uma ficam as subcategorias e as viagens. */
export function Gastos({ ls, base, erro, tentar, abrirCategoria, abrirViagem }: { ls: Lancamento[] | null; base: Base; erro: string; tentar: () => void; abrirCategoria: (id: string) => void; abrirViagem: (v: V) => void }) {
  if (erro) return <p className="erro" role="alert">{erro} <button className="texto" onClick={tentar}>Tentar de novo</button></p>
  if (!ls) return <p className="vazio" role="status">Carregando…</p>
  if (!ls.length) return <p className="vazio">Nenhum gasto ainda. Toque em + para anotar um ou traga um extrato em Extratos.</p>
  const v = assuntos(ls, base), cats = blocos(v, base.categorias, juntar), abrir = (a: Assunto) => a.viagem ? abrirViagem(a.viagem) : abrirCategoria(a.id)
  const { reais, fora } = juntar(v)
  return (
    <>
      <section className="cartao total"><p>Tudo o que saiu desde {mesAno(periodo(ls)[0])}</p><strong>{dinheiro(reais, 'BRL')}</strong><Mais fora={fora} />
        <p className="menor">Pessoal e empresa juntos. Cada gasto aparece em um lugar só: o que é de uma viagem fica na viagem, e não na categoria.{v.some(a => convertido(a, base.contas)) ? ' O que foi pago em outra moeda na viagem está convertido para reais, então o total é aproximado.' : ''}</p></section>
      <section className="cartao"><h2>Categorias</h2><p className="menor">Toque em uma para ver as subcategorias.</p>
        {cats.map(b => b.itens.length === 1 && b.itens[0].nome === b.nome ? <Linhas key={b.id} itens={b.itens} base={base} abrir={abrir} /> : (
          <details key={b.id} className="bloco"><summary><span className="nome">{b.nome}<small>{b.itens.length} {b.itens.length === 1 ? 'subcategoria' : 'subcategorias'}</small></span>
            <span className="num">{dinheiro(b.reais, 'BRL')}{b.itens.some(a => convertido(a, base.contas)) && <small>aproximado</small>}{b.fora.map(x => <small key={x.moeda}>e {dinheiro(x.valor, x.moeda)}</small>)}</span><Icone n="prox" /></summary>
            <Linhas itens={b.itens} base={base} abrir={abrir} /></details>))}</section>
    </>
  )
}

/** Uma categoria ou subcategoria inteira, com todos os meses. */
export function Categoria({ id, gastos, base, erro, tentar, aoFechar, editar, abrirViagem }: { id: string; gastos: Lancamento[] | null; base: Base; erro: string; tentar: () => void; aoFechar: () => void; editar: (l: Lancamento) => void; abrirViagem: (v: V) => void }) {
  const alvo = escolha(id, base.categorias), nome = alvo?.nome ?? 'Sem categoria', ids = alvo?.ids ?? new Set([SEM])
  const partes = gastos ? assuntos(gastos, base).filter(x => !x.viagem && ids.has(x.id)) : [], dentro = new Set(partes.flatMap(p => p.ls.map(l => l.id)))
  const a = partes.length ? { ls: partes.length === 1 ? partes[0].ls : gastos!.filter(l => dentro.has(l.id)), ...juntar(partes) } : undefined
  const emViagem = base.viagens.map(v => ({ v, n: gastos?.filter(l => l.viagem_id === v.id && ids.has(l.categoria_id ?? SEM)).length ?? 0 })).filter(x => x.n)
  const dono = new Map(base.contas.map(c => [c.id, c.titular])), lados = (['pessoal', 'empresa'] as const).map(t => ({ t, ls: a?.ls.filter(l => dono.get(l.conta_id) === t) ?? [] })).filter(x => x.ls.length), [de, ate] = periodo(a?.ls ?? [])
  return (
    <Folha titulo={nome} aoFechar={aoFechar}>
      {erro && <p className="erro" role="alert">{erro} <button className="texto" onClick={tentar}>Tentar de novo</button></p>}
      {!gastos && !erro && <p className="vazio" role="status">Carregando…</p>}
      {gastos && !a && <p className="vazio">Nenhum gasto nesta categoria.</p>}
      {a && <>
        <div className="total"><p>{quantos(a.ls.length)}, {de === ate ? diaBR(de) : `de ${diaBR(de)} a ${diaBR(ate)}`}</p><strong>{dinheiro(a.reais, 'BRL')}</strong><Mais fora={a.fora} /></div>
        {lados.length > 1 && <ul className="lista-simples">{lados.map(x => <li key={x.t}><span>{x.t === 'pessoal' ? 'Pessoal' : 'Empresa'}</span><span>{dinheiro(emReais(x.ls, base.contas).reais, 'BRL')}</span></li>)}</ul>}
        {partes.length > 1 && <><h3>Subcategorias</h3><ul className="lista-simples">{partes.map(p => <li key={p.id}><span>{p.nome}</span><span>{dinheiro(p.reais, 'BRL')}{p.fora.map(x => ` e ${dinheiro(x.valor, x.moeda)}`).join('')}</span></li>)}</ul></>}
      </>}
      {emViagem.map(({ v, n }) => <button key={v.id} type="button" className="aparte" onClick={() => abrirViagem(v)}><span>Mais {quantos(n)} desta categoria {n === 1 ? 'está' : 'estão'} em Viagem {v.nome}</span><Icone n="prox" /></button>)}
      {a && <Lista ls={a.ls} base={base} editar={editar} />}
    </Folha>
  )
}
