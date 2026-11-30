/**
 * Solicitudes de reserva desde la web pública. Una solicitud nunca asigna mesa por sí sola:
 * el restaurante la acepta, la rechaza o propone otra fecha/hora; el cliente acepta la propuesta
 * con un enlace con token y caducidad. Reglas R46–R52.
 */
import type {
  Ctx,
  Reservation,
  Snapshot,
  WebRequest,
  WebRequestStatus,
} from './types'
import { audit, changes, fail, up } from './types'
import { availableChoices } from './reservations'
import { find } from './costs'
import { businessDate, dateValid, requirePos, timeValid } from './util'

export const WEB_STATUS_ES: Record<WebRequestStatus, string> = {
  pendiente: 'Pendiente de respuesta',
  aceptada: 'Aceptada por restaurante',
  rechazada: 'Rechazada',
  propuesta_enviada: 'Propuesta enviada',
  confirmada: 'Confirmada por cliente',
  no_aceptada: 'Propuesta no aceptada',
  caducada: 'Propuesta caducada',
}

const offerExpired = (r: WebRequest, now: Date) =>
  !!r.offerExpiresAt && now.getTime() > new Date(r.offerExpiresAt).getTime()
export const webPending = (snap: Pick<Snapshot, 'webRequests'>) =>
  snap.webRequests.filter((x) => x.status === 'pendiente')
export const webWaiting = (snap: Pick<Snapshot, 'webRequests'>, now: Date) =>
  snap.webRequests.filter(
    (x) => x.status === 'propuesta_enviada' && !offerExpired(x, now),
  )

/** Minutos restantes del plazo objetivo de respuesta (negativo si se ha superado). R47 */
export function minutesLeft(r: WebRequest, now: Date, replyMinutes: number) {
  return Math.ceil(
    (new Date(r.createdAt).getTime() + replyMinutes * 60000 - now.getTime()) /
      60000,
  )
}

const hist = (r: WebRequest, now: Date, action: string) => [
  ...(r.history || []),
  { at: now.toISOString(), action },
]

/** Propuestas caducadas pasan a «caducada». Se aplica al leer los datos. R50 */
export function expireOffers(snap: Snapshot, ctx: Ctx) {
  const c = changes()
  for (const r of snap.webRequests)
    if (r.status === 'propuesta_enviada' && offerExpired(r, ctx.now))
      up(c, 'webRequests', {
        ...r,
        status: 'caducada',
        history: hist(r, ctx.now, 'Propuesta caducada sin aceptación'),
      })
  return c
}

export interface WebRequestInput {
  firstName: string
  lastName: string
  phone: string
  email: string
  party: string | number
  date: string
  time: string
  notes?: string
  privacy: boolean
  website?: string // honeypot
}

/** Formulario público: todos los datos de contacto y la casilla de privacidad son obligatorios. R46 */
export function submitWebRequest(snap: Snapshot, d: WebRequestInput, ctx: Ctx) {
  if (d.website) fail('Solicitud rechazada')
  const first = String(d.firstName || '').trim(),
    last = String(d.lastName || '').trim(),
    phone = String(d.phone || '').trim(),
    email = String(d.email || '').trim()
  if (!first || !last || !phone || !email)
    fail('Completa nombre, apellidos, teléfono y correo electrónico')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail('Correo electrónico inválido')
  if (!/^[+\d\s()-]{7,28}$/.test(phone)) fail('Teléfono inválido')
  const party = requirePos(d.party, 'Comensales', true)
  if (party > snap.settings.onlineMax)
    fail(
      `Para grupos de más de ${snap.settings.onlineMax} personas llama al restaurante`,
    )
  if (!dateValid(d.date) || d.date < businessDate(ctx.now))
    fail('La fecha de solicitud debe ser válida y no estar en el pasado')
  if (!timeValid(d.time)) fail('Hora inválida')
  if (!d.privacy) fail('Debes aceptar la política de privacidad')
  if (
    first.length > 80 ||
    last.length > 120 ||
    email.length > 200 ||
    String(d.notes || '').length > 800
  )
    fail('Algún campo es demasiado largo')
  const r: WebRequest = {
    id: ctx.id(),
    firstName: first,
    lastName: last,
    phone,
    email,
    party,
    date: d.date,
    time: d.time,
    notes: String(d.notes || '').trim(),
    status: 'pendiente',
    createdAt: ctx.now.toISOString(),
    respondedAt: null,
    replyMessage: null,
    offerMessage: null,
    offerDate: null,
    offerTime: null,
    offerTableIds: null,
    offerExpiresAt: null,
    token: null,
    reservationId: null,
    tableIds: null,
    acceptedAt: null,
    history: [
      { at: ctx.now.toISOString(), action: 'Solicitud recibida desde la web' },
    ],
  }
  return audit(
    up(changes(), 'webRequests', r),
    `Nueva solicitud web: ${first} ${last}`,
    { entity: 'webRequests', entityId: r.id },
  )
}

function chooseAvailable(
  snap: Snapshot,
  date: string,
  time: string,
  tableChoice: string,
  today: string,
) {
  const ids = String(tableChoice || '')
    .split(',')
    .filter(Boolean)
  if (!ids.length) fail('Selecciona una mesa libre en la fecha y hora elegidas')
  if (
    !availableChoices(snap, date, time, '', snap.settings.duration, today).some(
      (x) => x.ids.join(',') === ids.join(','),
    )
  )
    fail('La mesa ya no está libre; revisa la agenda y prepara otra propuesta')
  return ids
}

function bookingFrom(
  snap: Snapshot,
  r: WebRequest,
  date: string,
  time: string,
  ids: string[],
  ctx: Ctx,
): Reservation {
  return {
    id: ctx.id(),
    name: `${r.firstName} ${r.lastName}`,
    phone: r.phone,
    email: r.email,
    party: r.party,
    date,
    time,
    duration: snap.settings.duration,
    source: 'web',
    status: 'confirmed',
    notes: r.notes,
    tableIds: ids,
    requestId: r.id,
    anonymizedAt: null,
    createdAt: ctx.now.toISOString(),
    updatedAt: null,
  }
}

const pendingGuard = (snap: Snapshot, id: string) => {
  const r = find(snap.webRequests, id)
  if (!r || r.status !== 'pendiente') fail('La solicitud ya ha sido tramitada')
  return r
}

/** Aceptar tal cual: crea la reserva confirmada con la mesa elegida. R48 */
export function acceptWebRequest(
  snap: Snapshot,
  d: { requestId: string; tableChoice: string },
  ctx: Ctx,
) {
  const r = pendingGuard(snap, d.requestId)
  const ids = chooseAvailable(
    snap,
    r.date,
    r.time,
    d.tableChoice,
    businessDate(ctx.now),
  )
  const b = bookingFrom(snap, r, r.date, r.time, ids, ctx)
  const c = up(changes(), 'reservations', b)
  up(c, 'webRequests', {
    ...r,
    status: 'aceptada',
    respondedAt: ctx.now.toISOString(),
    reservationId: b.id,
    tableIds: ids,
    history: hist(r, ctx.now, 'Aceptada por el restaurante'),
  })
  return audit(c, 'Solicitud aceptada y reserva confirmada: ' + r.firstName)
}

export function rejectWebRequest(
  snap: Snapshot,
  d: { requestId: string; message?: string },
  ctx: Ctx,
) {
  const r = pendingGuard(snap, d.requestId)
  return audit(
    up(changes(), 'webRequests', {
      ...r,
      status: 'rechazada',
      replyMessage: String(d.message || '').trim(),
      respondedAt: ctx.now.toISOString(),
      history: hist(r, ctx.now, 'Solicitud rechazada'),
    }),
    'Solicitud rechazada: ' + r.firstName,
  )
}

/** Proponer otra fecha/hora con mensaje: genera un enlace con token que caduca. R49 */
export function proposeWebRequest(
  snap: Snapshot,
  d: {
    requestId: string
    offerDate: string
    offerTime: string
    tableChoice?: string
    message: string
  },
  ctx: Ctx,
  token: string,
) {
  const r = pendingGuard(snap, d.requestId)
  const message = String(d.message || '').trim()
  if (message.length < 8) fail('Redacta una explicación para el cliente')
  const today = businessDate(ctx.now)
  if (!dateValid(d.offerDate) || d.offerDate < today || !timeValid(d.offerTime))
    fail('Indica fecha y hora válidas')
  const ids = String(d.tableChoice || '')
    .split(',')
    .filter(Boolean)
  if (
    ids.length &&
    !availableChoices(
      snap,
      d.offerDate,
      d.offerTime,
      '',
      snap.settings.duration,
      today,
    ).some((x) => x.ids.join(',') === ids.join(','))
  )
    fail(
      'La mesa elegida no está disponible en el horario propuesto. Puedes dejarla sin asignar por ahora.',
    )
  return audit(
    up(changes(), 'webRequests', {
      ...r,
      status: 'propuesta_enviada',
      respondedAt: ctx.now.toISOString(),
      offerMessage: message,
      offerDate: d.offerDate,
      offerTime: d.offerTime,
      offerTableIds: ids,
      token,
      offerExpiresAt: new Date(
        ctx.now.getTime() + snap.settings.offerMinutes * 60000,
      ).toISOString(),
      history: hist(r, ctx.now, 'Propuesta preparada para el cliente'),
    }),
    'Propuesta creada; pendiente de aceptación: ' + r.firstName,
  )
}

export function withdrawOffer(snap: Snapshot, id: string, ctx: Ctx) {
  const r = find(snap.webRequests, id)
  if (!r || r.status !== 'propuesta_enviada')
    fail('No hay una propuesta activa')
  return audit(
    up(changes(), 'webRequests', {
      ...r,
      status: 'pendiente',
      token: null,
      history: hist(r, ctx.now, 'Propuesta retirada por el restaurante'),
    }),
    'Propuesta retirada',
  )
}

/**
 * El cliente acepta desde su enlace. Si la mesa ofrecida ya no está libre, no se sustituye
 * por otra sin consultarle (R51). Una propuesta caducada no se puede aceptar (R50).
 */
export function clientAcceptOffer(snap: Snapshot, token: string, ctx: Ctx) {
  const r =
    snap.webRequests.find(
      (x) => x.token && x.token === token && x.status === 'propuesta_enviada',
    ) ?? fail('Propuesta no disponible')
  if (offerExpired(r, ctx.now))
    fail('La propuesta caducó. Solicita al restaurante una nueva propuesta.')
  const today = businessDate(ctx.now)
  const available = availableChoices(
    snap,
    r.offerDate!,
    r.offerTime!,
    '',
    snap.settings.duration,
    today,
  )
  let chosen = (r.offerTableIds || []).join(',')
  if (chosen && !available.some((x) => x.ids.join(',') === chosen))
    fail(
      'La mesa ofrecida ya no está disponible. El restaurante debe preparar una nueva propuesta.',
    )
  if (!chosen) chosen = available[0]?.ids.join(',') || ''
  if (!chosen)
    fail(
      'Ya no queda una mesa disponible. El restaurante debe ofrecer otra alternativa; no se ha confirmado la reserva.',
    )
  const ids = chooseAvailable(snap, r.offerDate!, r.offerTime!, chosen, today)
  const b = bookingFrom(snap, r, r.offerDate!, r.offerTime!, ids, ctx)
  const c = up(changes(), 'reservations', b)
  up(c, 'webRequests', {
    ...r,
    status: 'confirmada',
    acceptedAt: ctx.now.toISOString(),
    reservationId: b.id,
    tableIds: ids,
    token: null,
    history: hist(r, ctx.now, 'Cliente aceptó la propuesta'),
  })
  return audit(c, 'Propuesta aceptada por el cliente; reserva confirmada')
}

export function clientDeclineOffer(snap: Snapshot, token: string, ctx: Ctx) {
  const r =
    snap.webRequests.find(
      (x) => x.token && x.token === token && x.status === 'propuesta_enviada',
    ) ?? fail('Propuesta no disponible')
  return audit(
    up(changes(), 'webRequests', {
      ...r,
      status: 'no_aceptada',
      token: null,
      history: hist(r, ctx.now, 'Cliente rechazó la propuesta'),
    }),
    'Propuesta no aceptada por el cliente',
  )
}

/** Vista pública mínima de una propuesta (sin datos de otros clientes). */
export function publicOffer(snap: Snapshot, token: string, now: Date) {
  const r = snap.webRequests.find(
    (x) => x.token && x.token === token && x.status === 'propuesta_enviada',
  )
  if (!r) return null
  return {
    name: `${r.firstName} ${r.lastName}`,
    party: r.party,
    message: r.offerMessage ?? '',
    date: r.offerDate ?? '',
    time: r.offerTime ?? '',
    expiresAt: r.offerExpiresAt ?? '',
    expired: offerExpired(r, now),
  }
}
