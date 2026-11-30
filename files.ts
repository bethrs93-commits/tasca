/**
 * Almacén de adjuntos direccionado por contenido (SHA-256): fotos de cierres Z, facturas
 * y archivos del TPV. Nunca se sobrescriben ni se borran. A las imágenes se les quita el EXIF
 * (ubicación) en la miniatura WebP.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { eq } from 'drizzle-orm'
import { dataDir } from './db/client'
import type { DB } from './db/client'
import { files } from './db/schema'

export const MAX_UPLOAD = 15 * 1024 * 1024
const filesDir = () => path.join(dataDir(), 'files')
export const sha256 = (b: Uint8Array) =>
  crypto.createHash('sha256').update(b).digest('hex')

const IMAGE = /^image\/(jpeg|png|webp|heic|heif)$/

export async function storeFile(
  db: DB,
  bytes: Uint8Array,
  originalName: string,
  mime: string,
): Promise<string> {
  if (bytes.byteLength > MAX_UPLOAD) throw new Error('El archivo supera 15 MB')
  const hash = sha256(bytes)
  if (db.select().from(files).where(eq(files.sha256, hash)).get()) return hash
  const ext = path
    .extname(originalName)
    .toLowerCase()
    .replace(/[^.a-z0-9]/g, '')
    .slice(0, 8)
  const dir = path.join(filesDir(), hash.slice(0, 2))
  fs.mkdirSync(dir, { recursive: true })
  const rel = path.join(hash.slice(0, 2), hash + ext)
  fs.writeFileSync(path.join(filesDir(), rel), bytes)
  let thumbRel: string | null = null
  if (IMAGE.test(mime)) {
    try {
      thumbRel = path.join(hash.slice(0, 2), hash + '.thumb.webp')
      await sharp(bytes)
        .rotate()
        .resize(960, 960, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 70 })
        .toFile(path.join(filesDir(), thumbRel))
    } catch {
      thumbRel = null // HEIC u otros formatos sin soporte: se conserva el original
    }
  }
  db.insert(files)
    .values({
      sha256: hash,
      path: rel,
      thumbPath: thumbRel,
      mime,
      size: bytes.byteLength,
      originalName: originalName.slice(0, 200),
      uploadedAt: new Date().toISOString(),
    })
    .run()
  return hash
}

/** Guarda una miniatura ya generada (p. ej. la data URL de una copia del prototipo). */
export function storeThumbDataUrl(db: DB, hash: string, dataUrl: string) {
  if (
    !/^[a-f0-9]{64}$/.test(hash) ||
    db.select().from(files).where(eq(files.sha256, hash)).get()
  )
    return
  const m = dataUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/)
  if (!m) return
  const bytes = Buffer.from(m[2], 'base64')
  const dir = path.join(filesDir(), hash.slice(0, 2))
  fs.mkdirSync(dir, { recursive: true })
  const rel = path.join(hash.slice(0, 2), hash + '.thumb.webp')
  fs.writeFileSync(path.join(filesDir(), rel), bytes)
  db.insert(files)
    .values({
      sha256: hash,
      path: rel,
      thumbPath: rel,
      mime: m[1],
      size: bytes.byteLength,
      originalName: 'miniatura-importada.webp',
      uploadedAt: new Date().toISOString(),
    })
    .run()
}

export function readStoredFile(db: DB, hash: string, thumb: boolean) {
  const row = db.select().from(files).where(eq(files.sha256, hash)).get()
  if (!row) return null
  const rel = thumb && row.thumbPath ? row.thumbPath : row.path
  const full = path.join(filesDir(), rel)
  if (!full.startsWith(filesDir()) || !fs.existsSync(full)) return null
  return {
    bytes: fs.readFileSync(full),
    mime: thumb && row.thumbPath ? 'image/webp' : row.mime,
    name: row.originalName,
  }
}
