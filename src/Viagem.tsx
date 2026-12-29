import { useEffect, useState } from 'react'
import type { Base } from './lib/api'
import { emReais, porMoeda } from './lib/assuntos'
import { diaBR, dinheiro } from './lib/dinheiro'
import type { Lancamento, Viagem as V } from './lib/tipos'
import { Lista } from './Gastos'
import { Folha } from './ui'

export function Viagem({ v, base, aoFechar, editar, carregar }: { v: V; base: Base; aoFechar: () => void; editar: (l: Lancamento) => void; carregar: (id: string) => Promise<Lancamento[]> }) {
  const [ls, setLs] = useState<Lancamento[] | null>(null), [erro, setErro] = useState('')
  useEffect(() => { carregar(v.id).then(setLs, e => setErro((e as Error).message)) }, [v.id, carregar])
  const gastos = ls?.filter(l => l.natureza === 'gasto') ?? [], total = emReais(gastos, base.contas, v.cotacoes), moedas = porMoeda(gastos, base.contas)
  const cats = [...base.categorias.map(c => ({ nome: c.nome, ls: gastos.filter(l => l.categoria_id === c.id) })), { nome: 'Sem categoria', ls: gastos.filter(l => !l.categoria_id) }].map(c => ({ nome: c.nome, v: emReais(c.ls, base.contas, v.cotacoes).reais })).filter(c => c.v !== 0).sort((a, b) => b.v - a.v)
  return (
    <Folha titulo={`Viagem ${v.nome}`} aoFechar={aoFechar}>
      <p className="menor">{diaBR(v.inicio)} a {diaBR(v.fim)}</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {!ls && !erro && <p className="vazio" role="status">Carregando…</p>}
      {ls && <>
        <div className="total"><p>Total até agora em reais, {gastos.length} {gastos.length === 1 ? 'lançamento' : 'lançamentos'}</p><strong>{dinheiro(total.reais, 'BRL')}</strong></div>
        <ul className="lista-simples">{moedas.map(x => <li key={x.moeda}><span>Pago em {x.moeda === 'BRL' ? 'reais' : x.moeda === 'ARS' ? 'pesos' : x.moeda === 'USD' ? 'dólares' : 'pesos uruguaios'}</span><span>{dinheiro(x.valor, x.moeda)}</span></li>)}</ul>
        {moedas.some(x => x.moeda !== 'BRL') && <small>O que foi pago em outra moeda está convertido pela média das suas recargas, então o total é aproximado.{total.fora.length ? ` Falta converter ${total.fora.map(x => dinheiro(x.valor, x.moeda)).join(' e ')}.` : ''}</small>}
        {v.nota && <p className="aviso-viagem">{v.nota}</p>}
        <h3>Por categoria</h3>
        <ul className="lista-simples">{cats.map(c => <li key={c.nome}><span>{c.nome}</span><span>{dinheiro(c.v, 'BRL')}</span></li>)}</ul>
        <h3>Lançamentos</h3>
        <Lista ls={gastos} base={base} cotacoes={v.cotacoes} editar={editar} />
      </>}
    </Folha>
  )
}
