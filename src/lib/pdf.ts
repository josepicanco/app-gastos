import type { TextItem } from 'pdfjs-dist/types/src/display/api'

/** Junta os pedaços de texto de cada página em linhas, de cima para baixo e da esquerda para a direita. */
export async function linhasDoPDF(pdfjs: typeof import('pdfjs-dist'), dados: Uint8Array): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: dados }).promise
  const saida: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const itens = (await (await doc.getPage(n)).getTextContent()).items
      .filter((i): i is TextItem => 'str' in i && i.str.trim() !== '')
      .map(i => ({ x: i.transform[4] as number, y: i.transform[5] as number, w: i.width, s: i.str }))
      .sort((a, b) => b.y - a.y || a.x - b.x)
    const linhas: { y: number; itens: typeof itens }[] = []
    for (const i of itens) {
      const l = linhas.find(l => Math.abs(l.y - i.y) < 3)
      if (l) l.itens.push(i); else linhas.push({ y: i.y, itens: [i] })
    }
    for (const l of linhas) {
      l.itens.sort((a, b) => a.x - b.x)
      let t = '', fim = -Infinity
      for (const i of l.itens) { t += (t && i.x - fim > 1 ? ' ' : '') + i.s; fim = i.x + i.w }
      saida.push(t)
    }
  }
  await doc.loadingTask.destroy()
  return saida
}
