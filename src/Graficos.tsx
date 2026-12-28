import { useEffect, useRef, useState, type ReactNode } from 'react'
import { eixo, marcas, type Estado } from './lib/analise'
import { dinheiro, MESES } from './lib/dinheiro'
import type { Moeda } from './lib/tipos'

function useLargura(inicial = 340) {
  const r = useRef<HTMLDivElement>(null), [w, setW] = useState(inicial)
  useEffect(() => {
    const el = r.current; if (!el) return
    const ver = () => setW(Math.max(240, Math.round(el.clientWidth)))
    ver()
    const o = new ResizeObserver(ver); o.observe(el)
    return () => o.disconnect()
  }, [])
  return [r, w] as const
}
export interface Serie { nome: string; cor: string; v: number[] }
export const Legenda = ({ itens, parcial }: { itens: { nome: string; cor: string }[]; parcial?: boolean }) => (
  <p className="legenda">{itens.map(i => <span key={i.nome}><i className={i.cor} />{i.nome}</span>)}{parcial && <span><i className="parcial" />Mês incompleto</span>}</p>
)
/** Coluna com o topo arredondado e a base reta. */
const coluna = (x: number, y: number, w: number, h: number) => { const r = Math.min(4, w / 2, h); return `M${x} ${y + h}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y + h}z` }
const TOPO = 10, PE = 24

/** Colunas dos 12 meses. Tocar ou apontar escolhe o mês; as setas do teclado andam entre eles. */
export function Colunas({ titulo, series, estados, moeda, escolhido, escolher, apontar, empilhar, referencia, altura = 230 }: {
  titulo: string; series: Serie[]; estados: Estado[]; moeda: Moeda; escolhido: number | null; escolher: (m: number) => void; apontar: (m: number | null) => void; empilhar?: boolean; referencia?: { nome: string; v: number }; altura?: number
}) {
  const [r, w] = useLargura(), pos = (v: number) => Math.max(0, v)
  const total = (m: number) => empilhar ? series.reduce((s, x) => s + pos(x.v[m]), 0) : Math.max(...series.map(x => pos(x.v[m])))
  const linhas = marcas(Math.max(...MESES.map((_, m) => total(m)), referencia?.v ?? 0)), max = linhas[linhas.length - 1]
  const esq = Math.max(...linhas.map(v => eixo(v).length)) * 6.6 + 8, faixa = (w - esq) / 12, y = (v: number) => TOPO + (altura - TOPO - PE) * (1 - v / max)
  const n = empilhar ? 1 : series.length, larg = Math.min(24, Math.max(4, (faixa * .74 - 2 * (n - 1)) / n)), bloco = larg * n + 2 * (n - 1)
  const curto = faixa < 30
  return (
    <div ref={r} className="grafico">
      <svg width={w} height={altura} viewBox={`0 0 ${w} ${altura}`} role="group" aria-label={titulo} onPointerLeave={() => apontar(null)}>
        {linhas.map(v => <g key={v}><line className={v ? 'grade' : 'base'} x1={esq} x2={w} y1={y(v)} y2={y(v)} /><text className="tique" x={esq - 6} y={y(v) + 4} textAnchor="end">{eixo(v)}</text></g>)}
        {MESES.map((nome, m) => {
          const x0 = esq + faixa * m, x = x0 + (faixa - bloco) / 2
          let pilha = 0
          const dito = `${nome}: ${series.map(s => `${s.nome} ${dinheiro(s.v[m], moeda, true)}`).join(', ')}${estados[m] === 'parcial' ? ', mês incompleto' : ''}`
          return (
            <g key={nome} className={`mes ${estados[m]}${escolhido === m ? ' sim' : ''}`} role="button" tabIndex={estados[m] === 'futuro' ? -1 : escolhido === m || (escolhido === null && m === 0) ? 0 : -1} aria-pressed={escolhido === m} aria-label={dito}
              onClick={() => estados[m] !== 'futuro' && escolher(m)} onPointerEnter={e => { if (e.pointerType === 'mouse' && estados[m] !== 'futuro') apontar(m) }}
              onKeyDown={e => {
                const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                if (!d || m + d < 0 || m + d > 11 || estados[m + d] === 'futuro') return
                e.preventDefault(); escolher(m + d); (e.currentTarget.parentNode?.querySelectorAll<SVGGElement>('g.mes')[m + d])?.focus()
              }}>
              <rect className="alvo" x={x0} y={0} width={faixa} height={altura} rx={6} />
              {series.map((s, i) => {
                const v = pos(s.v[m]); if (!v) return null
                const h = Math.max(1, y(0) - y(v)), base = empilhar ? pilha : 0
                pilha += h + 2
                const cy = y(0) - h - base
                return empilhar && series.slice(i + 1).some(z => pos(z.v[m]) > 0) ? <rect key={s.nome} className={s.cor} x={x} y={cy} width={larg} height={h} /> : <path key={s.nome} className={s.cor} d={coluna(x + (empilhar ? 0 : i * (larg + 2)), cy, larg, h)} />
              })}
              <text className="tique rot" x={x0 + faixa / 2} y={altura - 7} textAnchor="middle">{curto ? nome[0].toUpperCase() : nome.slice(0, 3)}</text>
            </g>)
        })}
        {referencia && referencia.v > 0 && <g className="ref"><line x1={esq} x2={w} y1={y(referencia.v)} y2={y(referencia.v)} /></g>}
      </svg>
    </div>
  )
}

/** O que o mês escolhido tem, em texto: serve para o dedo, o mouse e o leitor de tela. */
export const Leitura = ({ titulo, itens, children }: { titulo: string; itens: { nome: string; cor?: string; valor: string; classe?: string }[]; children?: ReactNode }) => (
  <div className="leitura" aria-live="polite"><h3>{titulo}</h3><dl>{itens.map(i => <div key={i.nome}><dt>{i.cor && <i className={i.cor} />}{i.nome}</dt><dd className={i.classe}>{i.valor}</dd></div>)}</dl>{children}</div>
)

/** Duas linhas que sobem dia a dia: este mês e o anterior. */
export function Ritmo({ titulo, atual, antes, dias, moeda, nomes }: { titulo: string; atual: number[]; antes: number[] | null; dias: number; moeda: Moeda; nomes: [string, string] }) {
  const [r, w] = useLargura(), [dia, setDia] = useState<number | null>(null), altura = 200
  const linhas = marcas(Math.max(...atual, ...(antes ?? []), 0)), max = linhas[linhas.length - 1], esq = Math.max(...linhas.map(v => eixo(v).length)) * 6.6 + 8, dir = 8
  const x = (d: number) => esq + 6 + (w - esq - dir - 6) * (d - 1) / Math.max(1, dias - 1), y = (v: number) => TOPO + (altura - TOPO - PE) * (1 - v / max)
  const traco = (v: number[]) => v.map((c, i) => `${i ? 'L' : 'M'}${x(i + 1).toFixed(1)} ${y(Math.max(0, c)).toFixed(1)}`).join('')
  const d = Math.min(dia ?? atual.length, dias), va = d <= atual.length ? atual[d - 1] : null, vb = antes ? antes[Math.min(d, antes.length) - 1] : null
  const mirar = (e: React.PointerEvent<SVGSVGElement>) => { const p = e.currentTarget.getBoundingClientRect(); setDia(Math.min(dias, Math.max(1, Math.round((e.clientX - p.left - esq - 6) / (w - esq - dir - 6) * (dias - 1)) + 1))) }
  return (
    <div ref={r} className="grafico">
      <svg width={w} height={altura} viewBox={`0 0 ${w} ${altura}`} role="img" aria-label={titulo} onPointerMove={mirar} onPointerDown={mirar} onPointerLeave={() => setDia(null)}>
        {linhas.map(v => <g key={v}><line className={v ? 'grade' : 'base'} x1={esq} x2={w} y1={y(v)} y2={y(v)} /><text className="tique" x={esq - 6} y={y(v) + 4} textAnchor="end">{eixo(v)}</text></g>)}
        {[1, 10, 20, dias].map(n => <text key={n} className="tique" x={x(n)} y={altura - 7} textAnchor={n === dias ? 'end' : 'middle'}>{n}</text>)}
        {dia !== null && <line className="mira" x1={x(d)} x2={x(d)} y1={TOPO} y2={y(0)} />}
        {antes && <path className="linha linha-antes" d={traco(antes)} />}
        <path className="linha linha-atual" d={traco(atual)} />
        {vb !== null && dia !== null && <circle className="bola bola-antes" cx={x(d)} cy={y(Math.max(0, vb))} r={5} />}
        {va !== null && <circle className="bola" cx={x(d)} cy={y(Math.max(0, va))} r={5} />}
      </svg>
      <Leitura titulo={`Até o dia ${d}`} itens={[{ nome: nomes[0], cor: 'traco-atual', valor: va === null ? 'sem dados' : dinheiro(va, moeda, true) }, ...(vb !== null ? [{ nome: nomes[1], cor: 'traco-antes', valor: dinheiro(vb, moeda, true) }] : [])]} />
    </div>
  )
}

/** O saldo previsto, dia a dia. A linha do zero fica sempre à vista, e o que passa dela aparece em vermelho. */
export function SaldoPrevisto({ titulo, dias, rotulo }: { titulo: string; dias: { data: string; total: number }[]; rotulo: (d: string) => string }) {
  const [r, w] = useLargura(), [em, setEm] = useState<number | null>(null), altura = 210, v = dias.map(d => d.total), alto = Math.max(0, ...v), baixo = Math.min(0, ...v), passo = marcas(Math.max(alto, -baixo) || 1)[1]
  const linhas: number[] = []; for (let i = Math.floor(baixo / passo); i <= Math.ceil(alto / passo); i++) linhas.push(i * passo)
  const topo = linhas[linhas.length - 1], pe = linhas[0], nome = (x: number) => x < 0 ? `−${eixo(-x)}` : eixo(x), esq = Math.max(...linhas.map(x => nome(x).length)) * 6.6 + 8
  const x = (i: number) => esq + (w - esq - 6) * i / Math.max(1, dias.length - 1), y = (n: number) => TOPO + (altura - TOPO - PE) * (1 - (n - pe) / (topo - pe || 1))
  const traco = v.map((n, i) => i ? `H${x(i).toFixed(1)}V${y(n).toFixed(1)}` : `M${x(0)} ${y(n).toFixed(1)}`).join('')
  const mirar = (e: React.PointerEvent<SVGSVGElement>) => { const p = e.currentTarget.getBoundingClientRect(); setEm(Math.min(dias.length - 1, Math.max(0, Math.round((e.clientX - p.left - esq) / (w - esq - 6) * (dias.length - 1))))) }
  const menor = v.indexOf(Math.min(...v)), i = em ?? menor, marcos = [0, Math.round((dias.length - 1) / 2), dias.length - 1]
  return (
    <div ref={r} className="grafico">
      <svg width={w} height={altura} viewBox={`0 0 ${w} ${altura}`} role="img" aria-label={titulo} onPointerMove={mirar} onPointerDown={mirar} onPointerLeave={() => setEm(null)}>
        <defs><clipPath id="acima"><rect x={0} y={0} width={w} height={y(0)} /></clipPath><clipPath id="abaixo"><rect x={0} y={y(0)} width={w} height={altura} /></clipPath></defs>
        {linhas.map(n => <g key={n}><line className={n ? 'grade' : 'base'} x1={esq} x2={w} y1={y(n)} y2={y(n)} /><text className="tique" x={esq - 6} y={y(n) + 4} textAnchor="end">{nome(n)}</text></g>)}
        <path className="area-falta" clipPath="url(#abaixo)" d={`${traco}V${y(0)}H${x(0)}z`} />
        <path className="linha linha-saldo" clipPath="url(#acima)" d={traco} /><path className="linha linha-falta" clipPath="url(#abaixo)" d={traco} />
        <line className="mira" x1={x(i)} x2={x(i)} y1={TOPO} y2={altura - PE} /><circle className={`bola ${v[i] < 0 ? 'bola-falta' : 'bola-saldo'}`} cx={x(i)} cy={y(v[i])} r={5} />
        {marcos.map(m => <text key={m} className="tique" x={x(m)} y={altura - 7} textAnchor={m === 0 ? 'start' : m === dias.length - 1 ? 'end' : 'middle'}>{rotulo(dias[m].data)}</text>)}
      </svg>
      <p className="menor centro" aria-live="polite">{em === null ? 'Menor saldo: ' : ''}<b className={v[i] < 0 ? 'perigo' : ''}>{dinheiro(v[i], 'BRL')}</b> em {rotulo(dias[i].data)}</p>
    </div>
  )
}

/** Doze colunas pequenas ao lado do nome, para bater o olho na evolução. */
export const Mini = ({ v, estados }: { v: number[]; estados: Estado[] }) => {
  const maior = Math.max(1, ...v)
  return <svg className="mini" viewBox="0 0 94 24" width="94" height="24" aria-hidden="true">{v.map((x, i) => { const h = x > 0 ? Math.max(1.5, x / maior * 22) : 0; return h ? <rect key={i} className={estados[i]} x={i * 8} y={24 - h} width={6} height={h} rx={1.5} /> : <rect key={i} className="nada" x={i * 8} y={23} width={6} height={1} /> })}</svg>
}
export const Tabela = ({ cab, linhas }: { cab: string[]; linhas: string[][] }) => (
  <details className="tabela"><summary>Ver em tabela</summary><div><table><thead><tr>{cab.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead><tbody>{linhas.map(l => <tr key={l[0]}>{l.map((c, i) => i ? <td key={i}>{c}</td> : <th key={i} scope="row">{c}</th>)}</tr>)}</tbody></table></div></details>
)
