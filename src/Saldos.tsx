import { useState } from 'react'
import { informarSaldo, type Base } from './lib/api'
import { caminho, resumo, type Lado } from './lib/analise'
import { diaBR, dinheiro, hoje, lerValor } from './lib/dinheiro'
import type { Conta, Lancamento, Moeda, Posicao } from './lib/tipos'
import { Folha } from './ui'

const cent = (v: number) => Math.round(v * 100)
const total = (v: number[]) => v.reduce((s, x) => s + cent(x), 0) / 100
const diaMes = (d: string) => d.slice(0, 4) === hoje().slice(0, 4) ? diaBR(d).slice(0, 5) : diaBR(d)
/** O Nubank arredonda juros por linha, então a fatura pode fechar com um ou dois centavos de diferença. */
const naoBate = (base: Base, c: Conta) => base.conferencia.filter(x => x.conta_id === c.id && Math.abs(cent(x.diferenca)) > (c.tipo === 'cartao' ? 5 : 0))
type ComSaldo = { c: Conta; p: Posicao & { saldo: number; base_data: string } }
function separar(base: Base, lado: Lado) {
  const pos = new Map(base.posicao.map(p => [p.conta_id, p])), minhas = base.contas.filter(c => lado === 'tudo' || c.titular === lado)
  const com = minhas.map(c => ({ c, p: pos.get(c.id) })).filter((x): x is ComSaldo => x.p?.saldo != null)
  return { com, contas: com.filter(x => x.c.tipo !== 'cartao'), cartoes: com.filter(x => x.c.tipo === 'cartao'), sem: minhas.filter(c => c.tipo !== 'cartao' && pos.get(c.id)?.saldo == null) }
}
const quando = ({ c, p }: ComSaldo) => c.tipo === 'cartao' ? `Fechou em ${diaMes(p.base_data)}${cent(p.saldo) !== cent(p.base_valor ?? 0) ? ', já descontado o que você pagou' : ''}`
  : cent(p.saldo) !== cent(p.base_valor ?? 0) ? `Saldo de ${diaMes(p.base_data)} mais o que foi lançado depois` : `Em ${diaMes(p.base_data)}${p.fonte === 'manual' ? ', informado por você' : ', do extrato'}`

export function Tenho({ base, lado, aoMudar }: { base: Base; lado: Lado; aoMudar: () => Promise<void> }) {
  const [abre, setAbre] = useState(false), { com, contas, cartoes, sem } = separar(base, lado)
  const reais = contas.filter(x => x.c.moeda === 'BRL'), fora = contas.filter(x => x.c.moeda !== 'BRL'), faturas = cartoes.filter(x => x.c.moeda === 'BRL')
  const tenho = total(reais.map(x => x.p.saldo)), devo = total(faturas.map(x => x.p.saldo)), semReal = sem.filter(c => c.tipo === 'conta' && c.moeda === 'BRL')
  const ruins = com.filter(x => naoBate(base, x.c).length), nome = (c: Conta) => lado === 'tudo' && c.titular === 'empresa' ? `${c.nome}, empresa` : c.nome
  const linha = (x: ComSaldo) => <li key={x.c.id}><span>{nome(x.c)}<small>{quando(x)}</small></span><b>{dinheiro(x.p.saldo, x.c.moeda)}</b></li>
  return (
    <section className="cartao total tenho"><h2>O que tem nas contas</h2>
      {reais.length ? <><strong className={tenho < 0 ? 'perigo' : ''}>{dinheiro(tenho, 'BRL')}</strong></> : <p>Nenhum saldo informado ainda.</p>}
      <ul className="saldos">{reais.map(linha)}{semReal.map(c => <li key={c.id} className="sem"><span>{nome(c)}<small>Falta o extrato ou o saldo</small></span><b>sem saldo</b></li>)}</ul>
      {fora.length > 0 && <><h3>Em outras moedas, fora do total</h3><ul className="saldos">{fora.map(linha)}</ul></>}
      {faturas.length > 0 && <><h3>Faturas a pagar</h3><ul className="saldos">{faturas.map(linha)}</ul>
        <p className="depois"><span>Depois de pagar as faturas</span><b className={tenho + devo < 0 ? 'perigo' : ''}>{dinheiro(total([tenho, devo]), 'BRL')}</b></p></>}
      {com.length > 0 && <p className={`menor ${ruins.length ? 'perigo' : ''}`}>{ruins.length ? `Os lançamentos não explicam o saldo de ${ruins.map(x => x.c.nome).join(', ')}.` : 'Os lançamentos explicam todos os saldos dos extratos.'}</p>}
      <button onClick={() => setAbre(true)}>Conferir e informar saldo</button>
      {abre && <Folha titulo="Saldos e conferência" aoFechar={() => setAbre(false)}><Conferir {...{ base, lado, aoMudar }} /></Folha>}
    </section>
  )
}

function Conferir({ base, lado, aoMudar }: { base: Base; lado: Lado; aoMudar: () => Promise<void> }) {
  const { com, sem } = separar(base, lado), nota = (c: Conta) => {
    const t = base.conferencia.filter(x => x.conta_id === c.id), r = naoBate(base, c)
    if (!t.length) return <p className="menor">Só há um saldo informado, então ainda não dá para conferir.</p>
    if (!r.length) return <p className="menor salvo">Confere: de {diaBR(t[0].de)} a {diaBR(t[t.length - 1].ate)}, os lançamentos dão no saldo {c.tipo === 'cartao' ? 'de cada fatura' : 'de cada extrato'}.</p>
    return <ul className="menor perigo">{r.map(x => <li key={x.ate}>De {diaBR(x.de)} a {diaBR(x.ate)}, {x.diferenca > 0 ? 'há' : 'faltam'} {dinheiro(Math.abs(x.diferenca), c.moeda)} {x.diferenca > 0 ? 'na conta sem lançamento que explique' : 'na conta em relação aos lançamentos'}.</li>)}</ul>
  }
  return (
    <>
      <p className="menor">O saldo de cada conta parte do último saldo informado e soma o que foi lançado depois. Se algo não bater, a diferença aparece aqui.</p>
      {com.map(x => <div key={x.c.id} className="conferir"><div className="cab"><h3>{x.c.nome}{x.c.titular === 'empresa' ? ', empresa' : ''}</h3><b>{dinheiro(x.p.saldo, x.c.moeda)}</b></div><small>{quando(x)}</small>{nota(x.c)}{x.c.tipo !== 'cartao' && <Informar c={x.c} aoMudar={aoMudar} />}</div>)}
      {sem.map(c => <div key={c.id} className="conferir"><div className="cab"><h3>{c.nome}{c.titular === 'empresa' ? ', empresa' : ''}{c.moeda === 'BRL' ? '' : `, em ${c.moeda}`}</h3><span>sem saldo</span></div><Informar c={c} aoMudar={aoMudar} /></div>)}
    </>
  )
}

function Informar({ c, aoMudar }: { c: Conta; aoMudar: () => Promise<void> }) {
  const [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false)
  async function salvar(f: FormData) {
    const t = String(f.get('valor')).trim(), v = /^0+([.,]0*)?$/.test(t) ? 0 : lerValor(t), d = String(f.get('data'))
    if (v === null) return setErro('Informe o valor, por exemplo 1.250,00.')
    if (!d || d > hoje()) return setErro('Escolha uma data até hoje.')
    setErro(''); setOcupado(true)
    try { await informarSaldo(c.id, d, /^[-−]/.test(t) ? -v : v); await aoMudar() } catch (e) { setErro((e as Error).message) }
    setOcupado(false)
  }
  return (
    <details className="informar"><summary>Informar saldo</summary>
      <form onSubmit={e => { e.preventDefault(); void salvar(new FormData(e.currentTarget)) }}>
        <div className="lado"><label>Saldo<input name="valor" inputMode="decimal" placeholder="0,00" required /></label><label>No fim do dia<input name="data" type="date" defaultValue={hoje()} max={hoje()} required /></label></div>
        {erro && <p className="erro" role="alert">{erro}</p>}<button disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar saldo'}</button>
      </form></details>
  )
}

/** Liga os gastos ao saldo: o que havia no começo do ano, por onde o dinheiro passou e quanto deveria haver agora. */
export function Caminho({ todos, doLado, base, inicio, fim, lado, ano }: { todos: Lancamento[]; doLado: Lancamento[]; base: Base; inicio: Posicao[]; fim: Posicao[]; lado: Lado; ano: number }) {
  const acha = (ps: Posicao[], id: string) => ps.find(p => p.conta_id === id)?.saldo ?? null, moeda: Moeda = 'BRL'
  const contas = base.contas.filter(c => c.moeda === moeda && c.tipo === 'conta' && (lado === 'tudo' || c.titular === lado) && acha(inicio, c.id) !== null && acha(fim, c.id) !== null)
  if (!contas.length) return null
  const ids = new Set(contas.map(c => c.id)), comeco = total(contas.map(c => acha(inicio, c.id)!)), agora = total(contas.map(c => acha(fim, c.id)!))
  const passos = caminho(doLado.filter(l => ids.has(l.conta_id) && l.data <= hoje()), base.contas, lado), deveria = total([comeco, ...passos.map(p => p.valor)]), dif = total([agora, -deveria])
  const gastos = doLado.filter(l => l.natureza === 'gasto'), pelaConta = -total(gastos.filter(l => ids.has(l.conta_id)).map(l => l.valor)), noCartao = -total(gastos.filter(l => !ids.has(l.conta_id)).map(l => l.valor))
  const direto = lado === 'pessoal' ? total([resumo(todos, base.contas, lado).veio, -(passos.find(p => p.nome === 'Veio da empresa')?.valor ?? 0)]) : 0
  const outras = passos.some(p => p.nome === 'Outras contas suas')
  return (
    <section className="cartao por-fim"><h2>Dos gastos até o saldo</h2>
      <p className="menor">Contas: {contas.map(c => c.nome).join(', ')}.</p>
      <ul className="caminho">
        <li><span>Havia em 31/12/{ano - 1}</span><b>{dinheiro(comeco, moeda)}</b></li>
        {passos.map(p => <li key={p.nome}><span>{p.nome}</span><b className={p.valor > 0 ? 'mais' : ''}>{p.valor > 0 ? '+' : ''}{dinheiro(p.valor, moeda)}</b></li>)}
        <li className="soma"><span>Deveria haver agora</span><b>{dinheiro(deveria, moeda)}</b></li>
        <li><span>O saldo diz</span><b>{dinheiro(agora, moeda)}</b></li>
      </ul>
      {cent(dif) === 0 ? <p className="salvo">Bate, centavo por centavo.</p> : <p className="perigo">Diferença de {dinheiro(dif, moeda)} que nenhum lançamento explica.</p>}
      <p className="menor">Você gastou {dinheiro(pelaConta + noCartao, moeda, true)} no ano: {dinheiro(pelaConta, moeda, true)} pela conta e {dinheiro(noCartao, moeda, true)} no cartão, que só sai da conta quando a fatura é paga.{outras ? ' Outras contas suas são as que ainda não têm extrato aqui.' : ''}</p>
      {direto > 0 && <p className="menor">A empresa também mandou {dinheiro(direto, moeda, true)} para contas suas sem extrato aqui. Isso conta como entrada no ano, mas não passou por estas contas.</p>}
    </section>
  )
}
