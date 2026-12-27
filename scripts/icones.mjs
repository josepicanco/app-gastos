// Desenha os ícones em PNG (fundo verde e três barras) para o celular.
import { deflateSync, crc32 } from 'node:zlib'
import { writeFileSync } from 'node:fs'
const barras = [[128, 276, [238, 176, 79]], [224, 204, [127, 211, 168]], [320, 128, [255, 255, 255]]]
const bloco = (tipo, dados) => {
  const corpo = Buffer.concat([Buffer.from(tipo), dados]), t = Buffer.alloc(4), c = Buffer.alloc(4)
  t.writeUInt32BE(dados.length); c.writeUInt32BE(crc32(corpo))
  return Buffer.concat([t, corpo, c])
}
for (const s of [180, 192, 512]) {
  const px = Buffer.alloc(s * (s * 3 + 1))
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const cor = [0, 0, 0]
    for (let a = 0; a < 9; a++) { // 9 amostras por ponto, para suavizar as bordas
      const X = (x + (a % 3 + .5) / 3) * 512 / s, Y = (y + ((a / 3 | 0) + .5) / 3) * 512 / s
      const b = barras.find(([bx, by]) => Math.hypot(Math.max(bx + 14 - X, X - bx - 50, 0), Math.max(by + 14 - Y, Y - 370, 0)) <= 14)
      const c = b ? b[2] : [23, 96, 63]
      for (let i = 0; i < 3; i++) cor[i] += c[i] / 9
    }
    for (let i = 0; i < 3; i++) px[y * (s * 3 + 1) + 1 + x * 3 + i] = Math.round(cor[i])
  }
  const cab = Buffer.alloc(13)
  cab.writeUInt32BE(s, 0); cab.writeUInt32BE(s, 4); cab[8] = 8; cab[9] = 2
  writeFileSync(`public/icone-${s}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', cab), bloco('IDAT', deflateSync(px)), bloco('IEND', Buffer.alloc(0))]))
}
