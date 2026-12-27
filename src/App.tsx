import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { carregarAno, carregarBase, sair, supa, type Base } from './lib/api'
import { cobertura } from './lib/cobertura'
import { dinheiro, hoje, MESES, NOME_MOEDA, p2 } from './lib/dinheiro'
import type { Lancamento, Moeda, Titular, Viagem as V } from './lib/tipos'
import { Ajustes } from './Ajustes'
import { Entrar } from './Entrar'
import { Importar } from './Importar'
import { Editar, Lancar } from './Lancar'
import { Icone, Opcoes } from './ui'
import { Viagem } from './Viagem'

type Aba = 'mes' | 'ano' | 'arquivo' | 'ajustes'
type Lado = Titular | 'tudo'
const PRIMEIRO_ANO = 2026
const LADOS: [Lado, string][] = [['pessoal', 'Pessoal'], ['empresa', 'Empresa'], ['tudo', 'Tudo']]
const soma = (ls: Lancamento[]) => ls.reduce((s, l) => s + Math.round(l.valor * 100), 0) / 100
const de = (ls: Lancamento[], n: Lancamento['natureza']) => ls.filter(l => l.natureza === n)

/** Entrou, saiu e o que passou entre pessoal e empresa. O repasse aparece nos dois extratos: vale o lado mais completo. */
function resumo(ls: Lancamento[], base: Base, lado: Lado) {
  const dono = new Map(base.contas.map(c => [c.id, c.titular])), rep = de(ls, 'repasse')
  const passou = (t: Titular, sinal: number) => Math.abs(soma(rep.filter(l => dono.get(l.conta_id) === t && l.valor * sinal > 0)))
  const paraPessoal = Math.max(passou('empresa', -1), passou('pessoal', 1)), paraEmpresa = Math.max(passou('pessoal', -1), passou('empresa', 1))
  const meus = lado === 'tudo' ? ls : ls.filter(l => dono.get(l.conta_id) === lado), entradas = soma(de(meus, 'receita')), saidas = -soma(de(meus, 'gasto'))
  const veio = lado === 'pessoal' ? paraPessoal : lado === 'empresa' ? paraEmpresa : 0, foi = lado === 'pessoal' ? paraEmpresa : lado === 'empresa' ? paraPessoal : 0
  return { entradas, saidas, veio, foi, entrou: entradas + veio, saiu: saidas + foi, saldo: entradas + veio - saidas - foi }
}

function Placar({ titulo, ls, base, moeda, lado }: { titulo: string; ls: Lancamento[]; base: Base; moeda: Moeda; lado: Lado }) {
  const r = resumo(ls, base, lado), outro = lado === 'pessoal' ? 'empresa' : 'pessoal'
  return (
    <>
      <p>{titulo}</p><strong className={r.saldo < 0 ? 'perigo' : ''}>{dinheiro(r.saldo, moeda)}</strong>
      <dl className="placar">
        <div><dt>Entrou</dt><dd className="mais">{dinheiro(r.entrou, moeda, true)}</dd></div>
        <div><dt>Saiu</dt><dd>{dinheiro(r.saiu, moeda, true)}</dd></div>
      </dl>
      {r.veio > 0 && <p className="menor">No que entrou, {dinheiro(r.veio, moeda, true)} {outro === 'empresa' ? 'vieram da empresa' : 'vieram de você'}.</p>}
      {r.foi > 0 && <p className="menor">No que saiu, {dinheiro(r.foi, moeda, true)} {outro === 'empresa' ? 'foram para a empresa' : 'foram para você'}.</p>}
    </>
  )
}

function PorConta({ ls, base, moeda }: { ls: Lancamento[]; base: Base; moeda: Moeda }) {
  const v = base.contas.map(c => { const x = ls.filter(l => l.conta_id === c.id && l.natureza !== 'transferencia'); return { c, saiu: -soma(x.filter(l => l.natureza === 'gasto' || l.valor < 0)), entrou: soma(x.filter(l => l.natureza !== 'gasto' && l.valor > 0)) } }).filter(x => x.saiu || x.entrou)
  return v.length ? (
    <section className="cartao"><h2>Por conta e cartão</h2>
      <ul className="lista-simples contas">{v.map(({ c, saiu, entrou }) => <li key={c.id}><span><i className={`ponto ${c.tipo}`} aria-hidden="true" />{c.nome}</span><span>{entrou !== 0 && <b className="mais">+{dinheiro(entrou, moeda, true)}</b>}{saiu !== 0 && <b>{dinheiro(-saiu, moeda, true)}</b>}</span></li>)}</ul>
    </section>
  ) : null
}

/** De quem veio o dinheiro, do maior para o menor. */
function Entradas({ ls, moeda }: { ls: Lancamento[]; moeda: Moeda }) {
  const m = new Map<string, number>()
  ls.filter(l => l.natureza === 'receita').forEach(l => { const n = l.descricao.replace(/^(Pix|Transferência) de /, ''), k = n.toLowerCase(); const chave = [...m.keys()].find(x => x.toLowerCase() === k) ?? n; m.set(chave, (m.get(chave) ?? 0) + Math.round(l.valor * 100)) })
  const v = [...m].sort((a, b) => b[1] - a[1])
  return v.length ? <section className="cartao"><h2>De onde veio</h2><ul className="lista-simples">{v.slice(0, 12).map(([n, x]) => <li key={n}><span>{n}</span><span>{dinheiro(x / 100, moeda)}</span></li>)}</ul></section> : null
}

const CartaoViagem = ({ v, abrir }: { v: V; abrir: (v: V) => void }) => <button className="cartao viagem" onClick={() => abrir(v)}><span>Viagem {v.nome}</span><span className="texto">Ver total</span></button>

function PorCategoria({ gastos, base, moeda, meses, filtro, filtrar }: { gastos: Lancamento[]; base: Base; moeda: Moeda; meses: number; filtro?: string | null; filtrar?: (id: string | null) => void }) {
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

function Falta({ base, moeda, ano, mes, lado }: { base: Base; moeda: Moeda; ano: number; mes?: number; lado: Lado }) {
  const nomes = base.contas.filter(c => c.moeda === moeda && c.tipo !== 'dinheiro' && (lado === 'tudo' || c.titular === lado)).flatMap(c => {
    const s = cobertura(base.importacoes.filter(i => i.conta_id === c.id), ano, hoje())
    return (mes ? s[mes - 1] === 'falta' : s.includes('falta')) ? [c.nome] : []
  })
  return nomes.length ? <p className="menor falta-aviso">Ainda falta extrato de {nomes.join(', ').replace(/, ([^,]*)$/, ' e $1')} {mes ? 'deste mês' : 'em alguns meses'}, então os valores podem mudar.</p> : null
}

interface Vista { todos: Lancamento[]; ls: Lancamento[]; base: Base; moeda: Moeda; ano: number; lado: Lado; abrirViagem: (v: V) => void }

function Mes({ todos, ls, base, moeda, ano, mes, lado, editar, abrirViagem }: Vista & { mes: number; editar: (l: Lancamento) => void }) {
  const [filtro, setFiltro] = useState<string | null>(null), [ver, setVer] = useState<'saidas' | 'entradas' | 'tudo'>('saidas'), [busca, setBusca] = useState('')
  const contas = new Map(base.contas.map(c => [c.id, c])), cats = new Map(base.categorias.map(c => [c.id, c.nome]))
  const gastos = de(ls, 'gasto'), b = busca.trim().toLowerCase(), ym = `${ano}-${p2(mes)}`
  const passa = (l: Lancamento) => ver === 'tudo' || (ver === 'saidas' ? l.natureza === 'gasto' || (l.natureza === 'repasse' && l.valor < 0 && lado !== 'tudo') : l.natureza === 'receita' || (l.natureza === 'repasse' && l.valor > 0 && lado !== 'tudo'))
  const lista = (filtro ? gastos : ls.filter(passa)).filter(l => (!filtro || l.categoria_id === filtro) && (!b || l.descricao.toLowerCase().includes(b)))
  const dias = [...new Set(lista.map(l => l.data))]
  const rotulo = (l: Lancamento) => l.natureza === 'gasto' ? cats.get(l.categoria_id ?? '') ?? 'Sem categoria' : l.natureza === 'receita' ? 'Entrada' : l.natureza === 'repasse' ? (l.valor < 0) === (contas.get(l.conta_id)?.titular === 'empresa') ? 'Da empresa para você' : 'De você para a empresa' : 'Não conta'
  return (
    <>
      <section className="cartao total">
        <Placar titulo={ano === +hoje().slice(0, 4) && ym === hoje().slice(0, 7) ? 'Saldo do mês até agora' : 'Saldo do mês'} {...{ ls: todos, base, moeda, lado }} />
        <Falta {...{ base, moeda, ano, mes, lado }} />
      </section>
      {lado !== 'empresa' && base.viagens.filter(v => v.inicio.slice(0, 7) <= ym && v.fim.slice(0, 7) >= ym).map(v => <CartaoViagem key={v.id} v={v} abrir={abrirViagem} />)}
      <PorConta {...{ ls, base, moeda }} />
      {gastos.length > 0 && <section className="cartao"><h2>Saídas por categoria</h2><PorCategoria {...{ gastos, base: lado === 'pessoal' ? base : { ...base, limites: [] }, moeda, filtro }} meses={1} filtrar={setFiltro} /></section>}
      <Entradas {...{ ls, moeda }} />
      <section className="cartao">
        <div className="cab"><h2>{filtro ? cats.get(filtro) : 'Lançamentos'}</h2>{filtro && <button className="texto" onClick={() => setFiltro(null)}>Ver todas</button>}</div>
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
    </>
  )
}

function Ano({ todos, ls, base, moeda, ano, lado, abrir, abrirViagem }: Vista & { abrir: (m: number) => void }) {
  const gastos = de(ls, 'gasto')
  const v = MESES.map((_, i) => resumo(todos.filter(l => +l.data.slice(5, 7) === i + 1), base, lado))
  const maior = Math.max(1, ...v.flatMap(x => [x.entrou, x.saiu]))
  return (
    <>
      <section className="cartao total">
        <Placar titulo={`Saldo de ${ano}`} {...{ ls: todos, base, moeda, lado }} />
        <Falta {...{ base, moeda, ano, lado }} />
      </section>
      <section className="cartao"><h2>Mês a mês</h2>
        <p className="legenda"><i className="barra-entrou" />Entrou <i className="barra-saiu" />Saiu</p>
        <ol className="meses">{v.map((x, i) => <li key={i}><button onClick={() => abrir(i + 1)}><span>{MESES[i].slice(0, 3)}</span>
          <span className="duas" aria-hidden="true"><i className="barra-entrou" style={{ width: `${Math.max(0, x.entrou) / maior * 100}%` }} /><i className="barra-saiu" style={{ width: `${Math.max(0, x.saiu) / maior * 100}%` }} /></span>
          <span className="num"><span className="mais"><span className="so-leitor">Entrou </span>{dinheiro(x.entrou, moeda, true)}</span><span><span className="so-leitor">Saiu </span>{dinheiro(x.saiu, moeda, true)}</span></span></button></li>)}</ol>
      </section>
      {lado !== 'empresa' && base.viagens.filter(x => x.inicio.slice(0, 4) <= String(ano) && x.fim.slice(0, 4) >= String(ano)).map(x => <CartaoViagem key={x.id} v={x} abrir={abrirViagem} />)}
      <PorConta {...{ ls, base, moeda }} />
      {gastos.length > 0 && <section className="cartao"><h2>Saídas por categoria</h2><PorCategoria gastos={gastos} base={{ ...base, limites: [] }} moeda={moeda} meses={12} /></section>}
      <Entradas {...{ ls, moeda }} />
    </>
  )
}

function Dentro() {
  const agora = hoje()
  const [aba, setAba] = useState<Aba>('mes'), [ano, setAno] = useState(Math.max(PRIMEIRO_ANO, +agora.slice(0, 4))), [mes, setMes] = useState(+agora.slice(5, 7))
  const [moeda, setMoeda] = useState<Moeda>(() => (localStorage.getItem('moeda') as Moeda) || 'BRL')
  const [lado, setLado] = useState<Lado>(() => (localStorage.getItem('lado') as Lado) || 'pessoal'), [viagem, setViagem] = useState<V | null>(null), [vez, setVez] = useState(0)
  const [base, setBase] = useState<Base | null>(null), [ls, setLs] = useState<Lancamento[] | null>(null), [erro, setErro] = useState('')
  const [novo, setNovo] = useState(false), [edita, setEdita] = useState<Lancamento | null>(null)

  const recarregar = useCallback(async () => {
    try { const [b, l] = await Promise.all([carregarBase(), carregarAno(ano)]); setBase(b); setLs(l); setErro('') } catch (e) { setErro((e as Error).message) }
  }, [ano])
  useEffect(() => { let vivo = true; setLs(null)
    Promise.all([carregarBase(), carregarAno(ano)]).then(([b, l]) => { if (vivo) { setBase(b); setLs(l); setErro('') } }, e => { if (vivo) setErro((e as Error).message) })
    return () => { vivo = false } }, [ano])
  useEffect(() => { localStorage.setItem('moeda', moeda); localStorage.setItem('lado', lado) }, [moeda, lado])

  const noLado = useMemo(() => base?.contas.filter(c => lado === 'tudo' || c.titular === lado) ?? [], [base, lado])
  const moedas = useMemo(() => [...new Set(noLado.map(c => c.moeda))] as Moeda[], [noLado]), todasMoedas = useMemo(() => [...new Set(base?.contas.map(c => c.moeda) ?? [])] as Moeda[], [base])
  const atual = moedas.includes(moeda) ? moeda : moedas[0] ?? 'BRL'
  const daMoeda = useMemo(() => { const ids = new Set(base?.contas.filter(c => c.moeda === atual).map(c => c.id)); return ls?.filter(l => ids.has(l.conta_id)) ?? [] }, [base, ls, atual])
  const doPeriodo = useMemo(() => aba === 'ano' ? daMoeda : daMoeda.filter(l => l.data.startsWith(`${ano}-${p2(mes)}`)), [daMoeda, aba, ano, mes])
  const doLado = useMemo(() => { const ids = new Set(noLado.map(c => c.id)); return doPeriodo.filter(l => ids.has(l.conta_id)) }, [doPeriodo, noLado])
  const vista = { todos: doPeriodo, ls: doLado, moeda: atual, ano, lado, abrirViagem: setViagem }
  const andar = (d: number) => {
    if (aba !== 'mes') { if (ano + d >= PRIMEIRO_ANO) setAno(ano + d); return }
    const t = ano * 12 + mes - 1 + d
    if (t >= PRIMEIRO_ANO * 12) { setAno(Math.floor(t / 12)); setMes(t % 12 + 1) }
  }
  const pronto = base && ls
  const depois = () => { setNovo(false); setEdita(null); setVez(vez + 1); void recarregar() }
  const botao = (a: Aba, n: string, t: string) => <button aria-current={aba === a ? 'page' : undefined} onClick={() => { setAba(a); scrollTo(0, 0) }}><Icone n={n} />{t}</button>
  return (
    <>
      <header className="topo">
        {aba === 'ajustes' ? <h1>Ajustes</h1> : <>
          <button className="icone" aria-label={aba === 'mes' ? 'Mês anterior' : 'Ano anterior'} disabled={ano === PRIMEIRO_ANO && (aba !== 'mes' || mes === 1)} onClick={() => andar(-1)}><Icone n="ant" /></button>
          <h1>{aba === 'mes' ? `${MESES[mes - 1]} de ${ano}` : ano}</h1>
          <button className="icone" aria-label={aba === 'mes' ? 'Próximo mês' : 'Próximo ano'} onClick={() => andar(1)}><Icone n="prox" /></button></>}
      </header>
      <main>
        {erro && <p className="erro" role="alert">{erro} <button className="texto" onClick={() => void recarregar()}>Tentar de novo</button> <button className="texto" onClick={() => void sair()}>Sair</button></p>}
        {pronto && (aba === 'mes' || aba === 'ano') && base.contas.some(c => c.titular === 'empresa') && <Opcoes rotulo="De quem" valor={lado} mudar={setLado} itens={LADOS} />}
        {(aba === 'mes' || aba === 'ano') && moedas.length > 1 && <Opcoes rotulo="Moeda" valor={atual} mudar={setMoeda} itens={moedas.map(m => [m, NOME_MOEDA[m]])} />}
        {!pronto && !erro && <p className="vazio" role="status">Carregando…</p>}
        {pronto && aba === 'mes' && <Mes key={`${ano}-${mes}-${atual}-${lado}`} {...vista} base={base} mes={mes} editar={setEdita} />}
        {pronto && aba === 'ano' && <Ano {...vista} base={base} abrir={m => { setMes(m); setAba('mes'); scrollTo(0, 0) }} />}
        {pronto && aba === 'arquivo' && <Importar base={base} ano={ano} aoMudar={recarregar} />}
        {pronto && aba === 'ajustes' && <Ajustes base={base} moeda={todasMoedas.includes(moeda) ? moeda : 'BRL'} mudarMoeda={setMoeda} moedas={todasMoedas} aoMudar={recarregar} />}
      </main>
      <nav aria-label="Principal">
        {botao('mes', 'mes', 'Mês')}{botao('ano', 'ano', 'Ano')}
        <button className="mais" aria-label="Novo lançamento" disabled={!pronto} onClick={() => setNovo(true)}><Icone n="mais" /></button>
        {botao('arquivo', 'arquivo', 'Extratos')}{botao('ajustes', 'ajustes', 'Ajustes')}
      </nav>
      {novo && base && <Lancar base={base} aoFechar={() => setNovo(false)} aoSalvar={(m, d, t) => { setMoeda(m); if (lado !== 'tudo') setLado(t); setMes(+d.slice(5, 7)); if (+d.slice(0, 4) >= PRIMEIRO_ANO) setAno(+d.slice(0, 4)); setAba('mes'); depois() }} />}
      {viagem && base && <Viagem key={`${viagem.id}-${vez}`} v={viagem} base={base} aoFechar={() => setViagem(null)} editar={setEdita} />}
      {edita && base && <Editar key={edita.id} l={edita} base={base} aoFechar={() => setEdita(null)} aoSalvar={depois} />}
    </>
  )
}

export function App() {
  const [s, setS] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    void supa.auth.getSession().then(({ data }) => setS(data.session))
    const { data } = supa.auth.onAuthStateChange((_e, x) => setS(x))
    return () => data.subscription.unsubscribe()
  }, [])
  if (s === undefined) return null
  return s ? <Dentro key={s.user.id} /> : <Entrar />
}
