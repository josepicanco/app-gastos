import { useState } from 'react'
import { acumulado, de, estados, type Estado } from './lib/analise'
import { dinheiro, hoje, MESES, p2 } from './lib/dinheiro'
import { escolha } from './lib/grupos'
import type { Lancamento, Moeda } from './lib/tipos'
import { Legenda, Ritmo } from './Graficos'
import { CartaoViagem, Entradas, Falta, Placar, PorCategoria, PorConta, type Vista } from './partes'
import { Aviso } from './Previsao'
import { Tenho } from './Saldos'
import { Opcoes } from './ui'

/** Quanto já se gastou até cada dia, contra o mês anterior no mesmo dia. */
function RitmoDoMes({ gastos, antes, ano, mes, moeda, estado, estadoAntes, ultimo }: { gastos: Lancamento[]; antes: Lancamento[] | null; ano: number; mes: number; moeda: Moeda; estado: Estado; estadoAntes: Estado; ultimo: number }) {
  const n = (m: number) => new Date(Date.UTC(ano, m, 0)).getUTCDate(), dias = n(mes), nome = MESES[mes - 1], passado = MESES[(mes + 10) % 12]
  const ate = estado === 'completo' ? dias : Math.max(1, ultimo), a = acumulado(gastos, ate), b = antes?.length ? acumulado(antes, n(mes - 1)) : null
  const dif = b ? Math.round((a[ate - 1] - b[Math.min(ate, b.length) - 1]) * 100) / 100 : 0
  return (
    <section className="cartao"><h2>Ritmo do mês</h2>
      {b && <p><b>{estado === 'completo' ? 'No mês inteiro' : `Até o dia ${ate}`}, {dif === 0 ? `o mesmo que em ${passado}` : `${dinheiro(Math.abs(dif), moeda, true)} ${dif > 0 ? 'a mais' : 'a menos'} que em ${passado}`}.</b>
        {(estado !== 'completo' || estadoAntes === 'parcial') && <span className="menor"> O extrato de {estado !== 'completo' ? nome : passado} ainda não está completo.</span>}</p>}
      <Legenda itens={[{ nome, cor: 'traco-atual' }, ...(b ? [{ nome: passado, cor: 'traco-antes' }] : [])]} />
      <Ritmo titulo={`Gasto acumulado em ${nome}${b ? `, comparado com ${passado}` : ''}`} atual={a} antes={b} dias={Math.max(dias, b?.length ?? 0)} moeda={moeda} nomes={[nome, passado]} />
    </section>
  )
}

export function Mes({ todos, ls, base, moeda, ano, mes, lado, ano12, antes, editar, abrirViagem, abrirCategoria, aoMudar, verPrevisao }: Vista & { verPrevisao: () => void; mes: number; editar: (l: Lancamento) => void; aoMudar: () => Promise<void> }) {
  const [filtro, setFiltro] = useState<string | null>(null), [ver, setVer] = useState<'saidas' | 'entradas' | 'tudo'>('saidas'), [busca, setBusca] = useState('')
  const contas = new Map(base.contas.map(c => [c.id, c])), cats = new Map(base.categorias.map(c => [c.id, c.nome]))
  const gastos = de(ls, 'gasto'), alvo = filtro ? escolha(filtro, base.categorias) : null, b = busca.trim().toLowerCase(), ym = `${ano}-${p2(mes)}`
  const passa = (l: Lancamento) => ver === 'tudo' || (ver === 'saidas' ? l.natureza === 'gasto' || (l.natureza === 'repasse' && l.valor < 0 && lado !== 'tudo') : l.natureza === 'receita' || (l.natureza === 'repasse' && l.valor > 0 && lado !== 'tudo'))
  const lista = (filtro ? gastos : ls.filter(passa)).filter(l => (!filtro || alvo?.ids.has(l.categoria_id ?? '')) && (!b || l.descricao.toLowerCase().includes(b)))
  const dias = [...new Set(lista.map(l => l.data))]
  const rotulo = (l: Lancamento) => l.natureza === 'gasto' ? cats.get(l.categoria_id ?? '') ?? 'Sem categoria' : l.natureza === 'receita' ? 'Entrada' : l.natureza === 'repasse' ? (l.valor < 0) === (contas.get(l.conta_id)?.titular === 'empresa') ? 'Da empresa para você' : 'De você para a empresa' : 'Não conta'
  const minhas = base.contas.filter(c => c.moeda === moeda && c.tipo !== 'dinheiro' && (lado === 'tudo' || c.titular === lado)), est = estados(minhas, base.importacoes, ano, hoje()), agora = ym === hoje().slice(0, 7)
  const passado = mes > 1 ? de(ano12.filter(l => +l.data.slice(5, 7) === mes - 1), 'gasto') : antes.length ? de(antes, 'gasto') : null
  return (
    <div className="grade-mes">
      <div className="pilha">
        {agora && <Aviso {...{ base, lado }} abrir={verPrevisao} />}
        <section className="cartao total">
          <Placar titulo={`Entrou menos saiu em ${MESES[mes - 1]}${agora ? ', até agora' : ''}`} {...{ ls: todos, base, moeda, lado }} />
          <Falta {...{ base, moeda, ano, mes, lado }} />
        </section>
        {agora && <Tenho {...{ base, lado, aoMudar }} />}
        {gastos.length > 0 && <RitmoDoMes {...{ gastos, antes: passado, ano, mes, moeda }} estado={est[mes - 1]} estadoAntes={mes > 1 ? est[mes - 2] : estados(minhas, base.importacoes, ano - 1, hoje())[11]} ultimo={Math.max(...ls.map(l => +l.data.slice(8)))} />}
        {lado !== 'empresa' && base.viagens.filter(v => v.inicio.slice(0, 7) <= ym && v.fim.slice(0, 7) >= ym).map(v => <CartaoViagem key={v.id} v={v} abrir={abrirViagem} />)}
        {gastos.length > 0 && <section className="cartao"><h2>Saídas por categoria</h2><PorCategoria {...{ gastos, base: lado === 'empresa' ? { ...base, limites: [] } : base, moeda, filtro }} meses={1} filtrar={setFiltro} /></section>}
        <PorConta {...{ ls, base, moeda }} />
        <Entradas {...{ ls, moeda }} />
      </div>
      <section className="cartao">
        <div className="cab"><h2>{alvo ? alvo.nome : 'Lançamentos'}</h2>{filtro && <button className="texto" onClick={() => setFiltro(null)}>Ver todas</button>}</div>
        {filtro && <button onClick={() => abrirCategoria(filtro)}>Ver os gastos de todos os meses</button>}
        {!filtro && <Opcoes rotulo="Mostrar" valor={ver} mudar={setVer} itens={[['saidas', 'Saídas'], ['entradas', 'Entradas'], ['tudo', 'Tudo']]} />}
        {ls.length > 12 && <input type="search" aria-label="Buscar" placeholder="Buscar" value={busca} onChange={e => setBusca(e.target.value)} />}
        {!lista.length && <p className="vazio">{ls.length ? 'Nada encontrado.' : 'Nenhum lançamento neste mês. Toque em + para anotar um gasto ou traga um extrato em Extratos.'}</p>}
        {dias.map(d => (
          <div key={d} className="dia"><h3>{Number(d.slice(8))} de {MESES[+d.slice(5, 7) - 1]}</h3>
            <ul>{lista.filter(l => l.data === d).map(l => {
              const c = contas.get(l.conta_id)
              return <li key={l.id}><button onClick={() => editar(l)}>
                <i className={`ponto ${c?.tipo}`} aria-hidden="true" />
                <span className="desc">{l.descricao}<small>{rotulo(l)}, {c?.nome}{l.aguarda ? ', provisório' : ''}</small></span>
                <span className={`num ${l.natureza}${l.valor > 0 ? ' entra' : ''}`}>{l.valor > 0 ? '+' : ''}{dinheiro(l.valor, moeda)}</span>
              </button></li>
            })}</ul></div>
        ))}
      </section>
    </div>
  )
}
