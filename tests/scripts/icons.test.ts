import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildIcons, readIco, sortIcns, writeIco } from '../../scripts/build-icons'

const root = resolve(import.meta.dirname, '../..')
const read = (path: string) => readFileSync(join(root, path))

describe('the app icons (ISC-1533)', () => {
  let built: ReturnType<typeof buildIcons>
  beforeAll(() => {
    built = buildIcons()
  }, 60_000)

  it('are exactly what a rebuild from the drawings gives', () => {
    const different = [...built.files].filter(([path, data]) => !read(path).equals(data))
    expect(different.map(([path]) => path)).toEqual([])
  })

  it('leave no file in the folder that the rebuild does not write', () => {
    const inFolder = readdirSync(join(root, 'src-tauri/icons')).map((n) => `src-tauri/icons/${n}`)
    expect(inFolder.filter((path) => !built.files.has(path))).toEqual([])
  })

  it('have the small drawing in the 16 px layer, and only there', () => {
    const layers = readIco(read('src-tauri/icons/icon.ico'))
    expect(layers.map((layer) => layer.size)).toEqual([32, 16, 24, 48, 64, 256])
    const same = layers.filter((layer) => layer.data.equals(built.small))
    expect(same.map((layer) => layer.size)).toEqual([16])
  })
})

describe('the icon containers', () => {
  it('writes an .ico back byte for byte', () => {
    const ico = read('src-tauri/icons/icon.ico')
    expect(writeIco(readIco(ico)).equals(ico)).toBe(true)
  })

  it('sorts the parts of an .icns whatever their order, and keeps each one whole', () => {
    const part = (type: string, body: string) => {
      const size = Buffer.alloc(4)
      size.writeUInt32BE(8 + body.length)
      return Buffer.concat([Buffer.from(type), size, Buffer.from(body)])
    }
    const head = Buffer.from('icns\0\0\0\x1d', 'latin1')
    const one = part('ic07', 'abc')
    const two = part('ic10', 'de')
    expect(sortIcns(Buffer.concat([head, two, one]))).toEqual(Buffer.concat([head, one, two]))
  })
})
