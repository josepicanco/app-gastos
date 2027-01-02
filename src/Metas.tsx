import { useMemo, useState } from 'react'
import { apagarPlano, definirLimite, salvarPlano, type Base } from './lib/api'
import { SEM } from './lib/assuntos'
import { dinheiro, hoje, lerValor, MESES } from './lib/dinheiro'
import { grupos, temSubs } from './lib/grupos'
import { falta, planoDoAno, somar, total, type DoPlano, type Item, type Linha } from './lib/plano'
import type { Lancamento, Plano } from './lib/tipos'
import { Colunas, Legenda } from './Graficos'
import { Folha, Icone, Opcoes } from './ui'

const real = (v: number) => dinheiro(Math.round(v), 'BRL', true).replace(/,00$/, '')
const exato = (v: number) => dinheiro(v, 'BRL')
const TIPOS: [Plano['tipo'], string][] = [['certo', 'Valor certo'], ['suposicao', 'Suposição'], ['fora', 'Ainda não decidido']]
const campo = (v: number) => v.toFixed(2).replace('.', ',')
const curto = (m: number) => MESES[m].slice(0, 3)
/** Em que meses um item cai: "de fevereiro a novembro". */
function quando(v: number[]) { const ms = v.flatMap((x, m) => x ? [m] : []); return ms.length === 12 ? 'todo mês' : ms.length === 1 ? `em ${MESES[ms[0]]}` : `de ${MESES[ms[0]]} a ${MESES[ms[ms.length - 1]]}` }
const porVez = (i: Item) => { const v = i.meses.filter(x => x); return v.every(x => x === v[0]) ? v[0] : null }

/** Gastos do ano, mês a mês: o mesmo mês do ano anterior, a previsão, a meta e o que já saiu. */
export function Metas({ ano, gastos, receitas, base, erro, tentar, abrirCategoria, aoMudar }: { ano: number; gastos: Lancamento[] | null; receitas: Lancamento[] | null; base: Base; erro: string; tentar: () => void; abrirCategoria: (id: string) => void; aoMudar: () => Promise<void> }) {
  const dia = hoje(), p = useMemo(() => gastos && receitas ? planoDoAno(base, gastos, receitas, ano, dia) : null, [base, gastos, receitas, ano, dia])
  const [escolhido, setMes] = useState<number | null>(null), [ponta, setPonta] = useState<number | null>(null), [aberta, setAberta] = useState<string | null>(null), [edita, setEdita] = useState<Partial<Plano> | null>(null)
  if (erro) return <p className="erro" role="alert">{erro} <button className="texto" onClick={tentar}>Tentar de novo</button></p>
  if (!p) return <p className="vazio" role="status">Carregando…</p>
  const m = escolhido ?? p.mes, tudo = total(p.linhas), t = total(p.linhas.filter(l => !l.aparte)), viagens = total(p.linhas.filter(l => l.aparte)), passou = (i: number) => `${ano}-${String(i + 1).padStart(2, '0')}` <= dia.slice(0, 7), eco = t.antes[m] - t.meta[m]
  const gs = [...grupos(base.categorias), { id: SEM, nome: 'Sem categoria', subs: [{ id: SEM, nome: 'Sem categoria', ordem: 0 }] }].flatMap(g => { const ls = g.subs.flatMap(s => p.linhas.find(l => l.id === s.id) ?? []); return ls.length ? [{ g, ls, soma: total(ls, g.id, g.nome) }] : [] }).sort((a, b) => somar(b.soma.previsto) - somar(a.soma.previsto))
  const linha = p.linhas.find(l => l.id === aberta), andar = (d: number) => setMes(Math.min(11, Math.max(0, m + d)))
  const guarda = async () => { setEdita(null); await aoMudar() }
  return (
    <div className="grade-mes metas">
      <div className="pilha">
        <section className="cartao total">
          <div className="cab mes-plano"><button className="icone" aria-label="Mês anterior" disabled={m === 0} onClick={() => andar(-1)}><Icone n="ant" /></button><h2 className="cap">{MESES[m]} de {ano}</h2><button className="icone" aria-label="Próximo mês" disabled={m === 11} onClick={() => andar(1)}><Icone n="prox" /></button></div>
          <p>Meta de gasto no mês</p><strong>{real(tudo.meta[m])}</strong>
          {viagens.meta[m] > 0 && <p>Inclui {real(viagens.meta[m])} de viagens e festas, que ficam fora da comparação abaixo.</p>}
          <dl className="placar"><div><dt>Em {curto(m)}. de {ano - 1}</dt><dd>{real(t.antes[m])}</dd></div><div><dt>Previsto</dt><dd>{real(t.previsto[m])}</dd></div><div><dt>Meta</dt><dd className="mais">{real(t.meta[m])}</dd></div><div><dt>{passou(m) ? 'Já gasto' : 'Gasto'}</dt><dd className={t.real[m] > t.meta[m] ? 'perigo' : ''}>{passou(m) ? real(t.real[m]) : 'ainda não'}</dd></div></dl>
          <p className="menor">{eco >= 0 ? `Com a meta, sai ${real(eco)} a menos que em ${MESES[m]} de ${ano - 1}.` : `Mesmo com a meta, sai ${real(-eco)} a mais que em ${MESES[m]} de ${ano - 1}.`}{t.pontual[m] > 0 ? ` Fora da comparação ficaram ${real(t.pontual[m])} que aconteceram uma vez só naquele mês.` : ''}</p>
          <p className="menor">Do previsto, {real(t.certo[m])} é valor certo, {real(t.media[m])} é a média de {ano - 1} e {real(t.suposto[m])} é suposição.</p>
        </section>
        <section className="cartao"><h2>{ano} mês a mês</h2>
          <Legenda itens={[{ nome: `${ano - 1}`, cor: 'cor-antes' }, { nome: 'Previsto', cor: 'cor-saiu' }, { nome: 'Meta', cor: 'cor-entrou' }]} />
          <Colunas titulo={`Gasto de ${ano - 1}, previsão e meta em cada mês de ${ano}`} series={[{ nome: `${ano - 1}`, cor: 'cor-antes', v: t.antes }, { nome: 'Previsto', cor: 'cor-saiu', v: t.previsto }, { nome: 'Meta', cor: 'cor-entrou', v: t.meta }]} estados={MESES.map(() => 'completo' as const)} moeda="BRL" escolhido={ponta ?? m} escolher={setMes} apontar={setPonta} />
          {ponta !== null && ponta !== m ? <p className="menor"><span className="cap">{MESES[ponta]}</span>: {real(t.antes[ponta])} em {ano - 1}, {real(t.previsto[ponta])} previstos, meta de {real(t.meta[ponta])}.</p> : <p className="menor">Toque em um mês para abrir. Pessoal e empresa juntos, sem viagens, festas e o que aconteceu uma vez só.</p>}
        </section>
        <Ganhar {...{ p, m, aoMudar, editar: setEdita }} />
      </div>
      <div className="pilha">
        <section className="cartao"><h2>Categorias em {MESES[m]}</h2><p className="menor">Toque em uma para ver as subcategorias e mudar a meta.</p>
          <div>{gs.map(({ g, ls, soma }) => temSubs(g) ? <details key={g.id} className="bloco plano"><summary><Numeros {...{ l: soma, m, ano }} passou={passou(m)} /><Icone n="prox" /></summary>
            <ul className="subs">{ls.sort((a, b) => somar(b.previsto) - somar(a.previsto)).map(l => <li key={l.id}><button onClick={() => setAberta(l.id)}><Numeros {...{ l, m, ano }} passou={passou(m)} /><Icone n="prox" /></button></li>)}</ul></details>
            : <div key={g.id} className="bloco plano"><button onClick={() => setAberta(ls[0].id)}><Numeros {...{ l: ls[0], m, ano }} passou={passou(m)} /><Icone n="prox" /></button></div>)}</div>
          {p.semCotacao && <p className="menor">Gasto em outra moeda sem cotação não entrou na conta.</p>}
        </section>
        <section className="cartao"><h2>Meta por mês, na média do ano</h2>
          <div className="tabela"><div><table><thead><tr><th scope="col">Categoria</th><th scope="col">{ano - 1}</th><th scope="col">Meta</th><th scope="col">Economia</th></tr></thead>
            <tbody>{[...gs.map(x => x.soma).filter(l => !l.aparte), { ...t, nome: 'Total sem viagens e festas' }].map(l => { const a = somar(l.antes) / 12, b = somar(l.meta) / 12; return <tr key={l.nome}><th scope="row">{l.nome}</th><td>{real(a)}</td><td>{real(b)}</td><td className={a - b >= 0 ? 'mais' : 'perigo'}>{real(a - b)}</td></tr> })}</tbody></table></div></div>
          <small>Economia negativa quer dizer que a categoria vai custar mais que em {ano - 1}. Dívida que acaba durante o ano também aparece como economia.{somar(viagens.meta) > 0 ? ` Viagens e festas ficam à parte: ${real(somar(viagens.antes))} em ${ano - 1} e meta de ${real(somar(viagens.meta))} em ${ano}.` : ''}</small>
        </section>
        <Itens {...{ p, base, editar: setEdita }} />
      </div>
      {linha && <Sub key={linha.id} {...{ l: linha, p, m, ano, aoMudar, editar: setEdita }} ver={() => { setAberta(null); abrirCategoria(linha.id) }} aoFechar={() => setAberta(null)} />}
      {edita && <EditarItem key={edita.id ?? 'novo'} {...{ i: edita, base, ano }} aoFechar={() => setEdita(null)} aoSalvar={guarda} />}
    </div>
  )
}

function Numeros({ l, m, ano, passou }: { l: Linha; m: number; ano: number; passou: boolean }) {
  const meta = l.meta[m], gasto = l.real[m], estourou = passou && gasto > meta + .5
  return (
    <span className="numeros"><span className="nome">{l.nome}</span>
      <span className="quatro"><span><small>{ano - 1}</small>{real(l.antes[m])}</span><span><small>Previsto</small>{real(l.previsto[m])}</span><span><small>Meta</small><b>{real(meta)}</b></span><span><small>Gasto</small>{passou ? <b className={estourou ? 'perigo' : ''}>{real(gasto)}</b> : '–'}</span></span>
      {passou && <span className="barra" aria-hidden="true"><i className={estourou ? 'passou' : ''} style={{ width: `${Math.min(100, Math.max(0, meta ? gasto / meta * 100 : gasto > 0 ? 100 : 0))}%` }} /></span>}
    </span>
  )
}

/** Quanto precisa entrar por fora das entradas esperadas para pagar a meta e os planos marcados. */
function Ganhar({ p, m, aoMudar, editar }: { p: DoPlano; m: number; aoMudar: () => Promise<void>; editar: (i: Partial<Plano>) => void }) {
  const f = falta(p), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), fora = p.itens.filter(i => i.tipo === 'fora' && i.plano), certas = p.entradas.filter(e => e.tipo !== 'fora'), talvez = p.entradas.filter(e => e.tipo === 'fora')
  const marcar = async (i: Item) => { setErro(''); setOcupado(true); try { await salvarPlano({ na_meta: !i.plano!.na_meta }, i.id); await aoMudar() } catch (e) { setErro((e as Error).message) } setOcupado(false) }
  const media = somar(p.outrasAntes) / 12, aperto = f.sobra.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v).slice(0, 3)
  if (!certas.length) return null
  return (
    <section className="cartao total ganhar"><h2>Quanto outros clientes precisam trazer</h2>
      <p>Por mês, na média do ano, para pagar tudo abaixo</p><strong>{real(f.sem)}</strong>
      {f.sem > 0 && talvez.length > 0 && <p>Se também vier {talvez.map(t => `${t.descricao}, ${real(t.total / 12)} por mês`).join(' e ')}, cai para <b>{real(f.com)}</b> por mês.</p>}
      <ul className="lista-simples">
        <li><span>Gastos com a meta</span><span>{real((somar(f.meta) - somar(f.aparte)) / 12)}</span></li>
        {somar(f.aparte) > 0 && <li><span>Viagens e festas</span><span>{real(somar(f.aparte) / 12)}</span></li>}
        <li><span>Planos marcados abaixo</span><span>{real(somar(f.extras) / 12)}</span></li>
        {certas.map(e => <li key={e.id}><span>{e.descricao}<small className="linha">{e.tipo === 'suposicao' ? 'Suposição, ' : ''}{quando(e.meses)}</small></span><span><button className="texto" onClick={() => editar(e.plano!)} aria-label={`Mudar ${e.descricao}`}>−{real(e.total / 12)}</button></span></li>)}
      </ul>
      <p className="menor">Em {p.ano - 1}, outros clientes e entradas avulsas trouxeram {real(media)} por mês.{somar(p.outras) > 0 ? ` Em ${p.ano}, já vieram ${real(somar(p.outras))}.` : ''} O saldo que já está nas contas não foi usado aqui.</p>
      {fora.length > 0 && <><h3>O que mais você quer pagar com isso</h3><ul className="marcas">{fora.map(i => <li key={i.id}><label className="marcar"><input type="checkbox" checked={i.plano!.na_meta} disabled={ocupado} onChange={() => void marcar(i)} /><span>{i.descricao}<small className="linha">{real(i.total)} no ano, {quando(i.meses)}</small></span></label></li>)}</ul></>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <h3>Meses mais apertados</h3><p className="menor">Entradas esperadas menos a meta e os planos marcados, sem nada por fora.</p>
      <ul className="lista-simples">{aperto.map(({ v, i }) => <li key={i}><span className="cap">{MESES[i]}</span><span className={v < 0 ? 'perigo' : ''}>{real(v)}</span></li>)}</ul>
      <details className="tabela"><summary>Ver os 12 meses</summary><div><table><thead><tr><th scope="col">Mês</th><th scope="col">Entra</th><th scope="col">Meta</th><th scope="col">Planos</th><th scope="col">Resultado</th></tr></thead><tbody>{MESES.map((n, i) => <tr key={n} className={i === m ? 'sim' : ''}><th scope="row">{n}</th><td>{real(f.entra[i])}</td><td>{real(f.meta[i])}</td><td>{real(f.extras[i])}</td><td className={f.sobra[i] < 0 ? 'perigo' : ''}>{real(f.sobra[i])}</td></tr>)}</tbody></table></div></details>
    </section>
  )
}

/** De onde vêm os números que não são média. */
function Itens({ p, base, editar }: { p: DoPlano; base: Base; editar: (i: Partial<Plano>) => void }) {
  const nome = new Map(base.categorias.map(c => [c.id, c.nome])), todos = [...p.entradas, ...p.itens]
  return (
    <section className="cartao itens"><div className="cab"><h2>O que entrou na conta</h2><button onClick={() => editar({})}>Acrescentar</button></div>
      <p className="menor">Toque em um item para mudar o valor. O resto é a média de {p.ano - 1}, sem o que aconteceu uma vez só.</p>
      {TIPOS.map(([tipo, titulo]) => { const v = todos.filter(i => i.tipo === tipo); return v.length > 0 && <div key={tipo} className="dia"><h3>{titulo}</h3>
        <ul className="vem">{v.map(i => { const c = <><span className="desc">{i.descricao}<small>{[i.categoria_id ? nome.get(i.categoria_id) : 'Entrada', quando(i.meses), i.nota].filter(Boolean).join('. ')}</small></span><span className={`num ${i.categoria_id ? '' : 'entra'}`}>{real(porVez(i) ?? i.total)}<small>{porVez(i) ? i.meses.filter(x => x).length > 1 ? 'por mês' : 'uma vez' : 'no ano'}</small></span></>; return <li key={i.id}>{i.plano ? <button onClick={() => editar(i.plano!)}>{c}</button> : <div>{c}</div>}</li> })}</ul></div> })}
    </section>
  )
}

function Sub({ l, p, m, ano, aoMudar, editar, ver, aoFechar }: { l: Linha; p: DoPlano; m: number; ano: number; aoMudar: () => Promise<void>; editar: (i: Partial<Plano>) => void; ver: () => void; aoFechar: () => void }) {
  const [erro, setErro] = useState(''), [salvo, setSalvo] = useState(''), [ocupado, setOcupado] = useState(false), itens = p.itens.filter(i => i.categoria_id === l.id && i.tipo !== 'fora' && i.meses[m]), par = p.parcelas.get(l.id)?.[m] ?? 0
  async function salvar(f: FormData) {
    const t = String(f.get('meta')).trim(), v = t ? lerValor(t) : null
    if (t && !v) return setErro('Informe um valor, por exemplo 800,00.')
    setErro(''); setSalvo(''); setOcupado(true)
    try { await definirLimite(l.id, 'BRL', v); await aoMudar(); setSalvo(v ? 'Meta salva. Vale para todos os meses.' : 'Sem meta: vale a previsão.') } catch (e) { setErro((e as Error).message) }
    setOcupado(false)
  }
  return (
    <Folha titulo={l.nome} aoFechar={aoFechar}>
      <div className="total"><p>Previsto em {MESES[m]} de {ano}</p><strong>{exato(l.previsto[m])}</strong></div>
      <ul className="lista-simples">
        {itens.map(i => <li key={i.id}><span>{i.descricao}<small className="linha">{i.tipo === 'certo' ? 'Valor certo' : 'Suposição'}{i.nota ? `. ${i.nota}` : ''}</small></span><span>{i.plano ? <button className="texto" aria-label={`Mudar ${i.descricao}`} onClick={() => { aoFechar(); editar(i.plano!) }}>{exato(i.meses[m])}</button> : exato(i.meses[m])}</span></li>)}
        {par > 0 && <li><span>Parcelas de compras já feitas<small className="linha">Valor certo</small></span><span>{exato(par)}</span></li>}
        {l.media[m] > 0 && <li><span>{par > 0 ? `O resto, até a média de ${ano - 1}` : `Média de ${ano - 1}`}<small className="linha">Sem o que aconteceu uma vez só{itens.length ? ' e sem repetir o que está acima' : ''}</small></span><span>{exato(l.media[m])}</span></li>}
      </ul>
      {l.id === SEM || l.fixa ? <p className="menor">{l.id === SEM ? 'Dê uma categoria a esses gastos para pôr uma meta neles.' : 'Aqui são contas certas ou planos à parte, então a meta acompanha a previsão.'}</p> : <form onSubmit={e => { e.preventDefault(); void salvar(new FormData(e.currentTarget)) }}>
        <label>Meta por mês<input name="meta" inputMode="decimal" placeholder="Sem meta" defaultValue={l.teto ? campo(l.teto) : ''} /></label>
        {l.teto !== null && l.certo[m] > l.teto && <p className="aviso-viagem">Em {MESES[m]}, o que já está comprometido passa da sua meta, então ela sobe para {exato(l.certo[m])} só nesse mês.</p>}
        {l.teto !== null && l.teto > l.previsto[m] && <p className="menor">Em {MESES[m]}, a previsão é menor que essa meta, então vale a previsão.</p>}
        <p className={erro ? 'erro' : 'salvo'} role="status">{erro || salvo}</p><button className="principal" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar meta'}</button></form>}
      <div className="tabela"><div><table><thead><tr><th scope="col">Mês</th><th scope="col">{ano - 1}</th><th scope="col">Previsto</th><th scope="col">Meta</th><th scope="col">Gasto</th></tr></thead><tbody>{MESES.map((n, i) => <tr key={n} className={i === m ? 'sim' : ''}><th scope="row">{n}</th><td>{real(l.antes[i])}</td><td>{real(l.previsto[i])}</td><td>{real(l.meta[i])}</td><td>{l.real[i] ? real(l.real[i]) : '–'}</td></tr>)}</tbody></table></div></div>
      {somar(l.pontual) > 0 && <p className="menor">Ficaram fora de {ano - 1}, por terem acontecido uma vez só: {exato(somar(l.pontual))}.</p>}
      <button onClick={ver}>Ver os lançamentos</button>
    </Folha>
  )
}

function EditarItem({ i, base, ano, aoFechar, aoSalvar }: { i: Partial<Plano>; base: Base; ano: number; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const [tipo, setTipo] = useState<Plano['tipo']>(i.tipo ?? 'suposicao'), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false)
  const fazer = async (f: () => Promise<unknown>) => { setErro(''); setOcupado(true); try { await f(); await aoSalvar() } catch (e) { setErro((e as Error).message); setOcupado(false) } }
  function salvar(f: FormData) {
    const v = lerValor(String(f.get('valor'))), descricao = String(f.get('descricao')).trim(), inicio = `${String(f.get('inicio'))}-01`, meses = Number(f.get('meses')), categoria_id = i.id ? i.categoria_id : String(f.get('categoria')) || null
    if (!v) return setErro('Informe um valor, por exemplo 1.250,00.')
    if (!descricao) return setErro('Informe a descrição.')
    if (!/^\d{4}-\d\d-01$/.test(inicio)) return setErro('Informe o primeiro mês.')
    if (!(Number.isInteger(meses) && meses >= 1 && meses <= 120)) return setErro('Informe em quantos meses, de 1 a 120.')
    void fazer(() => salvarPlano({ valor: v, descricao, inicio, meses, tipo, categoria_id, na_meta: !!categoria_id && tipo === 'fora' && (i.tipo === 'fora' ? !!i.na_meta : true) }, i.id))
  }
  return (
    <Folha titulo={i.id ? 'Mudar item do plano' : 'Novo item do plano'} aoFechar={aoFechar}>
      <form onSubmit={e => { e.preventDefault(); salvar(new FormData(e.currentTarget)) }}>
        <label className="valor"><span>R$</span><input name="valor" aria-label="Valor por mês" inputMode="decimal" placeholder="0,00" defaultValue={i.valor ? campo(i.valor) : ''} /></label>
        <label>Descrição<input name="descricao" maxLength={120} defaultValue={i.descricao} /></label>
        {!i.id && <label>Onde entra<select name="categoria" defaultValue={base.categorias[0]?.id}><option value="">É dinheiro que entra</option>{grupos(base.categorias).map(g => <optgroup key={g.id} label={g.nome}>{g.subs.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</optgroup>)}</select></label>}
        <div className="lado"><label>Primeiro mês<input name="inicio" type="month" placeholder={`${ano}-01`} defaultValue={i.inicio?.slice(0, 7) ?? `${ano}-01`} required /></label><label>Quantos meses<input name="meses" inputMode="numeric" defaultValue={i.meses ?? 12} /></label></div>
        <Opcoes rotulo="Tipo" valor={tipo} mudar={setTipo} itens={[['certo', 'Certo'], ['suposicao', 'Suposição'], ['fora', 'Não decidido']]} />
        {tipo === 'fora' && <small>Fica fora da previsão e da meta de gastos.</small>}
        {i.nota && <small>{i.nota}</small>}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="principal" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</button>
        {i.id && <button type="button" disabled={ocupado} onClick={() => void fazer(() => apagarPlano(i.id!))}>Tirar do plano</button>}
      </form>
    </Folha>
  )
}
