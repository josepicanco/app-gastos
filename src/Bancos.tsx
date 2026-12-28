import { useState } from 'react'
import { contasDoItem, desligarBanco, ligarBanco, sincronizar, type Base, type ContaNoBanco, type Sincronia } from './lib/api'
import { diaBR } from './lib/dinheiro'
import type { Ligacao } from './lib/tipos'
import { OpcoesConta } from './Lancar'
import { Folha } from './ui'

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const quando = (t: string) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const dito = (r: Sincronia) => [r.novos ? `${r.novos} ${r.novos > 1 ? 'novos' : 'novo'}` : 'Nada novo', r.ligados ? `${r.ligados} que você já tinha` : ''].filter(Boolean).join(', ') + '.'

export const VELHA = 6 * 3600000 // lê de novo quando a última leitura passou de 6 horas
/** Lê todas as contas ligadas, uma de cada vez. Um banco com problema não impede os outros. */
export async function lerTodas(base: Base, quais = base.ligacoes) {
  const r = new Map<string, Sincronia | string>()
  for (const g of quais) try { r.set(g.conta_id, await sincronizar(base, g)) } catch (e) { r.set(g.conta_id, (e as Error).message) }
  return r
}

export function Bancos({ base, aoMudar }: { base: Base; aoMudar: () => Promise<void> }) {
  const [nova, setNova] = useState(false), [ocupado, setOcupado] = useState(false), [res, setRes] = useState(new Map<string, Sincronia | string>()), [erro, setErro] = useState('')
  const contas = new Map(base.contas.map(c => [c.id, c]))
  const ler = async (quais: Ligacao[]) => { setOcupado(true); setErro(''); const r = await lerTodas(base, quais); setRes(new Map([...res, ...r])); await aoMudar(); setOcupado(false) }
  const desligar = async (g: Ligacao) => { setOcupado(true); setErro(''); try { await desligarBanco(g.conta_id); await aoMudar() } catch (e) { setErro((e as Error).message) } setOcupado(false) }
  return (
    <section className="cartao"><h2>Bancos ligados</h2>
      {!base.ligacoes.length && <p>Ligue um banco pelo Pluggy e o app busca sozinho o que veio depois do último extrato, sem repetir. O app só lê, não movimenta nada.</p>}
      {base.ligacoes.length > 0 && <ul className="saldos">{base.ligacoes.map(g => { const r = res.get(g.conta_id); return (
        <li key={g.conta_id}><span>{contas.get(g.conta_id)?.nome}
          <small>{g.lida_em ? `Lido em ${quando(g.lida_em)}` : 'Ainda não lido'}, vale o banco desde {diaBR(g.corte).slice(0, 5)}</small>
          {typeof r === 'string' ? <small className="perigo" role="alert">{r}</small> : r && <small className="salvo">{dito(r)}{r.antes > 0 && ` O banco tem ${r.antes} de antes de ${diaBR(g.corte).slice(0, 5)} que não ${r.antes > 1 ? 'estão' : 'está'} no extrato.`}{r.sumidos > 0 && ` ${r.sumidos} ${r.sumidos > 1 ? 'sumiram' : 'sumiu'} do banco; confira.`}</small>}
          {typeof r === 'object' && r.problema && <small className="perigo">O banco pediu para você entrar de novo no Pluggy.</small>}
          {typeof r === 'object' && r.vence && Date.parse(r.vence) - Date.now() < 30 * 86400000 && <small className="perigo">A autorização vence em {diaBR(r.vence.slice(0, 10))}. Renove no Pluggy.</small>}</span>
          <button className="texto" disabled={ocupado} aria-label={`Desligar ${contas.get(g.conta_id)?.nome}`} onClick={() => void desligar(g)}>Desligar</button></li>) })}</ul>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="acoes">{base.ligacoes.length > 0 && <button className="principal" disabled={ocupado} onClick={() => void ler(base.ligacoes)}>{ocupado ? 'Lendo…' : 'Atualizar agora'}</button>}<button disabled={ocupado} onClick={() => setNova(true)}>Ligar banco</button></div>
      {nova && <Ligar base={base} aoFechar={() => setNova(false)} aoLigar={async () => { setNova(false); await aoMudar() }} />}
    </section>
  )
}

function Ligar({ base, aoFechar, aoLigar }: { base: Base; aoFechar: () => void; aoLigar: () => Promise<void> }) {
  const [item, setItem] = useState(''), [achou, setAchou] = useState<{ banco: string | null; contas: ContaNoBanco[] } | null>(null), [para, setPara] = useState<Record<string, string>>({}), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false)
  const cabem = (x: ContaNoBanco) => base.contas.filter(c => c.tipo === x.tipo && c.moeda === x.moeda), escolhidas = Object.entries(para).filter(([, c]) => c)
  async function buscar() {
    const id = UUID.exec(item)?.[0]
    if (!id) return setErro('O código tem letras e números separados por traços. Copie ele inteiro no Pluggy.')
    setErro(''); setOcupado(true)
    try { const r = await contasDoItem(id); setItem(id); setAchou(r); setPara(Object.fromEntries(r.contas.map(x => [x.externa, base.ligacoes.find(g => g.externa === x.externa)?.conta_id ?? '']))) } catch (e) { setErro((e as Error).message) }
    setOcupado(false)
  }
  async function ligar() {
    if (new Set(escolhidas.map(([, c]) => c)).size < escolhidas.length) return setErro('Duas contas do banco estão indo para a mesma conta do app.')
    setErro(''); setOcupado(true)
    try { for (const [externa, conta] of escolhidas) await ligarBanco(conta, item, externa, `${achou!.banco ?? 'Banco'}, ${achou!.contas.find(x => x.externa === externa)!.nome}`); await aoLigar() } catch (e) { setErro((e as Error).message); setOcupado(false) }
  }
  return (
    <Folha titulo="Ligar banco" aoFechar={aoFechar}>
      {!achou ? <form onSubmit={e => { e.preventDefault(); void buscar() }}>
        <label>Código da conexão no Pluggy<input value={item} onChange={e => setItem(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Item ID" autoFocus /></label>
        <small>Está em Acesso via API, ao lado de cada banco que você conectou. Não é a senha do banco.</small>
        {erro && <p className="erro" role="alert">{erro}</p>}<button className="principal" disabled={ocupado || !item.trim()}>{ocupado ? 'Buscando…' : 'Buscar contas'}</button></form>
      : <form onSubmit={e => { e.preventDefault(); void ligar() }}>
        <p>{achou.banco ?? 'Banco'}: diga qual conta do app é cada uma.</p>
        {achou.contas.map(x => { const cs = cabem(x); return <label key={x.externa}>{x.nome}, {x.tipo === 'cartao' ? 'cartão' : 'conta'}{x.final ? ` final ${x.final}` : ''}
          <select value={para[x.externa] ?? ''} disabled={!cs.length} onChange={e => setPara({ ...para, [x.externa]: e.target.value })}><option value="">{cs.length ? 'Não usar' : 'Nenhuma conta do app combina'}</option><OpcoesConta contas={cs} /></select></label> })}
        {!achou.contas.length && <p className="vazio">O Pluggy não mostrou nenhuma conta nesta conexão.</p>}
        {erro && <p className="erro" role="alert">{erro}</p>}<button className="principal" disabled={ocupado || !escolhidas.length}>{ocupado ? 'Ligando…' : 'Ligar'}</button></form>}
    </Folha>
  )
}
