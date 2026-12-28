import { useMemo, useState } from 'react'
import { informarSaldo, salvarManual, salvarPrevisto, salvarPrevistos, type Base } from './lib/api'
import type { Lado } from './lib/analise'
import { diaBR, dinheiro, hoje, lerValor, MESES } from './lib/dinheiro'
import { cheque, datas, maisDias, prever, sugerir, type Evento, type Sugestao } from './lib/previsao'
import type { Conta, Lancamento, Posicao, Previsto } from './lib/tipos'
import { Colunas, SaldoPrevisto, Tabela } from './Graficos'
import { OpcoesConta } from './Lancar'
import { Folha, Opcoes } from './ui'

const real = (v: number) => dinheiro(v, 'BRL'), curta = (d: string) => diaBR(d).slice(0, 5)
const doLado = (base: Base, lado: Lado) => base.contas.filter(c => c.moeda === 'BRL' && (lado === 'tudo' || c.titular === lado))
const calcular = (base: Base, lado: Lado, dias: number) => prever({ ...base, contas: doLado(base, lado), ls: base.recentes, hoje: hoje(), ate: maisDias(hoje(), dias) })
const quandoCai = (d: string) => d === hoje() ? 'hoje' : `em ${curta(d)}`

/** Na primeira tela: só aparece quando alguma conta está ou vai ficar negativa. */
export function Aviso({ base, lado, abrir }: { base: Base; lado: Lado; abrir: () => void }) {
  const ruins = useMemo(() => calcular(base, lado, 30).contas.filter(c => c.primeiro), [base, lado])
  if (!ruins.length) return null
  return (
    <section className="cartao alarme"><h2 className="perigo">Conta no negativo</h2>
      <ul className="saldos">{ruins.map(c => <li key={c.conta.id}><span>{c.conta.nome}<small>{c.hoje < 0 ? 'Está negativa agora' : `Fica negativa ${quandoCai(c.primeiro!)}`}</small></span><b className="perigo">{real(c.menor)}</b></li>)}</ul>
      <button onClick={abrir}>Ver previsão</button>
    </section>
  )
}

/** A meta: nenhuma conta usando o cheque especial. Mostra quanto ele foi usado e quanto custou no ano. */
export function Meta({ base, ls, inicio, fim, lado, ano }: { base: Base; ls: Lancamento[]; inicio: Posicao[]; fim: Posicao[]; lado: Lado; ano: number }) {
  const [m, setM] = useState<number | null>(null), [ponta, setPonta] = useState<number | null>(null), ate = `${ano}-12-31` < hoje() ? `${ano}-12-31` : hoje()
  const usos = doLado(base, lado).filter(c => c.tipo === 'conta').flatMap(c => { const p = inicio.find(x => x.conta_id === c.id); const ultima = fim.find(x => x.conta_id === c.id)?.base_data ?? ate; const u = p?.saldo == null ? null : cheque(ls, c, p.saldo, ano, ultima < ate && ultima > `${ano}-01-01` ? ultima : ate); return u ? [u] : [] })
  if (!usos.length && lado === 'empresa') return null
  const juros = usos.reduce((s, u) => s + Math.round(u.juros * 100), 0) / 100, porMes = MESES.map((_, i) => usos.reduce((s, u) => s + Math.round(u.porMes[i] * 100), 0) / 100), agora = usos.filter(u => u.agora < 0), sel = ponta ?? m
  return (
    <section className={`cartao meta ${agora.length ? 'alarme' : ''}`}><h2>Meta: não usar o cheque especial</h2>
      {agora.length ? agora.map(u => <p key={u.conta.id} className="perigo"><b>{u.conta.nome} está {real(-u.agora)} no negativo.</b></p>)
        : usos.length ? usos.filter(u => u.ultimo).map(u => <p key={u.conta.id} className="salvo"><b>{u.conta.nome} está fora do cheque especial desde {curta(maisDias(u.ultimo, 1))}.</b></p>)
        : <p className="salvo"><b>Nenhuma conta ficou negativa em {ano}.</b></p>}
      {usos.map(u => <dl key={u.conta.id} className="placar"><div><dt>Dias no negativo em {ano}</dt><dd>{u.dias}</dd></div><div><dt>Pior saldo, em {curta(u.quando)}</dt><dd className="perigo">{real(u.menor)}</dd></div></dl>)}
      {juros > 0 && <><p>Custou <b>{real(juros)}</b> em juros, mora e IOF no ano.</p>
        <Colunas titulo={`Juros do cheque especial em cada mês de ${ano}`} series={[{ nome: 'Juros', cor: 'cor-saiu', v: porMes }]} estados={MESES.map((_, i) => `${ano}-${String(i + 1).padStart(2, '0')}` > hoje().slice(0, 7) ? 'futuro' : 'completo')} moeda="BRL" escolhido={sel} escolher={setM} apontar={setPonta} altura={150} />
        <p className="menor">{sel !== null ? `Cobrado em ${MESES[sel]}: ${real(porMes[sel])}.` : 'Os juros de um mês são cobrados no começo do mês seguinte.'}</p></>}
    </section>
  )
}

export function Previsao({ base, lado, ano, doAno, aoMudar }: { base: Base; lado: Lado; ano: number; doAno: { ls: Lancamento[]; inicio: Posicao[]; fim: Posicao[] }; aoMudar: () => Promise<void> }) {
  const [dias, setDias] = useState<'30' | '60' | '90'>('30'), [aberto, setAberto] = useState<{ p?: Previsto; data?: string } | null>(null), [ver, setVer] = useState<Evento | null>(null)
  const contas = useMemo(() => doLado(base, lado), [base, lado]), pr = useMemo(() => calcular(base, lado, +dias), [base, lado, dias]), sug = useMemo(() => sugerir(base.recentes, contas, base.importacoes, base.previstos, hoje()), [base, contas])
  const nome = new Map(base.contas.map(c => [c.id, c])), ate = maisDias(hoje(), +dias), ruins = pr.contas.filter(c => c.primeiro), menor = pr.dias.reduce((a, b) => b.total < a.total ? b : a, pr.dias[0]), ids = new Set(contas.map(c => c.id))
  const total = new Map(pr.dias.map(d => [d.data, d.total])), quais = [...new Set(pr.eventos.map(e => e.data))]
  const cadastrados = base.previstos.filter(p => p.situacao === 'ativo' && (ids.has(p.conta_id) || (p.para_conta_id && ids.has(p.para_conta_id)))).map(p => ({ p, proxima: datas(p, hoje(), maisDias(hoje(), 4000))[0] })).filter(x => x.proxima)
  const fecha = async () => { setAberto(null); setVer(null); await aoMudar() }
  const temRenda = cadastrados.some(x => x.p.valor > 0 && !x.p.para_conta_id)
  return (
    <div className="grade-mes previa">
      <div className="pilha">
        <Opcoes rotulo="Período" valor={dias} mudar={setDias} itens={[['30', '30 dias'], ['60', '60 dias'], ['90', '90 dias']]} />
        <section className={`cartao total ${ruins.length ? 'alarme' : ''}`}><h2>Menor saldo até {curta(ate)}</h2>
          {pr.contas.length ? <><strong className={menor.total < 0 ? 'perigo' : ''}>{real(menor.total)}</strong>
            <p>{menor.data === hoje() && menor.total === pr.hoje ? 'É o que há hoje nas contas somadas.' : `Somando as contas, ${quandoCai(menor.data)}. Hoje há ${real(pr.hoje)}.`}</p>
            <SaldoPrevisto titulo={`Saldo previsto dia a dia até ${curta(ate)}`} dias={pr.dias} rotulo={curta} />
            <Tabela cab={['Dia', 'Saldo previsto']} linhas={quais.map(d => [curta(d), real(total.get(d)!)])} /></> : <p>Informe o saldo de uma conta para ver a previsão.</p>}
          {!temRenda && <p className="menor">Ainda não há nenhuma entrada prevista, então a conta só mostra o que sai.</p>}
        </section>
        {pr.contas.length > 0 && <section className="cartao"><h2>Conta por conta</h2>
          <ul className="saldos">{pr.contas.map(c => <li key={c.conta.id}><span>{c.conta.nome}<small className={c.primeiro ? 'perigo' : ''}>{c.primeiro ? c.hoje < 0 ? `Está negativa. Coloque ${real(-c.menor)} até ${curta(c.quando)}.` : `Fica negativa ${quandoCai(c.primeiro)}. Coloque ${real(-c.menor)} até ${curta(c.quando)}.` : `Não fica negativa até ${curta(ate)}`}</small></span><b>{real(c.hoje)}</b></li>)}</ul>
          {pr.semSaldo.length > 0 && <p className="menor">Fora da previsão, sem saldo informado: {pr.semSaldo.map(c => c.nome).join(', ')}.</p>}
        </section>}
        <Meta {...{ base, inicio: doAno.inicio, fim: doAno.fim, lado, ano }} ls={doAno.ls} />
      </div>
      <div className="pilha">
        <section className="cartao"><div className="cab"><h2>O que vem</h2><button className="principal" onClick={() => setAberto({})}>Acrescentar</button></div>
          <p className="menor">Isto é previsão: não entra nos seus gastos.</p>
          {!pr.eventos.length && <p className="vazio">Nada previsto até {curta(ate)}.</p>}
          {quais.map(d => <div key={d} className="dia"><h3>{d === hoje() ? 'Hoje' : `${+d.slice(8)} de ${MESES[+d.slice(5, 7) - 1]}`}</h3>
            <ul className="vem">{pr.eventos.filter(e => e.data === d).map((e, i, v) => <li key={i}><button onClick={() => e.previsto ? setAberto({ p: e.previsto, data: e.vence ?? e.data }) : setVer(e)}>
              <span className="desc">{e.nome}<small>{[nome.get(e.conta_id)?.nome, e.detalhe, e.atrasado && e.vence ? `venceu em ${curta(e.vence)}` : ''].filter(Boolean).join(', ')}</small></span>
              <span className={`num ${e.valor > 0 ? 'entra' : ''}`}>{e.valor > 0 ? '+' : ''}{real(e.valor)}{i === v.length - 1 && <small className={total.get(d)! < 0 ? 'perigo' : ''}>fica {real(total.get(d)!)}</small>}</span></button></li>)}</ul></div>)}
        </section>
        {sug.length > 0 && <Sugestoes {...{ sug, base, aoMudar }} />}
        {cadastrados.length > 0 && <section className="cartao depois-meta"><h2>Previstos cadastrados</h2>
          <ul className="vem">{cadastrados.map(({ p, proxima }) => <li key={p.id}><button onClick={() => setAberto({ p, data: proxima })}><span className="desc">{p.descricao}<small>{nome.get(p.conta_id)?.nome}{p.para_conta_id ? ` para ${nome.get(p.para_conta_id)?.nome}` : ''}, {p.tipo === 'estimativa' ? 'por mês' : p.mensal ? `todo mês, próximo em ${curta(proxima)}${p.vezes ? `, ${restam(p, proxima)} vezes` : ''}` : `em ${curta(proxima)}`}</small></span><span className={`num ${p.valor > 0 ? 'entra' : ''}`}>{real(p.valor)}</span></button></li>)}</ul></section>}
      </div>
      {aberto && <Editar key={aberto.p?.id ?? 'novo'} {...{ base, lado, ...aberto }} aoFechar={() => setAberto(null)} aoSalvar={fecha} />}
      {ver && <Detalhe e={ver} conta={nome.get(ver.conta_id)!} aoFechar={() => setVer(null)} aoSalvar={fecha} />}
    </div>
  )
}
const restam = (p: Previsto, desde: string) => datas({ ...p, pulados: [] }, desde, '2199-12-31').length

function Sugestoes({ sug, base, aoMudar }: { sug: Sugestao[]; base: Base; aoMudar: () => Promise<void> }) {
  const [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), [tudo, setTudo] = useState(false), nome = new Map(base.contas.map(c => [c.id, c.nome]))
  const guardar = async (ss: Sugestao[], situacao: Previsto['situacao']) => {
    setOcupado(true); setErro('')
    try { await salvarPrevistos(ss.map(s => ({ conta_id: s.conta_id, descricao: s.descricao.slice(0, 120), valor: s.valor, tipo: s.tipo, inicio: s.inicio, padrao: s.padrao, situacao }))); await aoMudar() } catch (e) { setErro((e as Error).message) }
    setOcupado(false)
  }
  return (
    <section className="cartao"><h2>Achei no seu histórico</h2><p className="menor">Aceite o que deve entrar na previsão. Dá para mudar o valor e a data depois.</p>
      <ul className="sugestoes">{sug.slice(0, tudo ? undefined : 6).map(s => <li key={s.chave}><div className="linha-sug"><span className="desc">{s.descricao}<small>{nome.get(s.conta_id)}, {s.tipo === 'estimativa' ? 'por mês' : `próximo em ${curta(s.inicio)}`}. {s.porque}.</small></span><b className="num">{real(s.valor)}</b></div>
        <div className="acoes"><button disabled={ocupado} onClick={() => void guardar([s], 'ativo')} aria-label={`Aceitar ${s.descricao}`}>Aceitar</button><button className="texto" disabled={ocupado} onClick={() => void guardar([s], 'recusado')} aria-label={`Não usar ${s.descricao}`}>Não usar</button></div></li>)}</ul>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="acoes">{sug.length > 6 && !tudo && <button className="texto" onClick={() => setTudo(true)}>Ver as {sug.length}</button>}{sug.length > 1 && <button disabled={ocupado} onClick={() => void guardar(sug, 'ativo')}>Aceitar todas</button>}</div>
    </section>
  )
}

function Editar({ base, lado, p, data, aoFechar, aoSalvar }: { base: Base; lado: Lado; p?: Previsto; data?: string; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const contas = base.contas.filter(c => c.moeda === 'BRL' && c.tipo !== 'dinheiro'), bancos = contas.filter(c => c.tipo === 'conta'), estima = p?.tipo === 'estimativa'
  const [modo, setModo] = useState<'sai' | 'entra' | 'passa'>(p?.para_conta_id ? 'passa' : p && p.valor > 0 ? 'entra' : 'sai'), [mensal, setMensal] = useState(p?.mensal ?? false), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false)
  const primeira = (lado === 'tudo' ? bancos : bancos.filter(c => c.titular === lado))[0]?.id ?? bancos[0]?.id
  const fazer = async (f: () => Promise<unknown>) => { setErro(''); setOcupado(true); try { await f(); await aoSalvar() } catch (e) { setErro((e as Error).message); setOcupado(false) } }
  function salvar(f: FormData) {
    const v = lerValor(String(f.get('valor'))), d = estima ? p!.inicio : String(f.get('data')), conta = String(f.get('conta')), para = modo === 'passa' ? String(f.get('para')) : null, vezes = mensal && f.get('vezes') ? Number(f.get('vezes')) : null, descricao = String(f.get('descricao')).trim()
    if (!v) return setErro('Informe um valor, por exemplo 1.250,00.')
    if (!descricao) return setErro('Informe a descrição.')
    if (!d) return setErro('Informe a data.')
    if (para === conta) return setErro('Escolha duas contas diferentes.')
    if (vezes !== null && !(Number.isInteger(vezes) && vezes >= 1 && vezes <= 480)) return setErro('Informe quantas vezes, de 1 a 480.')
    void fazer(() => salvarPrevisto({ conta_id: conta, para_conta_id: para, descricao, valor: modo === 'entra' ? v : -v, inicio: d, mensal: estima || mensal, vezes }, p?.id))
  }
  return (
    <Folha titulo={p ? 'Mudar previsto' : 'Novo previsto'} aoFechar={aoFechar}>
      <form onSubmit={e => { e.preventDefault(); salvar(new FormData(e.currentTarget)) }}>
        {!estima && <Opcoes rotulo="Tipo" valor={modo} mudar={setModo} itens={[['sai', 'Sai'], ['entra', 'Entra'], ['passa', 'Entre contas']]} />}
        <label className="valor"><span>R$</span><input name="valor" aria-label="Valor" inputMode="decimal" placeholder="0,00" autoFocus={!p} defaultValue={p ? Math.abs(p.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''} /></label>
        <label>Descrição<input name="descricao" maxLength={120} defaultValue={p?.descricao} /></label>
        <label>{modo === 'entra' ? 'Entra em' : 'Sai de'}<select name="conta" defaultValue={p?.conta_id ?? primeira}><OpcoesConta contas={modo === 'sai' ? contas : bancos} /></select></label>
        {modo === 'passa' && <label>Vai para<select name="para" defaultValue={p?.para_conta_id ?? bancos.find(c => c.id !== primeira)?.id}><OpcoesConta contas={bancos} /></select></label>}
        {estima ? <small>É quanto você costuma gastar no mês sem data certa. O que já foi gasto desconta dele.</small> : <>
          <Opcoes rotulo="Repete" valor={mensal ? 'mes' : 'uma'} mudar={v => setMensal(v === 'mes')} itens={[['uma', 'Uma vez'], ['mes', 'Todo mês']]} />
          <div className="lado"><label>{mensal ? 'Próxima data' : 'Data'}<input name="data" type="date" defaultValue={data ?? hoje()} required /></label>
            {mensal && <label>Quantas vezes<input name="vezes" inputMode="numeric" placeholder="Sem fim" defaultValue={p?.vezes ? restam(p, data ?? p.inicio) : ''} /></label>}</div></>}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="principal" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</button>
        {p && <div className="acoes">{p.mensal && !estima && data && <button type="button" disabled={ocupado} onClick={() => void fazer(() => salvarPrevisto({ pulados: [...p.pulados, data] }, p.id))}>Tirar só a de {curta(data)}</button>}
          <button type="button" disabled={ocupado} onClick={() => void fazer(() => salvarPrevisto({ fim: maisDias(data && data < hoje() ? data : hoje(), -1) }, p.id))}>{p.vezes ? 'Quitei, encerrar' : 'Encerrar'}</button></div>}
      </form>
    </Folha>
  )
}

/** Fatura e juros são calculados: mostra de onde veio o número e, na fatura fechada, deixa dizer que já foi paga. */
function Detalhe({ e, conta, aoFechar, aoSalvar }: { e: Evento; conta: Conta; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), fechada = e.tipo === 'fatura' && !e.partes?.length
  async function pagar(f: FormData) {
    const d = String(f.get('data')), t = String(f.get('saldo')).trim(), v = !t ? null : /^0+([.,]0*)?$/.test(t) ? 0 : lerValor(t)
    if (!d || d > hoje()) return setErro('Escolha uma data até hoje.')
    if (t && v === null) return setErro('Informe o saldo, por exemplo 1.250,00.')
    setErro(''); setOcupado(true)
    try {
      await salvarManual({ conta_id: conta.id, data: d, descricao: 'Pagamento de fatura', valor: e.valor, natureza: 'transferencia', categoria_id: null })
      if (v !== null) await informarSaldo(conta.id, hoje(), /^[-−]/.test(t) ? -v : v)
      await aoSalvar()
    } catch (x) { setErro((x as Error).message); setOcupado(false) }
  }
  return (
    <Folha titulo={e.nome} aoFechar={aoFechar}>
      <p className="resumo-lanc"><strong>{real(e.valor)}</strong><span>{e.tipo === 'fatura' ? 'Vence' : 'Deve ser cobrado'} em {curta(e.vence ?? e.data)}, {conta.nome}</span></p>
      {e.partes && e.partes.length > 0 && <ul className="saldos">{e.partes.map(p => <li key={p.nome}><span>{p.nome}</span><b>{real(p.valor)}</b></li>)}</ul>}
      {e.tipo === 'juros' && <p>Calculei pelos dias no negativo desde a última cobrança. O valor certo aparece quando o banco cobrar.</p>}
      {fechada && <form onSubmit={x => { x.preventDefault(); void pagar(new FormData(x.currentTarget)) }}><h3>Já pagou esta fatura?</h3>
        <div className="lado"><label>Dia em que pagou<input name="data" type="date" max={hoje()} defaultValue={hoje()} required /></label><label>Saldo de {conta.nome} agora<input name="saldo" inputMode="decimal" placeholder="Opcional" /></label></div>
        <small>Quando o extrato chegar, o app junta este pagamento com o do banco, sem repetir.</small>
        {erro && <p className="erro" role="alert">{erro}</p>}<button className="principal" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Já paguei'}</button></form>}
    </Folha>
  )
}
