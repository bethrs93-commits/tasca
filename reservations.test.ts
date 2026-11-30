import { describe, expect, it } from 'vitest'
import { base, run, testCtx } from './helpers'
import * as r from '#/domain/reservations'
import * as w from '#/domain/webRequests'

const ctx = testCtx('2026-12-05T12:00:00Z')

function sala() {
  return run(
    base(),
    (s) =>
      r.saveTable(
        s,
        { name: 'S1', zone: 'Sala', shape: 'rect', combinable: true },
        ctx,
      ),
    (s) =>
      r.saveTable(
        s,
        { name: 'S2', zone: 'Sala', shape: 'rect', combinable: true },
        ctx,
      ),
    (s) =>
      r.saveTable(
        s,
        { name: 'T1', zone: 'Terraza', shape: 'rect', combinable: true },
        ctx,
      ),
  )
}
const booking = (
  s: ReturnType<typeof sala>,
  extra: Partial<r.BookingInput> = {},
): r.BookingInput => ({
  name: 'García',
  party: 4,
  date: '2026-12-05',
  time: '21:00',
  duration: 90,
  source: 'phone',
  tableChoice: s.diningTables[0].id,
  ...extra,
})

describe('disponibilidad (R29–R30)', () => {
  it('ofrece mesas individuales y combinaciones de la misma zona', () => {
    const labels = r
      .availableChoices(sala(), '2026-12-05', '21:00')
      .map((c) => c.label)
    expect(labels).toContain('S1 + S2 · mesas combinadas')
    expect(labels.some((l) => l.includes('S1 + T1'))).toBe(false)
  })

  it('no solapa reservas en la misma mesa', () => {
    let s = sala()
    s = run(s, (s) => r.createBooking(s, booking(s), ctx))
    expect(
      r.tableFree(s, s.diningTables[0].id, '2026-12-05', '22:00', 90),
    ).toBe(false)
    expect(
      r.tableFree(s, s.diningTables[0].id, '2026-12-05', '22:30', 90),
    ).toBe(true)
    expect(() =>
      r.createBooking(s, booking(s, { time: '22:00' }), ctx),
    ).toThrow(/ya no están disponibles/)
  })
})

describe('reservas internas (R31–R35)', () => {
  it('fuera de horario o en día de cierre exige confirmación expresa', () => {
    const s = sala()
    expect(() =>
      r.createBooking(s, booking(s, { time: '18:00' }), ctx),
    ).toThrow(/confirma expresamente/)
    expect(() =>
      r.createBooking(s, booking(s, { date: '2026-12-07' }), ctx),
    ).toThrow(/confirma expresamente/) // lunes
    expect(() =>
      r.createBooking(
        s,
        booking(s, { time: '18:00', overrideHours: true }),
        ctx,
      ),
    ).not.toThrow()
  })

  it('el teléfono es opcional en reservas internas y la edición no choca consigo misma', () => {
    let s = sala()
    s = run(s, (s) => r.createBooking(s, booking(s), ctx))
    const res = s.reservations[0]
    expect(res.phone).toBe('')
    s = run(s, (s) =>
      r.updateBooking(
        s,
        {
          ...booking(s),
          id: res.id,
          time: '21:30',
          status: 'confirmed',
          notes: 'trona',
        },
        ctx,
      ),
    )
    expect(s.reservations[0]).toMatchObject({ time: '21:30', notes: 'trona' })
  })

  it('flujo de estados y no-shows por teléfono', () => {
    let s = sala()
    s = run(
      s,
      (s) => r.createBooking(s, booking(s, { phone: '600111222' }), ctx),
      (s) =>
        r.setBookingStatus(s, { id: s.reservations[0].id, action: 'next' }),
    )
    expect(s.reservations[0].status).toBe('seated')
    s = run(s, (s) =>
      r.setBookingStatus(s, { id: s.reservations[0].id, action: 'no_show' }),
    )
    expect(r.noShows(s, '600111222')).toBe(1)
  })

  it('anonimiza clientes que superan el plazo de conservación', () => {
    let s = sala()
    s = run(s, (s) =>
      r.createBooking(
        s,
        booking(s, {
          phone: '600333444',
          date: '2025-11-01',
          overrideHours: true,
        }),
        testCtx('2025-10-01T10:00:00Z'),
      ),
    )
    s = run(s, (s) => r.anonymizeReservations(s, ctx))
    expect(s.reservations[0]).toMatchObject({
      name: 'Cliente anonimizado',
      phone: '',
      party: 4,
      date: '2025-11-01',
    })
  })
})

describe('solicitudes web (R46–R52)', () => {
  const req = (extra: Partial<w.WebRequestInput> = {}): w.WebRequestInput => ({
    firstName: 'Ana',
    lastName: 'Pérez',
    phone: '600 123 456',
    email: 'ana@example.com',
    party: 2,
    date: '2026-12-06',
    time: '21:00',
    privacy: true,
    ...extra,
  })

  it('exige privacidad, datos válidos y respeta el máximo online', () => {
    const s = sala()
    expect(() => w.submitWebRequest(s, req({ privacy: false }), ctx)).toThrow(
      /privacidad/,
    )
    expect(() => w.submitWebRequest(s, req({ email: 'x' }), ctx)).toThrow(
      /Correo/,
    )
    expect(() => w.submitWebRequest(s, req({ party: 12 }), ctx)).toThrow(
      /llama al restaurante/,
    )
    expect(() =>
      w.submitWebRequest(s, req({ date: '2026-12-01' }), ctx),
    ).toThrow(/pasado/)
  })

  it('la solicitud no asigna mesa hasta aceptarla', () => {
    let s = run(sala(), (s) => w.submitWebRequest(s, req(), ctx))
    expect(s.reservations).toHaveLength(0)
    s = run(s, (s) =>
      w.acceptWebRequest(
        s,
        { requestId: s.webRequests[0].id, tableChoice: s.diningTables[0].id },
        ctx,
      ),
    )
    expect(s.webRequests[0].status).toBe('aceptada')
    expect(s.reservations[0]).toMatchObject({
      source: 'web',
      status: 'confirmed',
      requestId: s.webRequests[0].id,
    })
  })

  it('propuesta con enlace: el cliente acepta antes de caducar', () => {
    let s = run(sala(), (s) => w.submitWebRequest(s, req(), ctx))
    s = run(s, (s) =>
      w.proposeWebRequest(
        s,
        {
          requestId: s.webRequests[0].id,
          offerDate: '2026-12-06',
          offerTime: '22:00',
          message: 'Podemos a las 22:00 en terraza',
        },
        ctx,
        'tok-1234567890123456789012',
      ),
    )
    expect(
      w.publicOffer(s, 'tok-1234567890123456789012', ctx.now),
    ).toMatchObject({ time: '22:00', expired: false })
    s = run(s, (s) => w.clientAcceptOffer(s, 'tok-1234567890123456789012', ctx))
    expect(s.webRequests[0].status).toBe('confirmada')
    expect(s.reservations[0].time).toBe('22:00')
  })

  it('una propuesta caducada no se puede aceptar y se marca como caducada', () => {
    let s = run(sala(), (s) => w.submitWebRequest(s, req(), ctx))
    s = run(s, (s) =>
      w.proposeWebRequest(
        s,
        {
          requestId: s.webRequests[0].id,
          offerDate: '2026-12-06',
          offerTime: '22:00',
          message: 'Te proponemos otra hora',
        },
        ctx,
        'tok-abcdefghijabcdefghij',
      ),
    )
    const later = testCtx('2026-12-05T15:00:00Z') // > 120 min
    expect(() =>
      w.clientAcceptOffer(s, 'tok-abcdefghijabcdefghij', later),
    ).toThrow(/caducó/)
    s = run(s, (s) => w.expireOffers(s, later))
    expect(s.webRequests[0].status).toBe('caducada')
  })
})
