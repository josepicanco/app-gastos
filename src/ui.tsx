import { useEffect, useRef, type ReactNode } from 'react'

const TRACOS: Record<string, string> = {
  mes: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', ano: 'M5 20V11M12 20V4M19 20v-6', mais: 'M12 5v14M5 12h14',
  arquivo: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14', ajustes: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  gastos: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  previsao: 'M4 17l5-6 4 3 7-9M15 5h5v5',
  ant: 'M15 5l-7 7 7 7', prox: 'M9 5l7 7-7 7', fechar: 'M6 6l12 12M18 6 6 18',
}
export const Icone = ({ n }: { n: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={TRACOS[n]} /></svg>

export function Folha({ titulo, aoFechar, children }: { titulo: string; aoFechar: () => void; children: ReactNode }) {
  const r = useRef<HTMLDialogElement>(null)
  useEffect(() => { r.current?.showModal() }, [])
  return (
    <dialog ref={r} className="folha" aria-label={titulo} onClose={aoFechar} onClick={e => { if (e.target === r.current) r.current.close() }}>
      <div className="folha-corpo">
        <header><h2>{titulo}</h2><button type="button" className="icone" aria-label="Fechar" onClick={() => r.current?.close()}><Icone n="fechar" /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export function Opcoes<T extends string>({ rotulo, valor, itens, mudar }: { rotulo: string; valor: T; itens: [T, string][]; mudar: (v: T) => void }) {
  return (
    <div className="opcoes" role="group" aria-label={rotulo}>
      {itens.map(([v, t]) => <button key={v} type="button" aria-pressed={v === valor} onClick={() => mudar(v)}>{t}</button>)}
    </div>
  )
}
