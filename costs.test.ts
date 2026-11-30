import { describe, expect, it } from 'vitest'
import { base, run, testCtx } from './helpers'
import * as c from '#/domain/costs'
import * as sh from '#/domain/shared'

const ctx = testCtx()

function kitchen() {
  return run(
    base(),
    (s) => c.saveProduct(s, { name: 'Papas', unit: 'g', merma: 20 }, ctx),
    (s) => c.saveProduct(s, { name: 'Aceite', unit: 'ml', merma: 0 }, ctx),
    (s) =>
      c.savePurchase(
        s,
        {
          productId: s.products[0].id,
          qty: '10',
          unit: 'kg',
          price: '10,70',
          tax: '7',
          priceMode: 'incluido',
          date: '2026-12-01',
        },
        ctx,
      ),
    (s) =>
      c.savePurchase(
        s,
        {
          productId: s.products[1].id,
          qty: '5',
          unit: 'L',
          price: '20',
          tax: '7',
          priceMode: 'excluido',
          date: '2026-12-01',
        },
        ctx,
      ),
  )
}

describe('precios de referencia (R02–R04)', () => {
  it('usa la base imponible de la compra más reciente por unidad base', () => {
    const s = kitchen()
    const papas = s.products[0]
    // 10,70 € IGIC 7 % incluido → base 10 € / 10.000 g
    expect(c.unitCost(s, papas)).toBeCloseTo(0.001, 10)
    const aceite = s.products[1]
    expect(c.unitCost(s, aceite)).toBeCloseTo(20 / 5000, 10)
  })

  it('aplica la merma cuando la cantidad es neta', () => {
    const s = kitchen()
    // 200 g netos con 20 % de merma = 250 g brutos × 0,001 €
    expect(c.costProduct(s, s.products[0].id, 200, 'neto')).toBeCloseTo(
      0.25,
      10,
    )
    expect(c.costProduct(s, s.products[0].id, 200, 'bruto')).toBeCloseTo(
      0.2,
      10,
    )
  })

  it('rechaza unidades de compra incompatibles y guarda importes en céntimos', () => {
    const s = kitchen()
    expect(() =>
      c.savePurchase(
        s,
        {
          productId: s.products[0].id,
          qty: 1,
          unit: 'L',
          price: 1,
          tax: 0,
          priceMode: 'incluido',
        },
        ctx,
      ),
    ).toThrow(/unidad de compra/)
    expect(s.purchases[0].priceCents).toBe(1070)
    expect(s.purchases[0].taxBp).toBe(700)
  })

  it('bloquea cambiar la unidad de un producto en uso', () => {
    const s = kitchen()
    expect(() =>
      c.saveProduct(
        s,
        { id: s.products[0].id, name: 'Papas', unit: 'ud', merma: 0 },
        ctx,
      ),
    ).toThrow(/unidad/)
  })
})

describe('escandallos y gastos compartidos (R05–R08)', () => {
  it('suma ingredientes y gasto compartido por ración', () => {
    let s = kitchen()
    s = run(
      s,
      (s) =>
        c.saveGroup(
          s,
          {
            name: 'Aceite freidora',
            productId: s.products[1].id,
            type: 'ciclo',
            quantity: 5000,
            servings: 100,
          },
          ctx,
        ),
      (s) => c.saveRecipe(s, { name: 'Papas fritas', servings: 4 }, ctx),
      (s) =>
        c.saveIngredient(
          s,
          {
            recipeId: s.recipes[0].id,
            productId: s.products[0].id,
            qty: 200,
            mode: 'bruto',
            scope: 'racion',
          },
          ctx,
        ),
      (s) => c.linkGroup(s, s.recipes[0].id, s.sharedGroups[0].id),
    )
    const cost = c.recipeCost(s, s.recipes[0])
    expect(s.recipes[0].ingredients[0].qty).toBe(800) // 200 g por ración × 4
    expect(cost.ingredients).toBeCloseTo(0.8, 10)
    expect(cost.shared).toBeCloseTo((20 / 100) * 4, 10) // 0,20 €/ración × 4
    expect(cost.per).toBeCloseTo(0.4, 10)
  })

  it('no permite el mismo producto como ingrediente y como gasto compartido', () => {
    let s = kitchen()
    s = run(
      s,
      (s) =>
        c.saveGroup(
          s,
          {
            name: 'Aceite freidora',
            productId: s.products[1].id,
            type: 'ciclo',
            quantity: 5000,
            servings: 100,
          },
          ctx,
        ),
      (s) => c.saveRecipe(s, { name: 'Calamares', servings: 1 }, ctx),
      (s) =>
        c.saveIngredient(
          s,
          {
            recipeId: s.recipes[0].id,
            productId: s.products[1].id,
            qty: 50,
            mode: 'bruto',
          },
          ctx,
        ),
    )
    expect(() => c.linkGroup(s, s.recipes[0].id, s.sharedGroups[0].id)).toThrow(
      /ingrediente directo/,
    )
  })

  it('no elimina recetas con movimientos históricos', () => {
    let s = kitchen()
    s = run(
      s,
      (s) => c.saveRecipe(s, { name: 'Papas', servings: 1 }, ctx),
      (s) =>
        c.addEvent(
          s,
          { kind: 'venta', recipeId: s.recipes[0].id, qty: 3 },
          ctx,
        ),
    )
    expect(() => c.removeRecipe(s, s.recipes[0].id)).toThrow(/históricas/)
  })
})

describe('ciclos, conciliaciones y aprobaciones (R11–R17)', () => {
  function withCycle() {
    let s = kitchen()
    s = run(
      s,
      (s) =>
        c.saveGroup(
          s,
          {
            name: 'Aceite freidora',
            productId: s.products[1].id,
            type: 'ciclo',
            quantity: 5000,
            servings: 100,
          },
          ctx,
        ),
      (s) => c.saveRecipe(s, { name: 'Papas fritas', servings: 1 }, ctx),
      (s) => c.linkGroup(s, s.recipes[0].id, s.sharedGroups[0].id),
      (s) =>
        sh.openCycle(
          s,
          { groupId: s.sharedGroups[0].id, date: '2026-12-01' },
          ctx,
        ),
      (s) =>
        c.addEvent(
          s,
          {
            kind: 'venta',
            recipeId: s.recipes[0].id,
            qty: 80,
            date: '2026-12-02',
          },
          ctx,
        ),
    )
    return s
  }

  it('cerrar un ciclo genera una propuesta, sin cambiar el estándar', () => {
    let s = withCycle()
    const before = c.groupStandard(s, s.sharedGroups[0])
    s = run(s, (s) =>
      sh.closeCycle(s, { id: s.cycles[0].id, endDate: '2026-12-03' }, ctx),
    )
    expect(s.cycles[0].servings).toBe(80)
    expect(c.groupStandard(s, s.sharedGroups[0])).toBeCloseTo(before, 10)
    const r = sh.reviews(s)
    expect(r).toHaveLength(1)
    expect(r[0].newCost).toBeCloseTo(20 / 80, 10)
  })

  it('aprobar guarda el rendimiento por ración y queda en el historial', () => {
    let s = withCycle()
    s = run(
      s,
      (s) =>
        sh.closeCycle(s, { id: s.cycles[0].id, endDate: '2026-12-03' }, ctx),
      (s) =>
        sh.decide(
          s,
          { sourceId: s.cycles[0].id, sourceType: 'ciclo', approve: true },
          ctx,
        ),
    )
    expect(s.sharedGroups[0].standardUsagePerServing).toBeCloseTo(5000 / 80, 10)
    expect(c.groupStandard(s, s.sharedGroups[0])).toBeCloseTo(0.25, 10)
    expect(sh.reviews(s)).toHaveLength(0)
    expect(s.decisions[0].status).toBe('aprobado')
    expect(() => sh.reopenCycle(s, s.cycles[0].id)).toThrow(
      /decisión registrada/,
    )
  })

  it('avisa cuando un ciclo abierto supera las raciones previstas', () => {
    let s = withCycle()
    s = run(s, (s) =>
      c.addEvent(
        s,
        {
          kind: 'venta',
          recipeId: s.recipes[0].id,
          qty: 30,
          date: '2026-12-04',
        },
        ctx,
      ),
    )
    expect(sh.activeAlerts(s, '2026-12-05')).toHaveLength(1)
  })

  it('concilia un mes valorando a media ponderada', () => {
    let s = run(
      base(),
      (s) => c.saveProduct(s, { name: 'Harina', unit: 'g', merma: 0 }, ctx),
      (s) =>
        c.savePurchase(
          s,
          {
            productId: s.products[0].id,
            qty: 10,
            unit: 'kg',
            price: 10,
            tax: 0,
            priceMode: 'excluido',
            date: '2026-11-10',
          },
          ctx,
        ),
      (s) =>
        c.saveGroup(
          s,
          {
            name: 'Harina rebozado',
            productId: s.products[0].id,
            type: 'mensual',
            quantity: 5000,
            servings: 100,
          },
          ctx,
        ),
    )
    // 2 kg iniciales valorados en 4 € + 10 kg a 10 € → 14 €/12 kg; finales 3 kg, ajenos 1 kg → 8 kg consumidos
    const p = sh.previewPeriod(s, {
      groupId: s.sharedGroups[0].id,
      month: '2026-11',
      opening: 2000,
      openingValue: 4,
      ending: 3000,
      other: 1000,
      servings: '160',
    })
    expect(p.consumed).toBe(8000)
    expect(p.totalCost).toBeCloseTo((14 / 12000) * 8000, 10)
    s = run(s, (s) =>
      sh.savePeriod(
        s,
        {
          groupId: s.sharedGroups[0].id,
          month: '2026-11',
          opening: 2000,
          openingValue: 4,
          ending: 3000,
          other: 1000,
          servings: '160',
        },
        ctx,
      ),
    )
    expect(() =>
      sh.savePeriod(
        s,
        {
          groupId: s.sharedGroups[0].id,
          month: '2026-11',
          opening: 0,
          openingValue: 0,
          ending: 0,
          other: 0,
          servings: '1',
        },
        ctx,
      ),
    ).toThrow(/ya existe/)
  })
})
