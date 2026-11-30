/**
 * Funciones de servidor (RPC) de TanStack Start.
 * Todo lo que toca datos internos pasa por el middleware `authed`.
 */
import { createMiddleware, createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { getDb } from './db/client'
import {
  applyChanges,
  loadSnapshot,
  replaceAll,
  recentAudit,
  allAudit,
} from './repo'
import { commands } from './commands'
import type { CommandName } from './commands'
import * as auth from './auth'
import {
  storeFile,
  storeThumbDataUrl,
  readStoredFile,
  sha256,
  MAX_UPLOAD,
} from './files'
import { DomainError } from '#/domain/types'
import type { Ctx, Snapshot } from '#/domain/types'
import {
  expireOffers,
  submitWebRequest,
  clientAcceptOffer,
  clientDeclineOffer,
  publicOffer,
} from '#/domain/webRequests'
import {
  checkTpvUpload,
  decodeCSV,
  detectSep,
  parseDelimited,
  rowsToData,
  confirmTpvImport,
} from '#/domain/tpv'
import type { TpvKind } from '#/domain/tpv'
import { saveExpense } from '#/domain/expenses'
import type { ExpenseInput } from '#/domain/expenses'
import { importBackup, exportBackup } from '#/domain/backup'
import { publicMenu } from '#/domain/menu'
import { businessDate, numFromCSV, toCents } from '#/domain/util'

const ctxFor = (userId?: string): Ctx => ({
  now: new Date(),
  id: () => crypto.randomUUID(),
  userId,
})

/** Errores de negocio viajan con su mensaje; el resto se oculta. */
function guard<T>(fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    if (e instanceof DomainError || e instanceof z.ZodError)
      throw new Error(
        e instanceof z.ZodError
          ? 'Datos no válidos: ' +
              e.issues.map((i) => i.path.join('.')).join(', ')
          : e.message,
      )
    if (
      e instanceof Error &&
      /^(Correo|La contraseña|Ya existe|Demasiados|Indica|No autorizado|El archivo|La copia|Formato|Este archivo|Selecciona|Para importar)/.test(
        e.message,
      )
    )
      throw e
    console.error(e)
    throw new Error('Error interno. Revisa el registro del servidor.')
  }
}

/** Lee los datos y, de paso, marca como caducadas las propuestas vencidas. */
function freshSnapshot(): Snapshot {
  const db = getDb()
  const snap = loadSnapshot(db)
  const c = expireOffers(snap, ctxFor())
  if (c.upsert.webRequests?.length) {
    applyChanges(db, c)
    return loadSnapshot(db)
  }
  return snap
}

export const authed = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    const user = auth.currentUser()
    if (!user) throw new Error('No autorizado: inicia sesión')
    return next({ context: { user } })
  },
)

// ───────── Sesión ─────────

export const getSessionFn = createServerFn({ method: 'GET' }).handler(
  async () => ({ user: auth.currentUser(), needsSetup: !auth.hasUsers() }),
)

export const loginFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({ email: z.string().max(200), password: z.string().max(200) }),
  )
  .handler(async ({ data }) =>
    guard(() => auth.login(data.email, data.password)),
  )

export const logoutFn = createServerFn({ method: 'POST' }).handler(async () =>
  auth.logout(),
)

/** Primer arranque: crea el administrador solo si todavía no existe ningún usuario. */
export const setupFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      email: z.string().max(200),
      password: z.string().max(200),
      name: z.string().max(100),
    }),
  )
  .handler(async ({ data }) =>
    guard(() => {
      const db = getDb()
      if (auth.hasUsers(db))
        throw new Error('No autorizado: la instalación ya está configurada')
      const id = auth.createUser(db, { ...data, role: 'admin' })
      auth.startSession(db, id)
    }),
  )

export const listUsersFn = createServerFn({ method: 'GET' })
  .middleware([authed])
  .handler(async () => {
    const { users } = await import('./db/schema')
    return getDb()
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        active: users.active,
      })
      .from(users)
      .all()
  })

export const createUserFn = createServerFn({ method: 'POST' })
  .middleware([authed])
  .validator(
    z.object({
      email: z.string().max(200),
      password: z.string().max(200),
      name: z.string().max(100),
      role: z.enum(['admin', 'staff']),
    }),
  )
  .handler(async ({ data, context }) =>
    guard(() => {
      if (context.user.role !== 'admin')
        throw new Error(
          'No autorizado: solo un administrador puede crear usuarios',
        )
      const db = getDb()
      auth.createUser(db, data)
      applyChanges(
        db,
        {
          upsert: {},
          remove: {},
          audit: [{ detail: `Usuario creado: ${data.email} (${data.role})` }],
        },
        context.user.id,
      )
    }),
  )

// ───────── Datos de trabajo ─────────

export const getWorkspaceFn = createServerFn({ method: 'GET' })
  .middleware([authed])
  .handler(async ({ context }) => ({
    snapshot: freshSnapshot(),
    user: context.user,
    serverNow: new Date().toISOString(),
  }))

export const runCommandFn = createServerFn({ method: 'POST' })
  .middleware([authed])
  .validator((d: { name: CommandName; input: unknown }) => d)
  .handler(async ({ data, context }) =>
    guard(() => {
      if (
        !data ||
        typeof data.name !== 'string' ||
        !Object.hasOwn(commands, data.name)
      )
        throw new DomainError('Comando desconocido')
      const command = commands[data.name]
      const input = command.schema.parse(data.input)
      const db = getDb()
      const snap = freshSnapshot()
      const c = (
        command.run as (
          s: Snapshot,
          i: unknown,
          ctx: Ctx,
        ) => ReturnType<typeof command.run>
      )(snap, input, ctxFor(context.user.id))
      applyChanges(db, c, context.user.id)
      return { ok: true, message: c.audit[0]?.detail ?? 'Guardado' }
    }),
  )

/** Datos de una cuenta de mesa para la proforma o la solicitud de factura (documentos NO fiscales). */
export const tableDocFn = createServerFn({ method: 'GET' })
  .middleware([authed])
  .validator(z.object({ sessionId: z.string().max(100) }))
  .handler(async ({ data }) => {
    const snap = loadSnapshot(getDb())
    const s = snap.tableSessions.find((x) => x.id === data.sessionId)
    if (!s) throw new Error('Cuenta no encontrada')
    return { session: s, restaurantName: snap.settings.restaurantName }
  })

export const auditFn = createServerFn({ method: 'GET' })
  .middleware([authed])
  .handler(async () =>
    recentAudit(getDb(), 300).map((a) => ({
      id: a.id,
      date: a.date,
      detail: a.detail,
    })),
  )

// ───────── Importaciones del TPV ─────────

async function fileRows(bytes: Uint8Array, name: string): Promise<string[][]> {
  const lower = name.toLowerCase()
  if (lower.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/node')
    const data = await readSheet(Buffer.from(bytes))
    return data
      .map((row) =>
        row.map((c) =>
          c instanceof Date
            ? c.toISOString().slice(0, 10)
            : c === null || c === undefined
              ? ''
              : String(c),
        ),
      )
      .filter((r) => r.some((c) => c.trim()))
  }
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = decodeCSV(bytes)
    return parseDelimited(text, detectSep(text))
  }
  throw new Error('Formato no compatible. Utiliza CSV o Excel .xlsx')
}

const fileOf = (fd: FormData, key: string) => {
  const f = fd.get(key)
  return f && typeof f === 'object' && 'arrayBuffer' in f && f.size > 0
    ? f
    : null
}

/** Paso 1→2: guarda archivo y foto, interpreta filas y devuelve la vista previa. */
export const previewTpvFn = createServerFn({ method: 'POST' })
  .middleware([authed])
  .validator((d: FormData) => {
    if (!(d instanceof FormData)) throw new Error('Formulario no válido')
    return d
  })
  .handler(async ({ data }) => {
    const kind = String(data.get('kind')) as TpvKind
    const date = String(data.get('date') ?? '')
    const file = fileOf(data, 'file')
    const photo = fileOf(data, 'photo')
    if (!file) throw new Error('Selecciona el archivo de ventas')
    if (file.size > 10 * 1024 * 1024) throw new Error('El archivo supera 10 MB')
    const declaredText = String(data.get('declared') ?? '').trim()
    const declaredCents =
      kind === 'cierre'
        ? declaredText
          ? toCents(numFromCSV(declaredText))
          : null
        : 0
    const bytes = new Uint8Array(await file.arrayBuffer())
    const hash = sha256(bytes)
    const db = getDb()
    const snap = freshSnapshot()
    let photoHash = ''
    if (photo) {
      if (!photo.type.startsWith('image/'))
        throw new Error('Adjunta una imagen JPG, PNG, WebP o HEIC')
      photoHash = await storeFile(
        db,
        new Uint8Array(await photo.arrayBuffer()),
        photo.name,
        photo.type,
      )
    }
    guard(() =>
      checkTpvUpload(snap, { kind, date, hash, photoHash, declaredCents }),
    )
    const rows = await fileRows(bytes, file.name)
    if (rows.length < 2)
      throw new Error('El archivo debe contener cabecera y al menos una fila')
    await storeFile(db, bytes, file.name, file.type || 'text/csv')
    const headers = rows[0].map((x) => String(x).trim())
    const rawRows = rows.slice(1)
    const mapping = snap.tpvProfiles[kind] ?? {}
    const parsed = rowsToData(
      headers,
      rawRows,
      kind,
      date,
      declaredCents ?? 0,
      mapping,
    )
    return {
      kind,
      date,
      hash,
      photoHash,
      fileName: file.name,
      declaredCents: declaredCents ?? 0,
      headers,
      rawRows,
      mapping,
      ...parsed,
    }
  })

/** Paso 3: el servidor vuelve a leer el archivo guardado (no confía en las filas del cliente). */
export const confirmTpvFn = createServerFn({ method: 'POST' })
  .middleware([authed])
  .validator(
    z.object({
      kind: z.enum(['cierre', 'producto']),
      date: z.string(),
      hash: z.string().regex(/^[a-f0-9]{64}$/),
      photoHash: z.string(),
      declaredCents: z.number().int(),
      mapping: z.record(z.string(), z.number().int()),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = getDb()
    const stored = readStoredFile(db, data.hash, false)
    if (!stored)
      throw new Error('El archivo ya no está disponible; vuelve a prepararlo')
    const rows = await fileRows(new Uint8Array(stored.bytes), stored.name)
    return guard(() => {
      const c = confirmTpvImport(
        freshSnapshot(),
        {
          ...data,
          fileName: stored.name,
          headers: rows[0].map((x) => String(x).trim()),
          rawRows: rows.slice(1),
        },
        ctxFor(context.user.id),
      )
      applyChanges(db, c, context.user.id)
      return { ok: true }
    })
  })

// ───────── Gastos con adjunto ─────────

export const saveExpenseFn = createServerFn({ method: 'POST' })
  .middleware([authed])
  .validator((d: FormData) => {
    if (!(d instanceof FormData)) throw new Error('Formulario no válido')
    return d
  })
  .handler(async ({ data, context }) => {
    const db = getDb()
    const doc = fileOf(data, 'document')
    let docHash = '',
      docName = ''
    if (doc) {
      if (doc.size > MAX_UPLOAD) throw new Error('El adjunto supera 15 MB')
      if (
        !/^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/.test(doc.type)
      )
        throw new Error('El adjunto debe ser PDF o imagen')
      docHash = await storeFile(
        db,
        new Uint8Array(await doc.arrayBuffer()),
        doc.name,
        doc.type,
      )
      docName = doc.name
    }
    const input: ExpenseInput = {
      date: String(data.get('date') ?? ''),
      supplier: String(data.get('supplier') ?? ''),
      category: String(data.get('category') ?? ''),
      base: String(data.get('base') ?? ''),
      tax: String(data.get('tax') ?? ''),
      dueDate: String(data.get('dueDate') ?? ''),
      invoice: String(data.get('invoice') ?? ''),
      docName,
      docHash,
    }
    return guard(() => {
      applyChanges(
        db,
        saveExpense(freshSnapshot(), input, ctxFor(context.user.id)),
        context.user.id,
      )
      return { ok: true }
    })
  })

// ───────── Copias JSON ─────────

export const exportBackupFn = createServerFn({ method: 'GET' })
  .middleware([authed])
  .handler(async () =>
    JSON.stringify(
      exportBackup(loadSnapshot(getDb()), allAudit(getDb())),
      null,
      2,
    ),
  )

const backupInput = z.object({ text: z.string().max(25 * 1024 * 1024) })
function parseBackup(text: string) {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('La copia no es un JSON válido')
  }
  return importBackup(raw, businessDate(new Date()), () => crypto.randomUUID())
}

export const previewBackupFn = createServerFn({ method: 'POST' })
  .middleware([authed])
  .validator(backupInput)
  .handler(async ({ data }) =>
    guard(() => {
      const p = parseBackup(data.text)
      return {
        safe: p.safe,
        summary: p.summary,
        warning: p.warning,
        photos: p.photos.length,
      }
    }),
  )

export const confirmBackupFn = createServerFn({ method: 'POST' })
  .middleware([authed])
  .validator(backupInput)
  .handler(async ({ data, context }) => {
    if (context.user.role !== 'admin')
      throw new Error(
        'No autorizado: solo un administrador puede sustituir los datos',
      )
    const p = guard(() => parseBackup(data.text))
    if (!p.safe || !p.snapshot)
      throw new Error('La importación no está validada')
    const db = getDb()
    replaceAll(db, p.snapshot, p.audit, context.user.id)
    for (const ph of p.photos) storeThumbDataUrl(db, ph.hash, ph.dataUrl)
    return { ok: true, summary: p.summary }
  })

// ───────── Web pública (sin sesión) ─────────

export const publicSiteFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const snap = loadSnapshot(getDb())
    return {
      restaurantName: snap.settings.restaurantName,
      menu: publicMenu(snap).map((m) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        description: m.description,
        priceCents: m.priceCents,
        allergens: m.allergens,
      })),
      settings: {
        lunchStart: snap.settings.lunchStart,
        lunchEnd: snap.settings.lunchEnd,
        dinnerStart: snap.settings.dinnerStart,
        dinnerEnd: snap.settings.dinnerEnd,
        closedDays: snap.settings.closedDays,
        onlineMax: snap.settings.onlineMax,
        replyMinutes: snap.settings.replyMinutes,
      },
      today: businessDate(new Date()),
    }
  },
)

// Límite sencillo de solicitudes por IP para el formulario público.
const webHits = new Map<string, number[]>()
export const submitWebRequestFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      firstName: z.string().max(80),
      lastName: z.string().max(120),
      phone: z.string().max(28),
      email: z.string().max(200),
      party: z.union([z.string(), z.number()]),
      date: z.string().max(10),
      time: z.string().max(5),
      notes: z.string().max(800).optional(),
      privacy: z.boolean(),
      website: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { getRequestIP } = await import('@tanstack/react-start/server')
    const ip = getRequestIP({ xForwardedFor: true }) ?? 'local'
    const recent = (webHits.get(ip) ?? []).filter(
      (t) => Date.now() - t < 3600_000,
    )
    if (recent.length >= 5)
      throw new Error(
        'Has enviado demasiadas solicitudes. Llama al restaurante, por favor.',
      )
    webHits.set(ip, [...recent, Date.now()])
    return guard(() => {
      const db = getDb()
      const c = submitWebRequest(loadSnapshot(db), data, ctxFor())
      applyChanges(db, c)
      const r = c.upsert.webRequests![0]
      return { party: r.party, date: r.date, time: r.time }
    })
  })

const token = z.object({ token: z.string().min(20).max(100) })
export const getOfferFn = createServerFn({ method: 'GET' })
  .validator(token)
  .handler(async ({ data }) =>
    publicOffer(freshSnapshot(), data.token, new Date()),
  )

export const answerOfferFn = createServerFn({ method: 'POST' })
  .validator(token.extend({ accept: z.boolean() }))
  .handler(async ({ data }) =>
    guard(() => {
      const db = getDb()
      const snap = freshSnapshot()
      const c = data.accept
        ? clientAcceptOffer(snap, data.token, ctxFor())
        : clientDeclineOffer(snap, data.token, ctxFor())
      applyChanges(db, c)
      return { ok: true }
    }),
  )
