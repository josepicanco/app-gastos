import { useState } from 'react'
import { desfazerImportacao, hashMarcas, importar, type Base } from './lib/api'
import { classificar } from './lib/classificar'
import { cobertura, type Situacao } from './lib/cobertura'
import { diaBR, dinheiro, hoje, MESES } from './lib/dinheiro'
import { lerCSV, lerFatura, lerOFX, ErroLeitura } from './lib/leitores'
import { ErroApp } from './lib/rede'
import type { Arquivo, Conta } from './lib/tipos'
import { Bancos } from './Bancos'
import { OpcoesConta } from './Lancar'

const aviso = (e: unknown) => e instanceof ErroApp ? e.message
  : (e as Error)?.name === 'PasswordException' ? 'Este PDF tem senha. Abra com a sua senha, salve uma cópia sem ela e mande a cópia.'
  : 'Não consegui ler este arquivo. Baixe de novo e tente outra vez.'

async function ler(f: File): Promise<Arquivo> {
  if (f.size > 15e6) throw new ErroLeitura('Arquivo grande demais.')
  const nome = f.name.toLowerCase()
  if (nome.endsWith('.pdf')) {
    const [pdfjs, { linhasDoPDF }, { default: url }] = await Promise.all([import('pdfjs-dist'), import('./lib/pdf'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
    pdfjs.GlobalWorkerOptions.workerSrc = url
    return lerFatura(await linhasDoPDF(pdfjs, new Uint8Array(await f.arrayBuffer())))
  }
  const bytes = await f.arrayBuffer()
  let texto: string
  try { texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { texto = new TextDecoder('windows-1252').decode(bytes) }
  if (nome.endsWith('.ofx') || /<OFX>/i.test(texto)) return lerOFX(texto, f.name)
  if (nome.endsWith('.csv')) return lerCSV(texto, f.name)
  throw new ErroLeitura('Use um arquivo OFX, CSV ou a fatura em PDF.')
}

const LEGENDA: Record<Situacao, string> = { tem: 'completo', parte: 'em parte', falta: 'falta', futuro: 'ainda não chegou' }

export function Cobertura({ base, ano }: { base: Base; ano: number }) {
  return (
    <section className="cartao"><h2>O que já tem em {ano}</h2>
      {base.contas.filter(c => c.tipo !== 'dinheiro').map(c => {
        const s = cobertura(base.importacoes.filter(i => i.conta_id === c.id), ano, hoje())
        const falta = s.flatMap((x, i) => x === 'falta' ? [MESES[i]] : []), parte = s.flatMap((x, i) => x === 'parte' ? [MESES[i]] : [])
        return (
          <div key={c.id} className="cobre">
            <h3>{c.nome}{c.titular === 'empresa' ? ', empresa' : ''}{c.moeda === 'BRL' ? '' : `, em ${c.moeda}`}</h3>
            <ol>{s.map((x, i) => <li key={i} className={x}><abbr title={`${MESES[i]}: ${LEGENDA[x]}`}>{MESES[i][0].toUpperCase()}</abbr></li>)}</ol>
            <p>{!s.includes('tem') && !parte.length ? 'Nenhum extrato ainda.' : <>{falta.length ? `Falta: ${falta.join(', ')}.` : 'Nenhum mês faltando.'}{parte.length ? ` Em parte: ${parte.join(', ')}.` : ''}</>}</p>
          </div>
        )
      })}
    </section>
  )
}

interface Item { nome: string; texto: string; erro?: boolean; arquivo?: Arquivo; marcas?: string[]; candidatas?: Conta[]; escolhida?: string; desfazer?: string | null }

export function Importar({ base, ano, aoMudar }: { base: Base; ano: number; aoMudar: () => Promise<void> }) {
  const [res, setRes] = useState<Item[]>([]), [ocupado, setOcupado] = useState(false)
  const trocar = (nome: string, r: Partial<Item>) => setRes(x => x.map(i => i.nome === nome ? { ...i, ...r } : i))

  async function gravar(nome: string, a: Arquivo, conta: Conta, marcas: string[]): Promise<Item> {
    const temFatura = base.importacoes.some(i => base.contas.some(c => c.id === i.conta_id && c.tipo === 'cartao' && c.titular === conta.titular && c.moeda === conta.moeda))
    const n = await importar(conta.id, a, classificar(a.linhas, base.regras, base.categorias, conta.titular, temFatura), marcas)
    const partes = [n.novos && `${n.novos} ${n.novos > 1 ? 'novos' : 'novo'}`, n.ligados && `${n.ligados} ${n.ligados > 1 ? 'ligados' : 'ligado'} ao que você já tinha lançado`, n.repetidos && `${n.repetidos} ${n.repetidos > 1 ? 'já estavam' : 'já estava'} aqui`].filter(Boolean)
    return { nome, desfazer: n.desfazer, texto: `${conta.nome}, ${diaBR(a.inicio)} a ${diaBR(a.fim)}: ${partes.join(', ') || 'sem movimentação'}.${a.diferenca !== undefined ? a.tipoConta === 'conta' ? ' O saldo confere.' : ' O total da fatura confere.' : ''}` }
  }
  async function receber(arquivos: File[]) {
    setOcupado(true); setRes([])
    for (const f of arquivos) {
      let partes: Arquivo[] = []
      try { const a = await ler(f); partes = [a, ...a.mais ?? []] } catch (e) { setRes(x => [...x, { nome: f.name, texto: aviso(e), erro: true }]) }
      for (const a of partes) {
        const nome = partes.length > 1 ? `${f.name}, ${a.tipoConta === 'cartao' ? 'cartão' : 'conta'} em ${a.moeda}` : f.name
        let r: Item
        try {
          if (a.diferenca !== undefined && Math.abs(a.diferenca) > 5) throw new ErroLeitura('A soma das linhas não bate com o total do arquivo. Nada foi importado.')
          const candidatas = base.contas.filter(c => c.tipo === a.tipoConta && c.moeda === a.moeda), marcas = await hashMarcas(a.marcas)
          if (!candidatas.length) throw new ErroLeitura(`Crie antes ${a.tipoConta === 'cartao' ? 'um cartão' : 'uma conta'} em ${a.moeda}, em Ajustes.`)
          const certa = candidatas.find(c => c.marcas.some(m => marcas.includes(m))) ?? (a.moeda !== 'BRL' && candidatas.length === 1 ? candidatas[0] : undefined)
          if (certa) r = await gravar(nome, a, certa, marcas)
          else {
            const s = (d: number) => dinheiro(Math.abs(a.linhas.filter(l => l.centavos * d > 0).reduce((t, l) => t + l.centavos, 0)) / 100, a.moeda)
            r = { nome, arquivo: a, marcas, candidatas, texto: `${diaBR(a.inicio)} a ${diaBR(a.fim)}, ${a.linhas.length} movimentações. Saiu ${s(-1)}, entrou ${s(1)}.` }
          }
        } catch (e) { r = { nome, texto: aviso(e), erro: true } }
        setRes(x => [...x, r])
      }
    }
    await aoMudar(); setOcupado(false)
  }
  async function confirmar(i: Item) {
    const conta = i.candidatas?.find(c => c.id === i.escolhida); if (!conta) return
    setOcupado(true)
    try { const r = await gravar(i.nome, i.arquivo!, conta, i.marcas!); trocar(i.nome, { ...r, arquivo: undefined, erro: false }) } catch (e) { trocar(i.nome, { texto: aviso(e), erro: true }) }
    await aoMudar(); setOcupado(false)
  }
  async function desfazer(i: Item) {
    setOcupado(true)
    try { await desfazerImportacao(i.desfazer!); trocar(i.nome, { texto: 'Desfeito. Nada deste arquivo ficou no app.', desfazer: null }) } catch (e) { trocar(i.nome, { texto: aviso(e), erro: true }) }
    await aoMudar(); setOcupado(false)
  }
  return (
    <>
      <section className="cartao">
        <h2>Trazer extratos</h2>
        <p>Conta: OFX, CSV, o PDF do Mercado Pago ou o da Caixa salvo pelo celular. Cartão: fatura em PDF do Nubank ou do Mercado Pago, ou o extrato do RedotPay já aberto com o seu código; de outro banco, OFX ou CSV. Pode mandar o mesmo arquivo de novo, nada entra em dobro.</p>
        <label className="principal soltar">{ocupado ? 'Lendo…' : 'Escolher arquivos'}
          <input type="file" multiple accept=".ofx,.csv,.pdf" disabled={ocupado} onChange={e => { const f = [...e.target.files ?? []]; e.target.value = ''; if (f.length) void receber(f) }} />
        </label>
        <ul className="resultados" aria-live="polite">{res.map((r, i) => (
          <li key={i} className={r.erro ? 'erro' : ''}><strong>{r.nome}</strong>{r.texto}
            {r.arquivo && <div className="lado">
              <label>{r.arquivo.tipoConta === 'cartao' ? 'De qual cartão é?' : 'De qual conta é?'}
                <select value={r.escolhida ?? ''} onChange={e => trocar(r.nome, { escolhida: e.target.value })}><option value="" disabled>Escolher</option><OpcoesConta contas={r.candidatas!} /></select></label>
              <button className="principal" disabled={ocupado || !r.escolhida} onClick={() => void confirmar(r)}>Importar</button>
            </div>}
            {r.desfazer && <button className="texto" disabled={ocupado} onClick={() => void desfazer(r)}>Desfazer</button>}
          </li>))}</ul>
      </section>
      <Bancos base={base} aoMudar={aoMudar} />
      <Cobertura base={base} ano={ano} />
    </>
  )
}
