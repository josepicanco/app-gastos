import { useRef, useState } from 'react'
import { comparar, de, estados as verEstados, media, mesDe, porMes, resumo, soma, type Estado } from './lib/analise'
import { SEM } from './lib/assuntos'
import { dinheiro, hoje, MESES } from './lib/dinheiro'
import { grupoDe, grupos, temSubs } from './lib/grupos'
import type { Lancamento, Moeda, Posicao } from './lib/tipos'
import { Colunas, Legenda, Leitura, Mini, Tabela } from './Graficos'
import { CartaoViagem, Entradas, Falta, Placar, PorConta, type Vista } from './partes'
import { Meta } from './Previsao'
import { Caminho, Tenho } from './Saldos'

const cheio = (e: Estado) => e === 'completo'
const variou = (v: number, moeda: Moeda) => v === 0 ? 'igual' : `${dinheiro(Math.abs(v), moeda, true)} ${v > 0 ? 'a mais' : 'a menos'}`

export function Ano({ todos, ls, base, moeda, ano, lado, abrir, abrirViagem, abrirCategoria, inicio, fim, aoMudar }: Vista & { abrir: (m: number) => void; inicio: Posicao[]; fim: Posicao[]; aoMudar: () => Promise<void> }) {
  const contas = base.contas.filter(c => c.moeda === moeda && c.tipo !== 'dinheiro' && (lado === 'tudo' || c.titular === lado)), est = verEstados(contas, base.importacoes, ano, hoje())
  const gastos = de(ls, 'gasto'), v = MESES.map((_, m) => resumo(todos.filter(l => mesDe(l) === m), base.contas, lado)), porGasto = porMes(gastos).map(x => -x || 0)
  const temMes = (m: number) => est[m] !== 'futuro', ultimo = est.lastIndexOf('completo') >= 0 ? est.lastIndexOf('completo') : Math.max(0, est.lastIndexOf('parcial'))
  const [sel, setSel] = useState(ultimo), [ponta, setPonta] = useState<number | null>(null), m = ponta ?? sel, x = v[m]
  const completos = MESES.map((_, i) => i).filter(i => cheio(est[i])), med = media(porGasto, est), topo = completos.reduce((a, b) => porGasto[b] > porGasto[a] ? b : a, completos[0] ?? 0)
  const antes = m > 0 && temMes(m - 1) ? v[m - 1] : null, outras = [...new Set(base.contas.filter(c => lado === 'tudo' || c.titular === lado).map(c => c.moeda))].length > 1
  return (
    <div className="grade-ano">
      <div className="g4 pilha">
        <section className="cartao total">
          <Placar titulo={`Entrou menos saiu em ${ano}`} {...{ ls: todos, base, moeda, lado }} />
          {completos.length > 0 && <dl className="placar"><div><dt>Gasto médio por mês</dt><dd>{dinheiro(med, moeda, true)}</dd></div><div><dt>Mês que mais gastou</dt><dd className="cap">{MESES[topo]}</dd></div></dl>}
          <Falta {...{ base, moeda, ano, lado }} />
        </section>
        {String(ano) === hoje().slice(0, 4) && <Tenho {...{ base, lado, aoMudar }} />}
        {moeda === 'BRL' && <Meta {...{ base, ls, inicio, fim, lado, ano }} />}
        {moeda === 'BRL' && <Caminho {...{ todos, doLado: ls, base, inicio, fim, lado, ano }} />}
      </div>
      <div className="g8 pilha">
        <section className="cartao"><h2>Entrou e saiu, mês a mês</h2>
          <Legenda itens={[{ nome: 'Entrou', cor: 'cor-entrou' }, { nome: 'Saiu', cor: 'cor-saiu' }]} parcial={est.includes('parcial')} />
          <Colunas titulo={`Entrou e saiu em cada mês de ${ano}`} series={[{ nome: 'Entrou', cor: 'cor-entrou', v: v.map(y => y.entrou) }, { nome: 'Saiu', cor: 'cor-saiu', v: v.map(y => y.saiu) }]} estados={est} moeda={moeda} escolhido={m} escolher={setSel} apontar={setPonta} altura={260} />
          <Leitura titulo={`${MESES[m]}${est[m] === 'parcial' ? ', ainda incompleto' : ''}`} itens={[{ nome: 'Entrou', cor: 'cor-entrou', valor: dinheiro(x.entrou, moeda, true) }, { nome: 'Saiu', cor: 'cor-saiu', valor: dinheiro(x.saiu, moeda, true) }, { nome: x.sobrou < 0 ? 'Faltou' : 'Sobrou', valor: dinheiro(Math.abs(x.sobrou), moeda, true), classe: x.sobrou < 0 ? 'perigo' : '' }]}>
            <p className="menor">{antes ? cheio(est[m]) && cheio(est[m - 1]) ? `Saiu ${variou(x.saiu - antes.saiu, moeda)} que em ${MESES[m - 1]}.` : 'Um dos meses está incompleto, então não comparo com o anterior.' : 'Primeiro mês do ano no app.'}</p>
            <button onClick={() => abrir(m + 1)}>Abrir {MESES[m]}</button></Leitura>
          <Tabela cab={['Mês', 'Entrou', 'Saiu', 'Resultado']} linhas={MESES.flatMap((n, i) => temMes(i) ? [[`${n}${est[i] === 'parcial' ? ' (incompleto)' : ''}`, dinheiro(v[i].entrou, moeda), dinheiro(v[i].saiu, moeda), dinheiro(v[i].sobrou, moeda)]] : [])} />
          <small>Compra parcelada conta mês a mês, na parcela de cada um. Transferência entre as suas contas e pagamento de fatura não contam.{outras ? ' Só entra aqui a moeda escolhida.' : ''}</small>
        </section>
        {completos.length > 1 && gastos.length > 0 && <Comparar {...{ gastos, base, moeda, est, completos }} />}
      </div>
      {gastos.length > 0 && <Categorias {...{ gastos, base, moeda, est, abrirCategoria }} />}
      {lado === 'tudo' && <Lados {...{ gastos, base, moeda, est, inicial: ultimo }} />}
      <div className="g6 pilha"><PorConta {...{ ls, base, moeda }} /></div>
      <div className="g6 pilha">{lado !== 'empresa' && base.viagens.filter(t => t.inicio.slice(0, 4) <= String(ano) && t.fim.slice(0, 4) >= String(ano)).map(t => <CartaoViagem key={t.id} v={t} abrir={abrirViagem} />)}<Entradas {...{ ls, moeda }} /></div>
    </div>
  )
}

/** Cada categoria com a evolução do ano; escolher uma abre as colunas dela, com a média, e as subcategorias. */
function Categorias({ gastos, base, moeda, est, abrirCategoria }: { gastos: Lancamento[]; base: Vista['base']; moeda: Moeda; est: Estado[]; abrirCategoria: Vista['abrirCategoria'] }) {
  const conta = (id: string, nome: string, ids: string[]) => { const tem = new Set(ids), v = porMes(gastos.filter(l => tem.has(l.categoria_id ?? SEM))).map(x => -x || 0); return { id, nome, v, total: v.reduce((a, b) => a + Math.round(b * 100), 0) / 100 } }
  const arruma = <T extends ReturnType<typeof conta>>(x: T[]) => x.filter(c => c.v.some(y => y !== 0)).sort((a, b) => b.total - a.total)
  const linhas = arruma([...grupos(base.categorias).map(g => ({ ...conta(g.id, g.nome, g.subs.map(s => s.id)), subs: temSubs(g) ? arruma(g.subs.map(s => conta(s.id, s.nome, [s.id]))) : [] })), { ...conta(SEM, 'Sem categoria', [SEM]), subs: [] }])
  const [id, setId] = useState(linhas[0]?.id), [sel, setSel] = useState<number | null>(null), [ponta, setPonta] = useState<number | null>(null), dona = linhas.find(x => x.id === id || x.subs.some(s => s.id === id)) ?? linhas[0], c = dona?.subs.find(s => s.id === id) ?? dona
  const foco = useRef<HTMLDivElement>(null)
  if (!c) return null
  const botao = (x: { id: string; nome: string; v: number[]; total: number }) => <button aria-pressed={x.id === c.id} onClick={() => { setId(x.id); setSel(null); requestAnimationFrame(() => foco.current?.scrollIntoView({ block: 'nearest' })) }}><span className="nome">{x.nome}</span><Mini v={x.v} estados={est} /><span className="num">{dinheiro(x.total, moeda, true)}</span></button>
  const med = media(c.v, est), todos = -soma(gastos), m = ponta ?? sel ?? est.reduce((u, e, i) => e !== 'futuro' && c.v[i] > 0 ? i : u, 0)
  return (
    <section className="cartao g12 cats"><h2>Categorias ao longo do ano</h2>
      <div className="cat-lista"><ul className="cat-linhas">{linhas.map(x => <li key={x.id}>{botao(x)}{x.id === dona.id && x.subs.length > 0 && <ul className="subs">{x.subs.map(s => <li key={s.id}>{botao(s)}</li>)}</ul>}</li>)}</ul></div>
      <div className="cat-foco" ref={foco}><h3 className="forte">{c.nome}</h3>
        <Colunas titulo={`Gasto com ${c.nome} em cada mês`} series={[{ nome: c.nome, cor: 'cor-saiu', v: c.v }]} estados={est} moeda={moeda} escolhido={m} escolher={setSel} apontar={setPonta} referencia={{ nome: 'média', v: med }} altura={220} />
        <Legenda itens={[...(med > 0 ? [{ nome: `Média de ${dinheiro(med, moeda, true)} por mês completo`, cor: 'cor-ref' }] : [])]} parcial={est.some((e, i) => e === 'parcial' && c.v[i] > 0)} />
        <Leitura titulo={`${MESES[m]}${est[m] === 'parcial' ? ', ainda incompleto' : ''}`} itens={[{ nome: 'Gasto', valor: dinheiro(c.v[m], moeda, true) }, { nome: 'No ano', valor: dinheiro(c.total, moeda, true) }, { nome: 'Do total', valor: `${(todos > 0 ? c.total / todos * 100 : 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` }]}>
          <button onClick={() => abrirCategoria(c.id)}>Ver todos os gastos</button></Leitura>
      </div>
      <div className="cat-tabela"><Tabela cab={['Categoria', ...MESES.filter((_, i) => est[i] !== 'futuro').map(n => n.slice(0, 3)), 'Ano']} linhas={linhas.flatMap(x => [x, ...x.subs.map(s => ({ ...s, nome: `${x.nome}: ${s.nome}` }))]).map(x => [x.nome, ...x.v.filter((_, i) => est[i] !== 'futuro').map(y => dinheiro(y, moeda, true)), dinheiro(x.total, moeda, true)])} /></div>
    </section>
  )
}

/** Dois meses lado a lado: para a direita gastou mais, para a esquerda gastou menos. */
function Comparar({ gastos, base, moeda, est, completos }: { gastos: Lancamento[]; base: Vista['base']; moeda: Moeda; est: Estado[]; completos: number[] }) {
  const [a, setA] = useState(completos[completos.length - 2]), [b, setB] = useState(completos[completos.length - 1]), [tudo, setTudo] = useState(false)
  const nomes = new Map(grupos(base.categorias).map(g => [g.id, g.nome])), r = comparar(gastos, a, b, grupoDe(base.categorias)), maior = Math.max(1, ...r.map(x => Math.abs(x.dif))), t = porMes(gastos).map(x => -x), dif = Math.round((t[b] - t[a]) * 100) / 100
  const escolha = (rotulo: string, v: number, mudar: (m: number) => void) => <label>{rotulo}<select value={v} onChange={e => mudar(+e.target.value)}>{MESES.map((n, i) => est[i] === 'futuro' ? null : <option key={n} value={i}>{n}{est[i] === 'parcial' ? ' (incompleto)' : ''}</option>)}</select></label>
  const vistos = r.filter(x => x.dif !== 0)
  return (
    <section className="cartao"><h2>O que mudou entre dois meses</h2>
      <div className="lado">{escolha('De', a, setA)}{escolha('Para', b, setB)}</div>
      <p><b>{a === b ? 'Escolha dois meses diferentes.' : `Em ${MESES[b]}, você gastou ${variou(dif, moeda)} que em ${MESES[a]}.`}</b>{a !== b && !(cheio(est[a]) && cheio(est[b])) && <span className="menor"> Um deles está incompleto, então a diferença pode mudar.</span>}</p>
      {a !== b && <><Legenda itens={[{ nome: 'Gastou menos', cor: 'cor-entrou' }, { nome: 'Gastou mais', cor: 'cor-saiu' }]} />
        <ul className="mudou">{vistos.slice(0, tudo ? undefined : 8).map(x => <li key={x.id ?? SEM}>
          <span className="nome">{nomes.get(x.id ?? '') ?? 'Sem categoria'}<small>{dinheiro(x.a, moeda, true)} → {dinheiro(x.b, moeda, true)}</small></span>
          <span className="cabo" aria-hidden="true"><i className={x.dif > 0 ? 'cor-saiu' : 'cor-entrou'} style={{ width: `${Math.abs(x.dif) / maior * 50}%`, [x.dif > 0 ? 'left' : 'right']: '50%' }} /></span>
          <span className="num">{x.dif > 0 ? '+' : ''}{dinheiro(x.dif, moeda, true)}</span></li>)}</ul>
        {vistos.length > 8 && <button className="texto" onClick={() => setTudo(!tudo)}>{tudo ? 'Ver só as maiores' : `Ver as ${vistos.length} categorias`}</button>}</>}
    </section>
  )
}

function Lados({ gastos, base, moeda, est, inicial }: { gastos: Lancamento[]; base: Vista['base']; moeda: Moeda; est: Estado[]; inicial: number }) {
  const [sel, setSel] = useState(inicial), [ponta, setPonta] = useState<number | null>(null), m = ponta ?? sel, dono = new Map(base.contas.map(c => [c.id, c.titular]))
  const [p, e] = (['pessoal', 'empresa'] as const).map(t => porMes(gastos.filter(l => dono.get(l.conta_id) === t)).map(x => -x || 0))
  if (!e.some(x => x)) return null
  const itens = [{ nome: 'Pessoal', cor: 'cor-pessoal', v: p }, { nome: 'Empresa', cor: 'cor-empresa', v: e }]
  return (
    <section className="cartao g12"><h2>Gastos pessoais e da empresa</h2><Legenda itens={itens} parcial={est.includes('parcial')} />
      <Colunas titulo="Gastos pessoais e da empresa em cada mês" series={itens} empilhar estados={est} moeda={moeda} escolhido={m} escolher={setSel} apontar={setPonta} />
      <Leitura titulo={`${MESES[m]}${est[m] === 'parcial' ? ', ainda incompleto' : ''}`} itens={[...itens.map(i => ({ nome: i.nome, cor: i.cor, valor: dinheiro(i.v[m], moeda, true) })), { nome: 'Juntos', valor: dinheiro(p[m] + e[m], moeda, true) }]} />
      <Tabela cab={['Mês', 'Pessoal', 'Empresa']} linhas={MESES.flatMap((n, i) => est[i] === 'futuro' ? [] : [[n, dinheiro(p[i], moeda), dinheiro(e[i], moeda)]])} />
    </section>
  )
}
