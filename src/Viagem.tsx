import { useEffect, useState } from 'react'
import { carregarViagem, type Base } from './lib/api'
import { diaBR, dinheiro } from './lib/dinheiro'
import type { Lancamento, Moeda, Viagem as V } from './lib/tipos'
import { Folha } from './ui'

const soma = (ls: Lancamento[]) => ls.reduce((s, l) => s + Math.round(l.valor * 100), 0) / 100

export function Viagem({ v, base, aoFechar, editar }: { v: V; base: Base; aoFechar: () => void; editar: (l: Lancamento) => void }) {
  const [ls, setLs] = useState<Lancamento[] | null>(null), [erro, setErro] = useState('')
  useEffect(() => { carregarViagem(v.id).then(setLs, e => setErro((e as Error).message)) }, [v.id])
  const moedaDe = new Map(base.contas.map(c => [c.id, c.moeda])), gastos = ls?.filter(l => l.natureza === 'gasto') ?? []
  const emReais = (l: Lancamento) => { const m = moedaDe.get(l.conta_id) ?? 'BRL'; return -l.valor * (m === 'BRL' ? 1 : v.cotacoes[m] ?? 0) }
  const total = gastos.reduce((s, l) => s + emReais(l), 0)
  const moedas = ([...new Set(gastos.map(l => moedaDe.get(l.conta_id)))] as Moeda[]).map(m => ({ m, v: -soma(gastos.filter(l => moedaDe.get(l.conta_id) === m)) }))
  const cats = base.categorias.map(c => ({ nome: c.nome, v: gastos.filter(l => l.categoria_id === c.id).reduce((s, l) => s + emReais(l), 0) })).filter(c => c.v > 0).sort((a, b) => b.v - a.v)
  return (
    <Folha titulo={v.nome} aoFechar={aoFechar}>
      <p className="menor">{diaBR(v.inicio)} a {diaBR(v.fim)}</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {!ls && !erro && <p className="vazio" role="status">Carregando…</p>}
      {ls && <>
        <div className="total"><p>Total até agora, em reais</p><strong>{dinheiro(total, 'BRL')}</strong></div>
        <ul className="lista-simples">{moedas.map(x => <li key={x.m}><span>Pago em {x.m === 'BRL' ? 'reais' : x.m === 'ARS' ? 'pesos' : x.m === 'USD' ? 'dólares' : 'pesos uruguaios'}</span><span>{dinheiro(x.v, x.m)}</span></li>)}</ul>
        {moedas.some(x => x.m !== 'BRL') && <small>O que foi pago em outra moeda está convertido pela média das suas recargas, então o total é aproximado.</small>}
        {v.nota && <p className="aviso-viagem">{v.nota}</p>}
        <h3>Por categoria</h3>
        <ul className="lista-simples">{cats.map(c => <li key={c.nome}><span>{c.nome}</span><span>{dinheiro(c.v, 'BRL')}</span></li>)}</ul>
        <h3>Lançamentos</h3>
        <ul className="dia">{gastos.map(l => <li key={l.id}><button onClick={() => editar(l)}><span className="desc">{l.descricao}<small>{diaBR(l.data)}{l.aguarda ? ', provisório' : ''}</small></span><span className="num">{dinheiro(-l.valor, moedaDe.get(l.conta_id) ?? 'BRL')}</span></button></li>)}</ul>
      </>}
    </Folha>
  )
}
