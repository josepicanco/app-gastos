import { useState } from 'react'
import { criarCategoria, criarConta, definirLimite, sair, type Base } from './lib/api'
import { lerValor, NOME_MOEDA, SIMBOLO } from './lib/dinheiro'
import { Opcoes } from './ui'
import type { Moeda } from './lib/tipos'

export function Ajustes({ base, moeda, mudarMoeda, moedas, aoMudar }: { base: Base; moeda: Moeda; mudarMoeda: (m: Moeda) => void; moedas: Moeda[]; aoMudar: () => Promise<void> }) {
  const [erro, setErro] = useState(''), [salvo, setSalvo] = useState('')
  async function rodar(f: () => Promise<unknown>, aviso: string) {
    setErro(''); setSalvo('')
    try { await f(); await aoMudar(); setSalvo(aviso) } catch (e) { setErro(/duplicate|unique/i.test((e as Error).message) ? 'Já existe com esse nome.' : (e as Error).message) }
  }
  return (
    <>
      <section className="cartao">
        <h2>Limite por mês</h2>
        <p>Vale para os gastos pessoais.</p>
        {moedas.length > 1 && <Opcoes rotulo="Moeda" valor={moeda} mudar={mudarMoeda} itens={moedas.map(m => [m, NOME_MOEDA[m]])} />}
        <ul className="limites" key={moeda}>
          {base.categorias.map(c => {
            const atual = base.limites.find(l => l.categoria_id === c.id && l.moeda === moeda)?.valor
            return <li key={c.id}><label><span>{c.nome}</span><span className="prefixo">{SIMBOLO[moeda]}<input inputMode="decimal" placeholder="Sem limite" defaultValue={atual ? Number(atual).toFixed(2).replace('.', ',') : ''}
              onBlur={e => { const t = e.target.value.trim(), v = t ? lerValor(t) : null
                if (t && !v) return setErro(`Valor não reconhecido em ${c.nome}.`)
                if (v !== (atual ? Number(atual) : null)) void rodar(() => definirLimite(c.id, moeda, v), `Limite de ${c.nome} salvo.`) }} /></span></label></li>
          })}
        </ul>
        <form className="lado" onSubmit={e => { e.preventDefault(); const f = e.currentTarget, n = String(new FormData(f).get('nome')).trim(); if (n) void rodar(() => criarCategoria(n), 'Categoria criada.').then(() => f.reset()) }}>
          <label>Nova categoria<input name="nome" maxLength={40} required /></label><button>Criar</button>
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
