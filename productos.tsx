import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { useCommand, useWorkspace } from '#/client/workspace'
import {
  Badge,
  Empty,
  Field,
  Note,
  Panel,
  SelectField,
  Tabs,
  formData,
} from '#/client/ui'
import { Options, ProductOptions } from '#/client/options'
import {
  find,
  groupStandard,
  hasGroupPrice,
  oneUnit,
  purchaseUnits,
  unitCost,
} from '#/domain/costs'
import { eventsGroup } from '#/domain/activity'
import { previewPeriod } from '#/domain/shared'
import { byName, euro, fromBp, fromCents, money, nfmt } from '#/domain/util'
import type { Product, Snapshot } from '#/domain/types'

type Tab = 'catalogo' | 'compras' | 'grupos'
export const Route = createFileRoute('/app/productos')({
  validateSearch: z.object({
    tab: z.enum(['catalogo', 'compras', 'grupos']).optional(),
  }),
  component: Products,
})

function Products() {
  const { tab = 'catalogo' } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  return (
    <div className="stack">
      <Tabs<Tab>
        value={tab}
        onChange={(t) => navigate({ search: { tab: t } })}
        options={[
          ['catalogo', 'Catálogo de productos'],
          ['compras', 'Compras'],
          ['grupos', 'Gastos compartidos'],
        ]}
      />
      {tab === 'catalogo' && <Catalog />}
      {tab === 'compras' && <Purchases />}
      {tab === 'grupos' && <Groups />}
    </div>
  )
}

const priceLabel = (snap: Snapshot, p: Product) => {
  const c = unitCost(snap, p)
  return c === null
    ? 'Sin precio'
    : `${euro(c * (p.unit === 'ud' ? 1 : 1000))}/${oneUnit(p.unit)}`
}

function Catalog() {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [edit, setEdit] = useState<string | null>(null)
  return (
    <>
      <Panel
        title="Nuevo producto"
        subtitle="Se registra una sola vez. Los precios proceden de las compras posteriores."
      >
        <form
          className="fields three"
          onSubmit={async (e) => {
            const form = e.currentTarget
            const d = formData(e)
            if (
              await run('saveProduct', {
                name: d.name,
                unit: d.unit as 'g',
                merma: d.merma,
                defaultQty: d.defaultQty,
                minQty: d.minQty,
              })
            )
              form.reset()
          }}
        >
          <Field label="Nombre del producto" name="name" required />
          <SelectField label="Unidad de consumo" name="unit">
            <option value="g">Gramos (g)</option>
            <option value="ml">Mililitros (ml)</option>
            <option value="ud">Unidades (latas, huevos, etc.)</option>
          </SelectField>
          <Field
            label="Merma prevista (%)"
            name="merma"
            defaultValue="0"
            required
          />
          <Field
            label="Cantidad estimada por ración (opcional)"
            name="defaultQty"
            defaultValue="0"
          />
          <Field
            label="Stock mínimo para avisar (opcional)"
            name="minQty"
            defaultValue="0"
          />
          <div className="span3">
            <button className="btn">+ Crear producto</button>
          </div>
        </form>
      </Panel>
      <Panel
        title="Catálogo de productos"
        subtitle="Editar nombre, unidad, merma y estimación directamente en la lista."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Producto</th>
                <th>Unidad</th>
                <th className="right">Precio de referencia</th>
                <th className="right">Merma</th>
                <th className="right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {[...snap.products].sort(byName).map((p) =>
                edit === p.id ? (
                  <tr key={p.id}>
                    <td colSpan={5}>
                      <form
                        className="inline-edit fields three"
                        onSubmit={async (e) => {
                          const d = formData(e)
                          if (
                            await run('saveProduct', {
                              id: p.id,
                              name: d.name,
                              unit: d.unit as 'g',
                              merma: d.merma,
                              defaultQty: d.defaultQty,
                              minQty: d.minQty,
                            })
                          )
                            setEdit(null)
                        }}
                      >
                        <Field
                          label="Nombre"
                          name="name"
                          defaultValue={p.name}
                          required
                        />
                        <SelectField
                          label="Unidad base"
                          name="unit"
                          defaultValue={p.unit}
                        >
                          <option value="g">Gramos</option>
                          <option value="ml">Mililitros</option>
                          <option value="ud">Unidades</option>
                        </SelectField>
                        <Field
                          label="Merma (%)"
                          name="merma"
                          defaultValue={String(p.merma)}
                        />
                        <Field
                          label="Estimación por ración"
                          name="defaultQty"
                          defaultValue={String(p.defaultQty)}
                        />
                        <Field
                          label="Stock mínimo"
                          name="minQty"
                          defaultValue={String(p.minQty)}
                        />
                        <div className="span3 buttons">
                          <button className="btn">Guardar</button>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => setEdit(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={p.id}>
                    <td>
                      <b>{p.name}</b>
                      <br />
                      <span className="muted tiny">
                        {p.defaultQty
                          ? `Estimación: ${nfmt(p.defaultQty, 2)} ${p.unit}/ración`
                          : ''}{' '}
                        {p.minQty
                          ? `· Mínimo ${nfmt(p.minQty, 0)} ${p.unit}`
                          : ''}
                      </span>
                    </td>
                    <td>{p.unit}</td>
                    <td className="right cost">{priceLabel(snap, p)}</td>
                    <td className="right">{nfmt(p.merma, 1)} %</td>
                    <td className="right">
                      <button
                        className="btn xsmall ghost"
                        onClick={() => setEdit(p.id)}
                      >
                        Editar
                      </button>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        {!snap.products.length && (
          <Empty>
            Introduce tu primer producto: papas, fumet, huevos, aceite, harina,
            panko...
          </Empty>
        )}
        <p className="muted tiny mt">
          El cambio de unidad de un producto con compras o recetas queda
          bloqueado para evitar conversiones incorrectas.
        </p>
      </Panel>
    </>
  )
}

function PurchaseForm({
  initial,
  onDone,
  submitLabel,
}: {
  initial?: Snapshot['purchases'][number]
  onDone?: () => void
  submitLabel: string
}) {
  const { snap, today } = useWorkspace()
  const run = useCommand()
  const [productId, setProductId] = useState(initial?.productId ?? '')
  const product = find(snap.products, productId)
  const units = product
    ? purchaseUnits(product.unit)
    : (['kg', 'g', 'L', 'ml', 'ud'] as const)
  return (
    <form
      className={'fields three ' + (initial ? 'inline-edit' : '')}
      onSubmit={async (e) => {
        const form = e.currentTarget
        const d = formData(e)
        const ok = await run('savePurchase', {
          id: initial?.id,
          productId: d.productId,
          qty: d.qty,
          unit: d.unit as 'kg',
          price: d.price,
          tax: d.tax,
          priceMode: d.priceMode as 'incluido',
          supplier: d.supplier,
          date: d.date,
        })
        if (ok) {
          if (!initial) {
            form.reset()
            setProductId('')
          }
          onDone?.()
        }
      }}
    >
      <SelectField
        label="Producto"
        name="productId"
        required
        value={productId}
        onChange={(e) => setProductId(e.target.value)}
      >
        <ProductOptions snap={snap} />
      </SelectField>
      <Field
        label="Cantidad comprada (p. ej., 10,25)"
        name="qty"
        defaultValue={initial ? String(initial.qty) : ''}
        required
      />
      <SelectField
        label="Unidad de compra"
        name="unit"
        defaultValue={initial?.unit}
        key={product?.unit ?? 'none'}
      >
        {units.map((u) => (
          <option key={u}>{u}</option>
        ))}
      </SelectField>
      <Field
        label="Precio total (€)"
        name="price"
        defaultValue={initial ? String(fromCents(initial.priceCents)) : ''}
        required
      />
      <Field
        label="Tipo IGIC (%)"
        name="tax"
        defaultValue={initial ? String(fromBp(initial.taxBp)) : '0'}
      />
      <SelectField
        label="Precio registrado"
        name="priceMode"
        defaultValue={initial?.priceMode ?? 'incluido'}
      >
        <option value="incluido">IGIC incluido</option>
        <option value="excluido">Sin IGIC</option>
      </SelectField>
      <Field
        label="Proveedor (opcional)"
        name="supplier"
        defaultValue={initial?.supplier ?? ''}
      />
      <Field
        label="Fecha"
        name="date"
        type="date"
        defaultValue={initial?.date ?? today}
      />
      <div className="span3 buttons">
        <button className="btn">{submitLabel}</button>
        {onDone && initial && (
          <button type="button" className="btn ghost" onClick={onDone}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  )
}

function Purchases() {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [edit, setEdit] = useState<string | null>(null)
  return (
    <>
      <Panel
        title="Registrar compra"
        subtitle="La cantidad se convierte a la unidad del catálogo; el coste de referencia utiliza la compra más reciente."
      >
        <PurchaseForm submitLabel="+ Registrar compra" />
        <p className="muted tiny mt">
          Si el IGIC soportado no es recuperable, deberá incorporarse al coste.
          En esta versión se usa la base imponible como coste de referencia y
          debes comprobar el tratamiento fiscal aplicable.
        </p>
      </Panel>
      <Panel
        title="Historial de compras"
        subtitle="Puedes corregir un importe o una cantidad sin crear una compra adicional."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Producto</th>
                <th>Proveedor</th>
                <th className="right">Cantidad</th>
                <th className="right">Precio</th>
                <th className="right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {[...snap.purchases]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((p) =>
                  edit === p.id ? (
                    <tr key={p.id}>
                      <td colSpan={6}>
                        <PurchaseForm
                          initial={p}
                          submitLabel="Guardar"
                          onDone={() => setEdit(null)}
                        />
                      </td>
                    </tr>
                  ) : (
                    <tr key={p.id}>
                      <td>{p.date}</td>
                      <td>
                        {find(snap.products, p.productId)?.name ??
                          'Producto eliminado'}
                      </td>
                      <td>{p.supplier || '—'}</td>
                      <td className="right">
                        {nfmt(p.qty, 2)} {p.unit}
                      </td>
                      <td className="right">{money(p.priceCents)}</td>
                      <td className="right">
                        <button
                          className="btn xsmall ghost"
                          onClick={() => setEdit(p.id)}
                        >
                          Editar
                        </button>{' '}
                        <button
                          className="btn xsmall danger"
                          onClick={() =>
                            run(
                              'removePurchase',
                              { id: p.id },
                              { confirm: '¿Eliminar esta compra?' },
                            )
                          }
                        >
                          Quitar
                        </button>
                      </td>
                    </tr>
                  ),
                )}
            </tbody>
          </table>
        </div>
        {!snap.purchases.length && (
          <Empty>Todavía no has registrado compras.</Empty>
        )}
      </Panel>
    </>
  )
}

function GroupFields({
  snap,
  g,
}: {
  snap: Snapshot
  g?: Snapshot['sharedGroups'][number]
}) {
  return (
    <>
      <Field
        label="Nombre (ej. Aceite de freidora)"
        name="name"
        defaultValue={g?.name}
        required
      />
      <SelectField
        label="Producto del catálogo (precio automático)"
        name="productId"
        defaultValue={g?.productId}
        required
      >
        <ProductOptions snap={snap} />
      </SelectField>
      <SelectField label="Tipo de control" name="type" defaultValue={g?.type}>
        <option value="ciclo">Por ciclo o carga (aceite)</option>
        <option value="mensual">
          Por conciliación mensual (harina / panko)
        </option>
      </SelectField>
      <Field
        label="Cantidad estimada de una carga o periodo (en unidad base)"
        name="quantity"
        defaultValue={g ? String(g.quantity) : ''}
        required
      />
      <Field
        label="Raciones estimadas que cubre"
        name="servings"
        defaultValue={g ? String(g.servings) : ''}
        required
      />
      <Field
        label="Observaciones (opcional)"
        name="description"
        defaultValue={g?.description ?? ''}
      />
    </>
  )
}

function Groups() {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [edit, setEdit] = useState<string | null>(null)
  const save = (id?: string) => async (e: React.FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget
    const d = formData(e)
    if (
      await run('saveGroup', {
        id,
        name: d.name,
        productId: d.productId,
        type: d.type as 'ciclo',
        quantity: d.quantity,
        servings: d.servings,
        description: d.description,
      })
    ) {
      if (id) setEdit(null)
      else form.reset()
    }
  }
  return (
    <>
      <Panel
        title="Gastos compartidos de cocina"
        subtitle="Estimación inicial de coste por ración, sin reposiciones ni cambios automáticos."
      >
        <Note className="mb">
          <b>¿Qué producto elegir?</b> Selecciona el propio aceite, harina o
          panko: se usará solamente su precio del catálogo. No se añadirá a
          ninguna receta hasta que lo actives expresamente en la ficha del
          plato.
        </Note>
        <form className="fields three" onSubmit={save()}>
          <GroupFields snap={snap} />
          <div className="span3">
            <button className="btn">+ Crear gasto compartido</button>
          </div>
        </form>
        <p className="muted small mt">
          Una carga no es una pauta de reutilización. Debe sustituirse según los
          controles y procedimientos de seguridad alimentaria. Un rendimiento ya
          aprobado solo se modifica al aprobar otra revisión, no por cambiar una
          previsión.
        </p>
      </Panel>
      <Panel
        title="Gastos registrados"
        subtitle="El coste estándar es una previsión hasta que apruebes un ajuste sustentado en datos reales."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Gasto y tipo</th>
                <th>Producto base</th>
                <th className="right">Cantidad / raciones</th>
                <th className="right">Coste / ración</th>
                <th className="right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {snap.sharedGroups.map((g) => {
                const p = find(snap.products, g.productId)
                return edit === g.id ? (
                  <tr key={g.id}>
                    <td colSpan={5}>
                      <form
                        className="inline-edit fields three"
                        onSubmit={save(g.id)}
                      >
                        <GroupFields snap={snap} g={g} />
                        <div className="span3 buttons">
                          <button className="btn">Guardar</button>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => setEdit(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={g.id}>
                    <td>
                      <b>{g.name}</b>
                      <br />
                      <span className="muted tiny">
                        {g.type === 'ciclo' ? 'Por ciclo' : 'Mensual'} ·{' '}
                        {g.standardUsagePerServing != null ||
                        g.standardOverride != null
                          ? 'Rendimiento aprobado'
                          : 'Previsión'}
                      </span>
                    </td>
                    <td>{p?.name ?? 'Producto eliminado'}</td>
                    <td className="right">
                      {nfmt(g.quantity, 2)} {p?.unit} / {nfmt(g.servings, 0)}{' '}
                      raciones
                    </td>
                    <td className="right cost">
                      {hasGroupPrice(snap, g)
                        ? euro(groupStandard(snap, g))
                        : 'Sin precio'}
                    </td>
                    <td className="right">
                      <button
                        className="btn xsmall ghost"
                        onClick={() => setEdit(g.id)}
                      >
                        Editar
                      </button>{' '}
                      <button
                        className="btn xsmall danger"
                        onClick={() =>
                          run(
                            'removeGroup',
                            { id: g.id },
                            {
                              confirm: `¿Eliminar el gasto ${g.name} y su vínculo con las recetas?`,
                            },
                          )
                        }
                      >
                        Quitar
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!snap.sharedGroups.length && (
          <Empty>
            Crea un gasto compartido cuando registres su producto y precio.
          </Empty>
        )}
      </Panel>
      <div className="cols">
        <Panel
          title="Registrar ciclos de aceite y otras cargas"
          subtitle="Abre un ciclo al colocar el producto; ciérralo cuando realmente se haya sustituido."
        >
          <Cycles />
        </Panel>
        <Panel
          title="Conciliar un gasto mensual"
          subtitle="Existencias iniciales + compras − finales − uso ajeno = consumo imputado."
        >
          <PeriodForm />
        </Panel>
      </div>
    </>
  )
}

function Cycles() {
  const { snap, today } = useWorkspace()
  const run = useCommand()
  const [closing, setClosing] = useState<string | null>(null)
  const cycleGroups = snap.sharedGroups.filter((g) => g.type === 'ciclo')
  const open = snap.cycles.filter((c) => c.status === 'abierto')
  const closed = snap.cycles
    .filter((c) => c.status === 'cerrado')
    .sort((a, b) => (b.endDate ?? '').localeCompare(a.endDate ?? ''))
  return (
    <>
      <form
        className="fields"
        onSubmit={async (e) => {
          const d = formData(e)
          await run('openCycle', { groupId: d.groupId, date: d.date })
        }}
      >
        <SelectField label="Gasto compartido" name="groupId" required>
          <Options
            list={cycleGroups}
            placeholder="Selecciona gasto por ciclo"
          />
        </SelectField>
        <Field
          label="Fecha de carga"
          name="date"
          type="date"
          defaultValue={today}
        />
        <div className="span2">
          <button className="btn secondary" disabled={!cycleGroups.length}>
            + Iniciar nuevo ciclo
          </button>
        </div>
      </form>
      {open.length > 0 && (
        <>
          <div className="hr" />
          <h3 className="mb">Ciclos abiertos</h3>
        </>
      )}
      {open.map((c) => {
        const g = find(snap.sharedGroups, c.groupId)
        if (!g) return null
        const observed = eventsGroup(snap, g, c.startDate, today)
        return (
          <div className="asidebox mb" key={c.id}>
            <div className="row">
              <b>{g.name}</b>
              <Badge tone="orange">Abierto</Badge>
            </div>
            <p className="muted small">
              Inicio {c.startDate} · {nfmt(c.quantity, 2)}{' '}
              {find(snap.products, g.productId)?.unit} · {nfmt(observed, 0)}{' '}
              raciones registradas desde el inicio.
            </p>
            {closing === c.id ? (
              <form
                className="fields mt"
                onSubmit={async (e) => {
                  const d = formData(e)
                  const msg = `¿Confirmas que se sustituyó realmente ${g.name} el ${d.endDate}${d.servings ? `, tras ${d.servings} raciones` : ''}? El coste estándar NO cambiará hasta que apruebes una propuesta.`
                  if (
                    await run(
                      'closeCycle',
                      { id: c.id, endDate: d.endDate, servings: d.servings },
                      { confirm: msg },
                    )
                  )
                    setClosing(null)
                }}
              >
                <Field
                  label="Fecha de sustitución real"
                  name="endDate"
                  type="date"
                  defaultValue={today}
                />
                <Field
                  label="Raciones reales (vacío = movimientos registrados)"
                  name="servings"
                />
                <div className="span2 buttons">
                  <button className="btn">
                    Cerrar ciclo y proponer revisión
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setClosing(null)}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <button
                className="btn small ghost mt"
                onClick={() => setClosing(c.id)}
              >
                Registrar sustitución y cerrar
              </button>
            )}
          </div>
        )
      })}
      {closed.length > 0 && (
        <>
          <div className="hr" />
          <h3 className="mb">Últimos ciclos cerrados</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Gasto</th>
                  <th>Fin</th>
                  <th className="right">Raciones</th>
                  <th className="right">Coste/ración</th>
                  <th className="right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {closed.slice(0, 8).map((c) => (
                  <tr key={c.id}>
                    <td>{find(snap.sharedGroups, c.groupId)?.name}</td>
                    <td>{c.endDate}</td>
                    <td className="right">{nfmt(c.servings ?? 0, 0)}</td>
                    <td className="right">
                      {euro(c.totalCost / (c.servings || 1))}
                    </td>
                    <td className="right">
                      {snap.decisions.some(
                        (d) => d.sourceId === c.id && d.sourceType === 'ciclo',
                      ) ? (
                        'Revisado'
                      ) : (
                        <button
                          className="btn xsmall danger"
                          onClick={() =>
                            run(
                              'reopenCycle',
                              { id: c.id },
                              {
                                confirm:
                                  '¿Anular el cierre? El ciclo volverá a estar abierto; podrás cerrarlo de nuevo con datos correctos.',
                              },
                            )
                          }
                        >
                          Anular cierre
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}

function PeriodForm() {
  const { snap, today } = useWorkspace()
  const run = useCommand()
  const groups = snap.sharedGroups.filter((g) => g.type === 'mensual')
  return (
    <>
      <form
        className="fields"
        onSubmit={async (e) => {
          const d = formData(e)
          const input = {
            groupId: d.groupId,
            month: d.month,
            opening: d.opening,
            openingValue: d.openingValue,
            ending: d.ending,
            other: d.other,
            servings: d.servings,
          }
          let msg: string
          try {
            const p = previewPeriod(snap, input)
            const g = find(snap.sharedGroups, d.groupId)!
            msg = `Conciliación de ${g.name} (${d.month}): ${nfmt(p.consumed, 2)} ${find(snap.products, g.productId)?.unit} consumidos en ${p.servings} raciones, coste ${euro(p.totalCost)}. Se generará una propuesta pendiente de aprobación.`
          } catch (err) {
            window.alert(err instanceof Error ? err.message : String(err))
            return
          }
          await run('savePeriod', input, { confirm: msg })
        }}
      >
        <SelectField
          label="Gasto compartido"
          name="groupId"
          className="span2"
          required
        >
          <Options list={groups} placeholder="Selecciona gasto mensual" />
        </SelectField>
        <Field
          label="Mes a conciliar"
          name="month"
          type="month"
          defaultValue={today.slice(0, 7)}
        />
        <Field
          label="Existencias iniciales (unidad base)"
          name="opening"
          defaultValue="0"
        />
        <Field
          label="Valor de existencias iniciales (€)"
          name="openingValue"
          defaultValue="0"
        />
        <Field
          label="Existencias finales (unidad base)"
          name="ending"
          defaultValue="0"
        />
        <Field
          label="Usos ajenos a estos platos (unidad base)"
          name="other"
          defaultValue="0"
        />
        <Field
          label="Raciones elaboradas (vacío = movimientos)"
          name="servings"
        />
        <div className="span2">
          <button className="btn secondary" disabled={!groups.length}>
            Conciliar mes y proponer revisión
          </button>
        </div>
      </form>
      <p className="muted small mt">
        TASCA suma automáticamente las compras del producto en ese mes. No
        supone que todo lo comprado se haya gastado; debes introducir las
        existencias finales y los usos ajenos. El coste de salida se valora
        mediante media ponderada de existencias iniciales y compras.
      </p>
      {snap.periods.length > 0 && (
        <>
          <div className="hr" />
          <h3 className="mb">Conciliaciones guardadas</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Periodo</th>
                  <th>Grupo</th>
                  <th className="right">Coste/ración</th>
                  <th className="right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {[...snap.periods]
                  .sort((a, b) => b.month.localeCompare(a.month))
                  .slice(0, 8)
                  .map((p) => (
                    <tr key={p.id}>
                      <td>{p.month}</td>
                      <td>{find(snap.sharedGroups, p.groupId)?.name}</td>
                      <td className="right">
                        {euro(p.totalCost / p.servings)}
                      </td>
                      <td className="right">
                        {snap.decisions.some(
                          (d) =>
                            d.sourceId === p.id && d.sourceType === 'periodo',
                        ) ? (
                          'Revisado'
                        ) : (
                          <button
                            className="btn xsmall danger"
                            onClick={() =>
                              run(
                                'removePeriod',
                                { id: p.id },
                                {
                                  confirm:
                                    '¿Anular esta conciliación pendiente y volver a introducirla correctamente?',
                                },
                              )
                            }
                          >
                            Anular
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}
