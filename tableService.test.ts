/**
 * Cobertura funcional de TASCA v0.9.4 (PRUEBAS_Y_COBERTURA.md) — parte de dominio.
 * Los flujos de pantalla equivalentes están en tests/e2e/01-ventas-mesa.spec.ts.
 */
import { describe, expect, it } from 'vitest'
import { base, run, testCtx } from './helpers'
import * as m from '#/domain/menu'
import * as r from '#/domain/reservations'
import * as t from '#/domain/tableService'
import { dailyEffective } from '#/domain/activity'
import { businessSalesMonth } from '#/domain/insights'

const ctx = testCtx('2026-12-05T20:00:00Z')

function restaurant() {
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
        { name: 'T1', zone: 'Terraza', shape: 'round', combinable: false },
        ctx,
      ),
    (s) =>
      r.saveTable(
        s,
        { name: 'B1', zone: 'Barra', shape: 'rect', combinable: false },
        ctx,
      ),
    (s) =>
      m.saveMenuItem(
        s,
        {
          name: 'Croquetas',
          category: 'Entrantes',
          price: '9,50',
          tax: '7',
          active: true,
          visibleWeb: true,
          allergens: ['gluten', 'leche'],
        },
        ctx,
      ),
    (s) =>
      m.saveMenuItem(
        s,
        {
          name: 'Caña',
          category: 'Bebidas',
          price: '2,20',
          tax: '7',
          active: true,
          visibleWeb: false,
          allergens: [],
        },
        ctx,
      ),
  )
}

describe('zonas y mesas (R36)', () => {
  it('muestra Sala y Terraza primero y después las zonas creadas', () => {
    expect(t.zones(restaurant())).toEqual(['Sala', 'Terraza', 'Barra'])
  })
})

describe('cuentas de mesa (R37–R45)', () => {
  it('abrir mesa exige comensales y copia la carta', () => {
    const s = restaurant()
    expect(() =>
      t.openSession(s, { tableId: s.diningTables[0].id, covers: '0' }, ctx),
    ).toThrow(/Comensales/)
    const s2 = run(s, (s) =>
      t.openSession(s, { tableId: s.diningTables[0].id, covers: 4 }, ctx),
    )
    const sess = s2.tableSessions[0]
    expect(sess.covers).toBe(4)
    expect(sess.catalogSnapshot.map((x) => x.name).sort()).toEqual([
      'Caña',
      'Croquetas',
    ])
    expect(() =>
      t.openSession(s2, { tableId: s.diningTables[0].id, covers: 2 }, ctx),
    ).toThrow(/ya tiene una cuenta abierta/)
  })

  it('cambios de carta no alteran cuentas abiertas ni cerradas', () => {
    let s = restaurant()
    s = run(
      s,
      (s) =>
        t.openSession(s, { tableId: s.diningTables[0].id, covers: 2 }, ctx),
      (s) =>
        t.addDish(
          s,
          { sessionId: s.tableSessions[0].id, menuId: s.menuItems[0].id },
          ctx,
        ),
    )
    const croquetas = s.menuItems[0]
    s = run(s, (s) =>
      m.saveMenuItem(
        s,
        { ...croquetas, price: '12', tax: '7', allergens: croquetas.allergens },
        ctx,
      ),
    )
    expect(s.menuItems[0].priceCents).toBe(1200)
    // la línea ya anotada y una nueva línea se valoran al precio de apertura
    s = run(s, (s) =>
      t.addDish(
        s,
        { sessionId: s.tableSessions[0].id, menuId: croquetas.id },
        ctx,
      ),
    )
    expect(s.tableSessions[0].lines.map((l) => l.priceCents)).toEqual([
      950, 950,
    ])
    s = run(s, (s) =>
      t.closeSession(
        s,
        {
          sessionId: s.tableSessions[0].id,
          method: 'efectivo',
          docType: 'ninguno',
        },
        ctx,
      ),
    )
    s = run(s, (s) =>
      m.saveMenuItem(
        s,
        { ...s.menuItems[0], price: '15', tax: '7', allergens: [] },
        ctx,
      ),
    )
    expect(s.tableSessions[0].totalSnapshotCents).toBe(1900)
    expect(t.sessionTotalCents(s.tableSessions[0])).toBe(1900)
  })

  it('editar cantidad, invitar parte o todo y quitar plato', () => {
    let s = restaurant()
    s = run(
      s,
      (s) =>
        t.openSession(s, { tableId: s.diningTables[1].id, covers: 3 }, ctx),
      (s) =>
        t.addDish(
          s,
          { sessionId: s.tableSessions[0].id, menuId: s.menuItems[0].id },
          ctx,
        ),
      (s) =>
        t.addDish(
          s,
          { sessionId: s.tableSessions[0].id, menuId: s.menuItems[1].id },
          ctx,
        ),
    )
    const sid = s.tableSessions[0].id
    const [croq, cana] = s.tableSessions[0].lines
    s = run(s, (s) =>
      t.editLine(s, { sessionId: sid, lineId: croq.id, qty: 3, giftQty: 1 }),
    )
    expect(t.sessionTotalCents(s.tableSessions[0])).toBe(950 * 2 + 220)
    expect(t.sessionGiftCents(s.tableSessions[0])).toBe(950)
    expect(() =>
      t.editLine(s, { sessionId: sid, lineId: croq.id, qty: 2, giftQty: 3 }),
    ).toThrow(/invitadas/)
    s = run(s, (s) => t.toggleGift(s, { sessionId: sid, lineId: cana.id }))
    expect(s.tableSessions[0].lines[1].giftQty).toBe(1)
    s = run(s, (s) => t.toggleGift(s, { sessionId: sid, lineId: cana.id }))
    expect(s.tableSessions[0].lines[1].giftQty).toBe(0)
    s = run(s, (s) => t.removeLine(s, { sessionId: sid, lineId: cana.id }))
    expect(s.tableSessions[0].lines).toHaveLength(1)
  })

  it('efectivo, tarjeta y pago mixto; el mixto que no cuadra se rechaza', () => {
    let s = restaurant()
    s = run(
      s,
      (s) =>
        t.openSession(s, { tableId: s.diningTables[0].id, covers: 2 }, ctx),
      (s) =>
        t.addDish(
          s,
          { sessionId: s.tableSessions[0].id, menuId: s.menuItems[0].id },
          ctx,
        ),
      (s) =>
        t.addDish(
          s,
          { sessionId: s.tableSessions[0].id, menuId: s.menuItems[1].id },
          ctx,
        ),
    )
    const sid = s.tableSessions[0].id
    expect(() =>
      t.closeSession(
        s,
        {
          sessionId: sid,
          method: 'mixto',
          cash: '5',
          card: '5',
          docType: 'ninguno',
        },
        ctx,
      ),
    ).toThrow(/no coinciden/)
    s = run(s, (s) =>
      t.closeSession(
        s,
        {
          sessionId: sid,
          method: 'mixto',
          cash: '5,70',
          card: '6',
          docType: 'ninguno',
        },
        ctx,
      ),
    )
    expect(s.tableSessions[0].payments).toMatchObject({
      method: 'mixto',
      cashCents: 570,
      cardCents: 600,
      totalCents: 1170,
      kind: 'declaracion_interna_no_fiscal',
    })
    expect(s.tableSessions[0].status).toBe('cerrada')
  })

  it('no se cierra una cuenta vacía', () => {
    const s = run(restaurant(), (s) =>
      t.openSession(s, { tableId: s.diningTables[0].id, covers: 2 }, ctx),
    )
    expect(() =>
      t.closeSession(
        s,
        {
          sessionId: s.tableSessions[0].id,
          method: 'tarjeta',
          docType: 'ninguno',
        },
        ctx,
      ),
    ).toThrow(/al menos un plato/)
  })

  it('solicitud de factura completa exige los datos del cliente y queda pendiente de emitir en el TPV', () => {
    let s = run(
      restaurant(),
      (s) =>
        t.openSession(s, { tableId: s.diningTables[0].id, covers: 2 }, ctx),
      (s) =>
        t.addDish(
          s,
          { sessionId: s.tableSessions[0].id, menuId: s.menuItems[0].id },
          ctx,
        ),
    )
    const sid = s.tableSessions[0].id
    expect(() =>
      t.closeSession(
        s,
        {
          sessionId: sid,
          method: 'tarjeta',
          docType: 'completa',
          customerName: 'ACME',
        },
        ctx,
      ),
    ).toThrow(/razón social/)
    s = run(s, (s) =>
      t.closeSession(
        s,
        {
          sessionId: sid,
          method: 'tarjeta',
          docType: 'completa',
          customerName: 'Empresa Ficticia SL',
          customerTaxId: 'B00000000',
          customerAddress: 'Calle Falsa 1',
        },
        ctx,
      ),
    )
    expect(s.tableSessions[0].fiscalRequest).toMatchObject({
      type: 'completa',
      status: 'pendiente_emision_tpv',
      customerTaxId: 'B00000000',
    })
    expect(t.docLabel(s.tableSessions[0])).toMatch(/preparar en TPV/)
    s = run(s, (s) =>
      t.setTpvReference(
        s,
        { sessionId: sid, reference: 'FACT-2026-00018' },
        ctx,
      ),
    )
    expect(s.tableSessions[0].payments?.tpvReference).toBe('FACT-2026-00018')
  })

  it('las cuentas de mesa no suman a las ventas del TPV (R40)', () => {
    const s = run(
      restaurant(),
      (s) =>
        t.openSession(s, { tableId: s.diningTables[0].id, covers: 2 }, ctx),
      (s) =>
        t.addDish(
          s,
          { sessionId: s.tableSessions[0].id, menuId: s.menuItems[0].id },
          ctx,
        ),
      (s) =>
        t.closeSession(
          s,
          {
            sessionId: s.tableSessions[0].id,
            method: 'efectivo',
            docType: 'ninguno',
          },
          ctx,
        ),
    )
    expect(dailyEffective(s)).toHaveLength(0)
    expect(businessSalesMonth(s, '2026-12').grossCents).toBe(0)
  })

  it('una cuenta abierta bloquea la mesa para nuevas reservas del día (R33)', () => {
    const s = run(restaurant(), (s) =>
      t.openSession(s, { tableId: s.diningTables[0].id, covers: 2 }, ctx),
    )
    const ids = r
      .availableChoices(s, '2026-12-05', '21:00', '', 90, '2026-12-05')
      .map((x) => x.ids.join(','))
    expect(ids).not.toContain(s.diningTables[0].id)
    expect(
      r
        .availableChoices(s, '2026-12-06', '21:00', '', 90, '2026-12-05')
        .map((x) => x.ids.join(',')),
    ).toContain(s.diningTables[0].id)
  })
})
