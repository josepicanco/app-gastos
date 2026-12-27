import { useState } from 'react'
import { supa } from './lib/api'

export function Entrar() {
  const [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false)
  async function enviar(f: FormData) {
    setErro(''); setOcupado(true)
    const { error } = await supa.auth.signInWithPassword({ email: String(f.get('email')).trim(), password: String(f.get('senha')) })
    if (error) setErro(/invalid/i.test(error.message) ? 'E-mail ou senha não conferem.' : 'Não foi possível entrar agora. Confira a conexão e tente de novo.')
    setOcupado(false)
  }
  return (
    <main className="entrar">
      <h1>Gastos</h1>
      <p>Entre com o seu e-mail e senha.</p>
      <form onSubmit={e => { e.preventDefault(); void enviar(new FormData(e.currentTarget)) }}>
        <label>E-mail<input name="email" type="email" autoComplete="username" required /></label>
        <label>Senha<input name="senha" type="password" autoComplete="current-password" required /></label>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="principal" disabled={ocupado}>{ocupado ? 'Aguarde…' : 'Entrar'}</button>
      </form>
    </main>
  )
}
