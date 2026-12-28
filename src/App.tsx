import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { Lado } from './lib/analise'
import { carregarAno, carregarBase, carregarPosicao, sair, supa, type Base } from './lib/api'
import { hoje, MESES, NOME_MOEDA, p2 } from './lib/dinheiro'
import type { Lancamento, Moeda, Posicao, Viagem as V } from './lib/tipos'
import { Ajustes } from './Ajustes'
import { Ano } from './Ano'
import { lerTodas, VELHA } from './Bancos'
import { Entrar } from './Entrar'
import { Importar } from './Importar'
import { Editar, Lancar } from './Lancar'
import { Mes } from './Mes'
import { Previsao } from './Previsao'
import { Icone, Opcoes } from './ui'
import { Viagem } from './Viagem'

type Aba = 'mes' | 'ano' | 'previsao' | 'arquivo' | 'ajustes'
const PRIMEIRO_ANO = 2026
const LADOS: [Lado, string][] = [['pessoal', 'Pessoal'], ['empresa', 'Empresa'], ['tudo', 'Tudo']]
interface DoAno { ls: Lancamento[]; inicio: Posicao[]; fim: Posicao[] }
export interface Fonte { base: () => Promise<Base>; ano: (ano: number) => Promise<DoAno> }
const banco: Fonte = {
  base: carregarBase,
  ano: async ano => { const [ls, inicio, fim] = await Promise.all([carregarAno(ano), carregarPosicao(`${ano - 1}-12-31`), carregarPosicao(ano < +hoje().slice(0, 4) ? `${ano}-12-31` : hoje())]); return { ls, inicio, fim } },
}

export function Dentro({ fonte = banco }: { fonte?: Fonte }) {
  const agora = hoje()
  const [aba, setAba] = useState<Aba>('mes'), [ano, setAno] = useState(Math.max(PRIMEIRO_ANO, +agora.slice(0, 4))), [mes, setMes] = useState(+agora.slice(5, 7))
  const [moeda, setMoeda] = useState<Moeda>(() => (localStorage.getItem('moeda') as Moeda) || 'BRL')
  const [lado, setLado] = useState<Lado>(() => (localStorage.getItem('lado') as Lado) || 'pessoal'), [viagem, setViagem] = useState<V | null>(null), [vez, setVez] = useState(0)
  const [base, setBase] = useState<Base | null>(null), [doAno, setDoAno] = useState<DoAno | null>(null), [erro, setErro] = useState('')
  const [novo, setNovo] = useState(false), [edita, setEdita] = useState<Lancamento | null>(null)

  const recarregar = useCallback(async () => {
    try { const [b, l] = await Promise.all([fonte.base(), fonte.ano(ano)]); setBase(b); setDoAno(l); setErro('') } catch (e) { setErro((e as Error).message) }
  }, [ano, fonte])
  useEffect(() => { let vivo = true; setDoAno(null)
    Promise.all([fonte.base(), fonte.ano(ano)]).then(([b, l]) => { if (vivo) { setBase(b); setDoAno(l); setErro('') } }, e => { if (vivo) setErro((e as Error).message) })
    return () => { vivo = false } }, [ano, fonte])
  // com banco ligado, lê sozinho ao abrir; se falhar, o aviso fica em Extratos
  const leu = useRef(false)
  useEffect(() => {
    if (!base || leu.current || fonte !== banco) return
    leu.current = true
    const velhas = base.ligacoes.filter(g => !g.lida_em || Date.now() - Date.parse(g.lida_em) > VELHA)
    if (velhas.length) void lerTodas(base, velhas).then(r => { if ([...r.values()].some(x => typeof x === 'object')) void recarregar() })
  }, [base, fonte, recarregar])
  useEffect(() => { localStorage.setItem('moeda', moeda); localStorage.setItem('lado', lado) }, [moeda, lado])

  const noLado = useMemo(() => base?.contas.filter(c => lado === 'tudo' || c.titular === lado) ?? [], [base, lado])
  const moedas = useMemo(() => [...new Set(noLado.map(c => c.moeda))] as Moeda[], [noLado]), todasMoedas = useMemo(() => [...new Set(base?.contas.map(c => c.moeda) ?? [])] as Moeda[], [base])
  const atual = moedas.includes(moeda) ? moeda : moedas[0] ?? 'BRL'
  const daMoeda = useMemo(() => { const ids = new Set(base?.contas.filter(c => c.moeda === atual).map(c => c.id)); return doAno?.ls.filter(l => ids.has(l.conta_id)) ?? [] }, [base, doAno, atual])
  const separado = useMemo(() => {
    const ids = new Set(noLado.map(c => c.id)), doAnoTodo = daMoeda.filter(l => l.data.startsWith(String(ano))), meu = (ls: Lancamento[]) => ls.filter(l => ids.has(l.conta_id))
    const todos = aba === 'ano' ? doAnoTodo : doAnoTodo.filter(l => l.data.startsWith(`${ano}-${p2(mes)}`))
    return { todos, ls: meu(todos), ano12: meu(doAnoTodo), antes: ano > PRIMEIRO_ANO ? meu(daMoeda.filter(l => l.data < `${ano}-01-01`)) : [] }
  }, [daMoeda, noLado, aba, ano, mes])
  const vista = { ...separado, moeda: atual, ano, lado, abrirViagem: setViagem }
  const andar = (d: number) => {
    if (aba !== 'mes') { if (ano + d >= PRIMEIRO_ANO) setAno(ano + d); return }
    const t = ano * 12 + mes - 1 + d
    if (t >= PRIMEIRO_ANO * 12) { setAno(Math.floor(t / 12)); setMes(t % 12 + 1) }
  }
  const pronto = base && doAno
  const depois = () => { setNovo(false); setEdita(null); setVez(vez + 1); void recarregar() }
  const botao = (a: Aba, n: string, t: string) => <button aria-current={aba === a ? 'page' : undefined} onClick={() => { setAba(a); scrollTo(0, 0) }}><Icone n={n} />{t}</button>
  return (
    <>
      <header className="topo">
        {aba === 'ajustes' || aba === 'previsao' ? <h1>{aba === 'ajustes' ? 'Ajustes' : 'Previsão'}</h1> : <>
          <button className="icone" aria-label={aba === 'mes' ? 'Mês anterior' : 'Ano anterior'} disabled={ano === PRIMEIRO_ANO && (aba !== 'mes' || mes === 1)} onClick={() => andar(-1)}><Icone n="ant" /></button>
          <h1>{aba === 'mes' ? `${MESES[mes - 1]} de ${ano}` : ano}</h1>
          <button className="icone" aria-label={aba === 'mes' ? 'Próximo mês' : 'Próximo ano'} onClick={() => andar(1)}><Icone n="prox" /></button></>}
        {aba !== 'ajustes' && <button className="icone so-cel" aria-label="Ajustes" onClick={() => { setAba('ajustes'); scrollTo(0, 0) }}><Icone n="ajustes" /></button>}
      </header>
      <main className={aba === 'mes' || aba === 'ano' || aba === 'previsao' ? 'larga' : ''}>
        {erro && <p className="erro" role="alert">{erro} <button className="texto" onClick={() => void recarregar()}>Tentar de novo</button> <button className="texto" onClick={() => void sair()}>Sair</button></p>}
        {pronto && (aba === 'mes' || aba === 'ano' || aba === 'previsao') && <div className="filtros">
          {base.contas.some(c => c.titular === 'empresa') && <Opcoes rotulo="De quem" valor={lado} mudar={setLado} itens={LADOS} />}
          {moedas.length > 1 && aba !== 'previsao' && <Opcoes rotulo="Moeda" valor={atual} mudar={setMoeda} itens={moedas.map(m => [m, NOME_MOEDA[m]])} />}</div>}
        {!pronto && !erro && <p className="vazio" role="status">Carregando…</p>}
        {pronto && aba === 'mes' && <Mes key={`${ano}-${mes}-${atual}-${lado}`} {...vista} base={base} mes={mes} editar={setEdita} aoMudar={recarregar} verPrevisao={() => { setAba('previsao'); scrollTo(0, 0) }} />}
        {pronto && aba === 'previsao' && <Previsao key={lado} {...{ base, lado, ano, doAno }} aoMudar={recarregar} />}
        {pronto && aba === 'ano' && <Ano key={`${ano}-${atual}-${lado}`} {...vista} base={base} inicio={doAno.inicio} fim={doAno.fim} aoMudar={recarregar} abrir={m => { setMes(m); setAba('mes'); scrollTo(0, 0) }} />}
        {pronto && aba === 'arquivo' && <Importar base={base} ano={ano} aoMudar={recarregar} />}
        {pronto && aba === 'ajustes' && <Ajustes base={base} moeda={todasMoedas.includes(moeda) ? moeda : 'BRL'} mudarMoeda={setMoeda} moedas={todasMoedas} aoMudar={recarregar} />}
      </main>
      <nav aria-label="Principal">
        {botao('mes', 'mes', 'Mês')}{botao('ano', 'ano', 'Ano')}
        <button className="mais" aria-label="Novo lançamento" disabled={!pronto} onClick={() => setNovo(true)}><Icone n="mais" /></button>
        {botao('previsao', 'previsao', 'Previsão')}{botao('arquivo', 'arquivo', 'Extratos')}
        <button className="so-pc" aria-current={aba === 'ajustes' ? 'page' : undefined} onClick={() => { setAba('ajustes'); scrollTo(0, 0) }}><Icone n="ajustes" />Ajustes</button>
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
