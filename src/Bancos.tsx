import type { Base } from './lib/api'
import { diaBR } from './lib/dinheiro'

const quando = (t: string) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const VELHA = 3 * 86400000 // sem leitura há mais de 3 dias, avisa

/** Só mostra. Quem lê os bancos é o Claude, pelo Pluggy, e grava com gastos_receber: o app não tem chave nem código. */
export function Bancos({ base }: { base: Base }) {
  const contas = new Map(base.contas.map(c => [c.id, c])), ligacoes = [...base.ligacoes].sort((a, b) => base.contas.findIndex(c => c.id === a.conta_id) - base.contas.findIndex(c => c.id === b.conta_id))
  return (
    <section className="cartao"><h2>Bancos ligados</h2>
      <p>{ligacoes.length ? 'O Claude lê seus bancos pelo Pluggy e acrescenta aqui o que veio depois do último extrato. É só leitura, e você não precisa colar código nem chave.' : 'Nenhum banco ligado ainda. Peça ao Claude para ler seus bancos pelo Pluggy.'}</p>
      {ligacoes.length > 0 && <ul className="saldos">{ligacoes.map(g => (
        <li key={g.conta_id}><span>{contas.get(g.conta_id)?.nome}
          <small>{g.lida_em ? `Lido em ${quando(g.lida_em)}` : 'Ainda não lido'}, vale o banco desde {diaBR(g.corte).slice(0, 5)}</small>
          {g.lida_em && Date.now() - Date.parse(g.lida_em) > VELHA && <small className="perigo">Faz mais de 3 dias. Peça ao Claude uma leitura nova.</small>}</span></li>))}</ul>}
    </section>
  )
}
