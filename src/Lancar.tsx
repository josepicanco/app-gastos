import { useState } from 'react'
import { Folha, Opcoes } from './ui'
import type { Base } from './lib/api'
import { registrarSaque, salvarManual, mudarManual, apagarManual, classificarNoBanco } from './lib/api'
import type { Conta } from './lib/tipos'
import { padraoDe } from './lib/classificar'
import { grupos, temSubs } from './lib/grupos'
import { diaBR, dinheiro, hoje, lerValor, SIMBOLO } from './lib/dinheiro'
import type { Lancamento, Moeda, Natureza, Titular } from './lib/tipos'

/** Primeiro a categoria, depois a subcategoria. Quem tem uma só já fica escolhida. */
function Categorias({ base, valor, mudar }: { base: Base; valor: string | null; mudar: (v: string | null) => void }) {
  const gs = grupos(base.categorias), [id, setId] = useState(() => gs.find(g => g.subs.some(s => s.id === valor))?.id), g = gs.find(x => x.id === id)
  return (
    <>
      <fieldset className="fichas"><legend>Categoria</legend>
        {gs.map(x => <button key={x.id} type="button" aria-pressed={x.id === id} onClick={() => { if (x.id === id) return; setId(x.id); mudar(x.subs.length === 1 ? x.subs[0].id : null) }}>{x.nome}</button>)}
      </fieldset>
      {g && temSubs(g) && <fieldset className="fichas"><legend>Subcategoria de {g.nome}</legend>
        {g.subs.map(c => <button key={c.id} type="button" aria-pressed={c.id === valor} onClick={() => mudar(c.id)}>{c.nome}</button>)}
      </fieldset>}
    </>
  )
}

/** Contas separadas em pessoal e empresa dentro do seletor. */
export const OpcoesConta = ({ contas }: { contas: Conta[] }) => <>{(['pessoal', 'empresa'] as const).map(t => {
  const cs = contas.filter(c => c.titular === t)
  return cs.length ? <optgroup key={t} label={t === 'pessoal' ? 'Pessoal' : 'Empresa'}>{cs.map(c => <option key={c.id} value={c.id}>{c.nome} ({SIMBOLO[c.moeda]})</option>)}</optgroup> : null
})}</>

export function Lancar({ base, aoFechar, aoSalvar }: { base: Base; aoFechar: () => void; aoSalvar: (moeda: Moeda, data: string, titular: Titular) => void }) {
  const carteiras = base.contas.filter(c => c.tipo === 'dinheiro'), bancos = base.contas.filter(c => c.tipo === 'conta')
  const [modo, setModo] = useState<'gasto' | 'saque' | 'entrada'>('gasto')
  const [conta, setConta] = useState(() => { const g = localStorage.getItem('conta'); return base.contas.some(c => c.id === g) ? g! : carteiras[0]?.id ?? base.contas[0]?.id })
  const [banco, setBanco] = useState(bancos[0]?.id)
  const [valor, setValor] = useState(''), [desc, setDesc] = useState(''), [data, setData] = useState(hoje())
  const [cat, setCat] = useState<string | null>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false)
  const lista = modo === 'saque' ? bancos : base.contas, atual = modo === 'saque' ? banco : conta
  const moeda = base.contas.find(c => c.id === atual)?.moeda ?? 'BRL'

  async function salvar() {
    const v = lerValor(valor)
    if (!v) return setErro('Informe um valor, por exemplo 12,50.')
    if (!data) return setErro('Informe a data.')
    if (modo === 'gasto' && !cat) return setErro('Escolha a categoria e a subcategoria.')
    setErro(''); setOcupado(true)
    try {
      if (modo === 'saque') await registrarSaque(banco, data, v)
      else {
        await salvarManual({ conta_id: conta, data, valor: modo === 'gasto' ? -v : v, natureza: modo === 'gasto' ? 'gasto' : 'receita', categoria_id: modo === 'gasto' ? cat : null,
          descricao: desc.trim() || (modo === 'gasto' ? base.categorias.find(c => c.id === cat)!.nome : 'Entrada') })
        localStorage.setItem('conta', conta)
      }
      aoSalvar(moeda as Moeda, data, base.contas.find(c => c.id === atual)!.titular)
    } catch (e) { setErro((e as Error).message); setOcupado(false) }
  }
  return (
    <Folha titulo="Novo lançamento" aoFechar={aoFechar}>
      <form onSubmit={e => { e.preventDefault(); void salvar() }}>
        <Opcoes rotulo="Tipo" valor={modo} mudar={setModo} itens={[['gasto', 'Saída'], ['saque', 'Saque'], ['entrada', 'Entrada']]} />
        <label className="valor"><span>{SIMBOLO[moeda as Moeda]}</span><input aria-label="Valor" inputMode="decimal" autoFocus placeholder="0,00" value={valor} onChange={e => setValor(e.target.value)} /></label>
        <label>{modo === 'saque' ? 'Saiu de' : modo === 'gasto' ? 'Paguei com' : 'Entrou em'}
          <select value={atual} onChange={e => (modo === 'saque' ? setBanco : setConta)(e.target.value)}>
            <OpcoesConta contas={lista} />
          </select>
        </label>
        {modo === 'gasto' && <Categorias base={base} valor={cat} mudar={setCat} />}
        <div className="lado">
          {modo !== 'saque' && <label>Descrição<input value={desc} maxLength={120} placeholder="Opcional" onChange={e => setDesc(e.target.value)} /></label>}
          <label>Data<input type="date" value={data} max={hoje()} onChange={e => setData(e.target.value)} /></label>
        </div>
        {modo === 'saque' && <small>O valor vai para a sua carteira e não conta como gasto. O gasto aparece quando você lançar o que pagou em dinheiro.</small>}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="principal" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</button>
      </form>
    </Folha>
  )
}

export function Editar({ l, base, aoFechar, aoSalvar }: { l: Lancamento; base: Base; aoFechar: () => void; aoSalvar: () => void }) {
  const conta = base.contas.find(c => c.id === l.conta_id)!, manual = !l.chave && !l.par_id
  const [cat, setCat] = useState(l.categoria_id), [nat, setNat] = useState<Natureza>(l.natureza), [todos, setTodos] = useState(false)
  const [valor, setValor] = useState(Math.abs(l.valor).toFixed(2).replace('.', ',')), [desc, setDesc] = useState(l.descricao), [data, setData] = useState(l.data)
  const viagem = base.viagens.find(v => v.id === l.viagem_id) ?? base.viagens.findLast(v => v.inicio.slice(0, 4) >= l.data.slice(0, 4)), [naViagem, setNaViagem] = useState(!!l.viagem_id)
  const [erro, setErro] = useState(''), [apagar, setApagar] = useState(false), [ocupado, setOcupado] = useState(false)
  const padrao = padraoDe(l.descricao)
  async function rodar(f: () => Promise<unknown>) {
    setErro(''); setOcupado(true)
    try { await f(); aoSalvar() } catch (e) { setErro((e as Error).message); setOcupado(false) }
  }
  async function salvar() {
    const v = lerValor(valor)
    if (manual && (!v || !desc.trim() || !data)) return setErro('Preencha valor, descrição e data.')
    if (nat === 'gasto' && !cat && l.categoria_id) return setErro('Escolha a subcategoria.')
    await rodar(async () => {
      if (manual) await mudarManual(l.id, { valor: Math.sign(l.valor) * v!, descricao: desc.trim(), data })
      if (cat !== l.categoria_id || nat !== l.natureza || todos) await classificarNoBanco(l.id, nat === 'gasto' ? cat : null, nat, todos ? padrao : null)
      const v2 = nat === 'gasto' && naViagem && viagem ? viagem.id : null
      if (v2 !== l.viagem_id) await mudarManual(l.id, { viagem_id: v2 })
    })
  }
  return (
    <Folha titulo={l.descricao} aoFechar={aoFechar}>
      <form onSubmit={e => { e.preventDefault(); void salvar() }}>
        <p className="resumo-lanc"><strong>{dinheiro(l.valor, conta.moeda)}</strong><span>{conta.nome}, {diaBR(l.data)}</span></p>
        {l.nota && <small>{l.nota}</small>}
        {l.aguarda && <small>Valor provisório. Quando a compra aparecer em um extrato, ela entra no lugar deste lançamento.</small>}
        {manual && <><div className="lado"><label>Valor<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} /></label>
          <label>Data<input type="date" value={data} max={hoje()} onChange={e => setData(e.target.value)} /></label></div>
          <label>Descrição<input value={desc} maxLength={120} onChange={e => setDesc(e.target.value)} /></label></>}
        {!l.par_id && <label>Conta como<select value={nat} onChange={e => setNat(e.target.value as Natureza)}>
          <option value="gasto">Saída</option><option value="receita">Entrada</option><option value="repasse">Entre pessoal e empresa</option><option value="transferencia">Não conta, só mudou de lugar</option></select></label>}
        {nat === 'gasto' && <Categorias base={base} valor={cat} mudar={setCat} />}
        {!l.par_id && <label className="marcar"><input type="checkbox" checked={todos} onChange={e => setTodos(e.target.checked)} /><span>Usar também em todos os “{padrao}”, inclusive os próximos</span></label>}
        {nat === 'gasto' && viagem && <label className="marcar"><input type="checkbox" checked={naViagem} onChange={e => setNaViagem(e.target.checked)} /><span>Faz parte da viagem {viagem.nome}</span></label>}
        {erro && <p className="erro" role="alert">{erro}</p>}
        {!l.par_id && <button className="principal" disabled={ocupado}>Salvar</button>}
        {!l.chave && (apagar
          ? <div className="lado"><button type="button" onClick={() => setApagar(false)}>Manter</button><button type="button" className="perigo" disabled={ocupado} onClick={() => void rodar(() => apagarManual(l))}>Apagar de vez</button></div>
          : <button type="button" className="texto perigo" onClick={() => setApagar(true)}>Apagar lançamento</button>)}
      </form>
    </Folha>
  )
}
