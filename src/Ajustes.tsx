import { useState } from 'react'
import { criarCategoria, criarConta, definirLimite, mudarGrupo, sair, type Base } from './lib/api'
import { dinheiro, lerValor, NOME_MOEDA, SIMBOLO } from './lib/dinheiro'
import { grupos, nomeGrupo, temSubs } from './lib/grupos'
import { Opcoes } from './ui'
import type { Moeda } from './lib/tipos'

export function Ajustes({ base, moeda, mudarMoeda, moedas, aoMudar }: { base: Base; moeda: Moeda; mudarMoeda: (m: Moeda) => void; moedas: Moeda[]; aoMudar: () => Promise<void> }) {
  const [erro, setErro] = useState(''), [salvo, setSalvo] = useState(''), gs = grupos(base.categorias)
  const limite = (id: string) => base.limites.find(l => l.categoria_id === id && l.moeda === moeda)?.valor
  async function rodar(f: () => Promise<unknown>, aviso: string) {
    setErro(''); setSalvo('')
    try { await f(); await aoMudar(); setSalvo(aviso) } catch (e) { setErro((e as Error).message) }
  }
  return (
    <>
      <section className="cartao">
        <h2>Meta por mês</h2>
        <p>É o limite de gasto de cada subcategoria, pessoal e empresa juntos. A mesma meta aparece em Gastos, mês a mês.</p>
        {moedas.length > 1 && <Opcoes rotulo="Moeda" valor={moeda} mudar={mudarMoeda} itens={moedas.map(m => [m, NOME_MOEDA[m]])} />}
        {gs.map(g => { const total = g.subs.reduce((s, c) => s + Math.round(Number(limite(c.id) ?? 0) * 100), 0) / 100; return <div key={g.id + moeda} className="limite-grupo">
        {temSubs(g) && <h3 className="forte"><span>{g.nome}</span><span className="num">{total ? dinheiro(total, moeda, true) : 'Sem limite'}</span></h3>}
        <ul className="limites">
          {g.subs.map(c => {
            const atual = limite(c.id)
            return <li key={c.id}><label><span>{c.nome}</span><span className="prefixo">{SIMBOLO[moeda]}<input inputMode="decimal" placeholder="Sem limite" defaultValue={atual ? Number(atual).toFixed(2).replace('.', ',') : ''}
              onBlur={e => { const t = e.target.value.trim(), v = t ? lerValor(t) : null
                if (t && !v) return setErro(`Valor não reconhecido em ${c.nome}.`)
                if (v !== (atual ? Number(atual) : null)) void rodar(() => definirLimite(c.id, moeda, v), `Limite de ${c.nome} salvo.`) }} /></span></label></li>
          })}
        </ul></div> })}
      </section>
      <section className="cartao">
        <h2>Categorias e subcategorias</h2>
        <p>Em que categoria cada subcategoria aparece. Escreva um nome novo para criar outra categoria.</p>
        <datalist id="grupos">{gs.map(g => <option key={g.id} value={g.nome} />)}</datalist>
        <ul className="limites onde">{gs.flatMap(g => g.subs).map(c => <li key={c.id + nomeGrupo(c)}><label><span>{c.nome}</span><input list="grupos" maxLength={40} defaultValue={nomeGrupo(c)}
          onBlur={e => { const n = e.target.value.trim() || c.nome; if (n !== nomeGrupo(c)) void rodar(() => mudarGrupo(c.id, n), `${c.nome} agora fica em ${n}.`) }} /></label></li>)}</ul>
        <form className="lado" onSubmit={e => { e.preventDefault(); const f = e.currentTarget, d = new FormData(f), n = String(d.get('nome')).trim(), g = String(d.get('grupo')).trim(); if (n) void rodar(() => criarCategoria(n, g || null), 'Subcategoria criada.').then(() => f.reset()) }}>
          <label>Nova subcategoria<input name="nome" maxLength={40} required /></label><label>Dentro de<input name="grupo" list="grupos" maxLength={40} placeholder="Sozinha" /></label><button>Criar</button>
        </form>
      </section>
      <section className="cartao">
        <h2>Contas</h2>
        <ul className="lista-simples">{base.contas.map(c => <li key={c.id}><span>{c.nome}</span><span>{{ conta: 'Conta', cartao: 'Cartão', dinheiro: 'Dinheiro' }[c.tipo]}, {NOME_MOEDA[c.moeda].toLowerCase()}, {c.titular}</span></li>)}</ul>
        <form onSubmit={e => { e.preventDefault(); const f = e.currentTarget, d = new FormData(f); void rodar(() => criarConta(String(d.get('nome')).trim(), String(d.get('tipo')), String(d.get('moeda')), String(d.get('titular'))), 'Conta criada.').then(() => f.reset()) }}>
          <label>Nova conta ou cartão<input name="nome" maxLength={60} required /></label>
          <div className="lado">
            <label>De quem<select name="titular"><option value="pessoal">Pessoal</option><option value="empresa">Empresa</option></select></label>
            <label>Tipo<select name="tipo"><option value="conta">Conta</option><option value="cartao">Cartão</option><option value="dinheiro">Dinheiro</option></select></label>
            <label>Moeda<select name="moeda">{(Object.keys(NOME_MOEDA) as Moeda[]).map(m => <option key={m} value={m}>{NOME_MOEDA[m]}</option>)}</select></label>
          </div>
          <button>Criar</button>
        </form>
      </section>
      <p className={erro ? 'erro' : 'salvo'} role="status">{erro || salvo}</p>
      <button className="texto" onClick={() => void sair()}>Sair da conta</button>
    </>
  )
}
