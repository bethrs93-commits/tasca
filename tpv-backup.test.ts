import { describe, expect, it } from 'vitest'
import { base, run, testCtx } from './helpers'
import * as tpv from '#/domain/tpv'
import * as m from '#/domain/menu'
import * as c from '#/domain/costs'
import { stockQuantity } from '#/domain/activity'
import { importBackup, exportBackup } from '#/domain/backup'
import { gestoriaCsv, todayNotifications } from '#/domain/insights'
import { numFromCSV } from '#/domain/util'

const ctx = testCtx('2026-12-06T10:00:00Z')

describe('lectura de archivos del TPV (R22)', () => {
  it('lee importes en formato español y fechas dd/mm/aaaa', () => {
    expect(numFromCSV('1.234,56 €')).toBe(1234.56)
    expect(numFromCSV('2345,6')).toBe(2345.6)
    expect(tpv.dateFromCSV('05/12/2026')).toBe('2026-12-05')
    expect(tpv.dateFromCSV('46361')).toBe('2026-12-05')
  })

  it('detecta separador y respeta comillas', () => {
    const text = 'Fecha;Total;Notas\n05/12/2026;"1.000,50";"a;b"\n'
    expect(tpv.detectSep(text)).toBe(';')
    expect(tpv.parseDelimited(text, ';')[1]).toEqual([
      '05/12/2026',
      '1.000,50',
      'a;b',
    ])
  })

  it('interpreta un cierre y calcula la diferencia con la foto', () => {
    const headers = [
      'Fecha',
      'Total',
      'Base',
      'IGIC',
      'Efectivo',
      'Tarjeta',
      'Tickets',
      'Comensales',
    ]
    const rows = [
      [
        '05/12/2026',
        '2345,60',
        '2192,15',
        '153,45',
        '865,50',
        '1480,10',
        '62',
        '118',
      ],
    ]
    const p = tpv.rowsToData(headers, rows, 'cierre', '2026-12-05', 234560)
    expect(p.errors).toEqual([])
    expect(p.totals).toMatchObject({
      grossCents: 234560,
      netCents: 219215,
      taxCents: 15345,
      cashCents: 86550,
      cardCents: 148010,
      tickets: 62,
      covers: 118,
      differenceCents: 0,
    })
    expect(
      tpv.rowsToData(headers, rows, 'cierre', '2026-12-05', 235560).totals
        .differenceCents,
    ).toBe(-1000)
    expect(
      tpv.rowsToData(headers, rows, 'cierre', '2026-12-04', 0).errors[0],
    ).toMatch(/no coincide/)
  })
})

describe('importación TPV (R21–R26)', () => {
  const headers = ['Fecha', 'Total']
  const input = (
    s: ReturnType<typeof base>,
    extra: Partial<tpv.TpvConfirmInput> = {},
  ): tpv.TpvConfirmInput => ({
    kind: 'cierre',
    date: '2026-12-05',
    hash: 'a'.repeat(64),
    fileName: 'cierre.csv',
    photoHash: 'b'.repeat(64),
    declaredCents: 100000,
    headers,
    rawRows: [['05/12/2026', '1000']],
    mapping: s.tpvProfiles.cierre,
    ...extra,
  })

  it('exige foto en cierres, evita duplicados y sustituye sin borrar', () => {
    let s = base()
    expect(() =>
      tpv.confirmTpvImport(s, input(s, { photoHash: '' }), ctx),
    ).toThrow(/foto/)
    s = run(s, (s) => tpv.confirmTpvImport(s, input(s), ctx))
    expect(s.tpvImports[0].status).toBe('ok')
    expect(() => tpv.confirmTpvImport(s, input(s), ctx)).toThrow(
      /ya se importó/,
    )
    s = run(s, (s) =>
      tpv.confirmTpvImport(
        s,
        input(s, {
          hash: 'c'.repeat(64),
          rawRows: [['05/12/2026', '1050']],
          declaredCents: 105000,
        }),
        ctx,
      ),
    )
    expect(s.tpvImports.map((x) => x.status)).toEqual(['superseded', 'ok'])
  })

  it('un descuadre queda pendiente hasta revisarlo con una nota', () => {
    let s = run(base(), (s) =>
      tpv.confirmTpvImport(s, input(s, { declaredCents: 101000 }), ctx),
    )
    expect(s.tpvImports[0].status).toBe('mismatch')
    expect(
      todayNotifications(s, '2026-12-06', ctx.now).some((n) =>
        n.text.includes('Descuadre'),
      ),
    ).toBe(true)
    expect(() =>
      tpv.reviewMismatch(s, { id: s.tpvImports[0].id, note: ' ' }, ctx),
    ).toThrow(/explicar/)
    s = run(s, (s) =>
      tpv.reviewMismatch(
        s,
        { id: s.tpvImports[0].id, note: 'Propina metida a mano' },
        ctx,
      ),
    )
    expect(
      todayNotifications(s, '2026-12-06', ctx.now).some((n) =>
        n.text.includes('Descuadre'),
      ),
    ).toBe(false)
  })

  it('las ventas por producto descuentan stock teórico al enlazar el código', () => {
    let s = run(
      base(),
      (s) => c.saveProduct(s, { name: 'Jamón', unit: 'g', merma: 0 }, ctx),
      (s) =>
        c.savePurchase(
          s,
          {
            productId: s.products[0].id,
            qty: 6,
            unit: 'kg',
            price: 270,
            tax: 0,
            priceMode: 'excluido',
            date: '2026-12-01',
          },
          ctx,
        ),
      (s) => c.saveRecipe(s, { name: 'Croquetas', servings: 1 }, ctx),
      (s) =>
        c.saveIngredient(
          s,
          {
            recipeId: s.recipes[0].id,
            productId: s.products[0].id,
            qty: 60,
            mode: 'bruto',
          },
          ctx,
        ),
      (s) =>
        m.saveMenuItem(
          s,
          {
            name: 'Croquetas',
            price: 9.5,
            tax: 7,
            active: true,
            visibleWeb: true,
            allergens: [],
            recipeId: s.recipes[0].id,
          },
          ctx,
        ),
      (s) =>
        tpv.confirmTpvImport(
          s,
          {
            kind: 'producto',
            date: '2026-12-05',
            hash: 'd'.repeat(64),
            fileName: 'p.csv',
            photoHash: '',
            declaredCents: 0,
            headers: ['Código', 'Producto', 'Cantidad'],
            rawRows: [['CRQ01', 'Croquetas', '40']],
            mapping: {},
          },
          ctx,
        ),
    )
    expect(tpv.unmappedCodes(s)).toEqual(['CRQ01'])
    expect(stockQuantity(s, s.products[0].id)).toBe(6000)
    s = run(s, (s) =>
      tpv.linkTpvCode(s, { code: 'CRQ01', menuId: s.menuItems[0].id }),
    )
    expect(tpv.unmappedCodes(s)).toEqual([])
    expect(stockQuantity(s, s.products[0].id)).toBe(6000 - 40 * 60)
  })
})

describe('copias JSON del prototipo (R61–R63)', () => {
  const v094 = {
    schema: 8,
    products: [
      { id: 'p1', name: 'Papas', unit: 'g', merma: 10, defaultQty: 0 },
    ],
    purchases: [
      {
        id: 'b1',
        productId: 'p1',
        qty: 10,
        unit: 'kg',
        price: 12.84,
        tax: 7,
        priceMode: 'incluido',
        qtyBase: 10000,
        baseCost: 12,
        date: '2026-11-01',
        savedAt: '2026-11-01T10:00:00Z',
      },
    ],
    recipes: [
      {
        id: 'r1',
        name: 'Tortilla',
        servings: 4,
        description: '',
        ingredients: [{ id: 'i1', productId: 'p1', qty: 500, mode: 'bruto' }],
        groupIds: [],
      },
    ],
    groups: [],
    events: [],
    cycles: [],
    periods: [],
    decisions: [],
    audit: [
      {
        id: 'a1',
        date: '2026-11-01T10:00:00Z',
        detail: 'Producto añadido: Papas',
      },
    ],
    menu: [
      {
        id: 'm1',
        name: 'Tortilla',
        category: 'Entrantes',
        price: 8.5,
        tax: 7,
        description: '',
        tpvCode: 'TOR',
        recipeId: 'r1',
        active: true,
        visibleWeb: true,
        allergens: ['huevos'],
      },
    ],
    tables: [
      {
        id: 't1',
        name: 'S1',
        zone: 'Sala',
        shape: 'rect',
        combinable: true,
        x: 10,
        y: 10,
        w: 108,
        h: 79,
      },
    ],
    tableSessions: [
      {
        id: 's1',
        tableId: 't1',
        tableName: 'S1',
        status: 'abierta',
        date: '2026-11-30',
        covers: 2,
        openedAt: '2026-11-30T20:00:00Z',
        lines: [
          {
            id: 'l1',
            menuId: 'm1',
            name: 'Tortilla',
            qty: 2,
            price: 8,
            recordedAt: '2026-11-30T20:01:00Z',
          },
        ],
      },
    ],
    reservations: [],
    tpvImports: [],
    expenseRecords: [
      {
        id: 'e1',
        supplier: 'Luz',
        date: '2026-11-03',
        category: 'suministros',
        base: 100.1,
        tax: 7.01,
        dueDate: '',
        paid: false,
      },
    ],
    settings: { closedDays: [1, 2] },
  }

  it('convierte euros a céntimos sin perder registros', () => {
    const p = importBackup(v094, '2026-12-01', () => 'x')
    expect(p.safe).toBe(true)
    const s = p.snapshot!
    expect(s.purchases[0]).toMatchObject({ priceCents: 1284, taxBp: 700 })
    expect(s.menuItems[0]).toMatchObject({
      priceCents: 850,
      taxBp: 700,
      allergens: ['huevos'],
    })
    expect(s.expenses[0]).toMatchObject({ baseCents: 10010, taxCents: 701 })
    expect(s.settings.closedDays).toEqual([1, 2])
    expect(c.unitCost(s, s.products[0])).toBeCloseTo(0.0012, 10)
  })

  it('marca las cuentas anteriores a v0.9.4 sin copia de carta y conserva sus precios', () => {
    const s = importBackup(v094, '2026-12-01', () => 'x').snapshot!
    expect(s.tableSessions[0].catalogLegacy).toBe(true)
    expect(s.tableSessions[0].lines[0].priceCents).toBe(800)
  })

  it('exporta con la forma del prototipo y vuelve a importarse igual', () => {
    const s = importBackup(v094, '2026-12-01', () => 'x').snapshot!
    const again = importBackup(
      JSON.parse(JSON.stringify(exportBackup(s, []))),
      '2026-12-01',
      () => 'x',
    ).snapshot!
    expect(again.purchases).toEqual(s.purchases)
    expect(again.menuItems).toEqual(s.menuItems)
    expect(again.tableSessions).toEqual(s.tableSessions)
    expect(again.expenses).toEqual(s.expenses)
  })

  it('bloquea copias antiguas que no se pueden convertir con seguridad', () => {
    const p = importBackup(
      { productos: [{ nombre: 'Papas', unidad: 'cajas' }] },
      '2026-12-01',
      () => 'x',
    )
    expect(p.safe).toBe(false)
    expect(p.snapshot).toBeNull()
  })
})

describe('exportación para gestoría (R59)', () => {
  it('genera CSV con BOM, punto y coma y coma decimal', () => {
    const s = importBackup(
      {
        schema: 8,
        products: [],
        purchases: [],
        recipes: [],
        expenseRecords: [
          {
            id: 'e',
            supplier: '=HYPERLINK()',
            date: '2026-11-03',
            category: 'otros',
            base: 1234.5,
            tax: 86.42,
          },
        ],
      },
      '2026-12-01',
      () => 'x',
    ).snapshot!
    const csv = gestoriaCsv(s, '2026-11')
    expect(csv.startsWith('\ufeffTipo;Fecha')).toBe(true)
    expect(csv).toContain("'=HYPERLINK()")
    expect(csv).toContain('1234,50;86,42;1320,92')
  })
})
