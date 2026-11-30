import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useCommand, useWorkspace } from '#/client/workspace'
import {
  Check,
  Empty,
  Field,
  Panel,
  SelectField,
  TextArea,
  formData,
} from '#/client/ui'
import { ProductOptions, RecipeOptions } from '#/client/options'
import { ALLERGENS, allergenLabel, menuMargin } from '#/domain/menu'
import {
  purchasedQty,
  stockQuantity,
  theoreticalConsumed,
} from '#/domain/activity'
import {
  byName,
  euro,
  fromBp,
  fromCents,
  money,
  nfmt,
  norm,
} from '#/domain/util'
import type { MenuItem } from '#/domain/types'

export const Route = createFileRoute('/app/carta')({ component: Carta })

function MenuForm({ item, onDone }: { item?: MenuItem; onDone?: () => void }) {
  const { snap } = useWorkspace()
  const run = useCommand()
  return (
    <form
      className={'fields three ' + (item ? 'inline-edit' : '')}
      onSubmit={async (e) => {
        const form = e.currentTarget
        const fd = new FormData(form)
        const d = formData(e)
        const ok = await run('saveMenuItem', {
          id: item?.id,
          name: d.name,
          category: d.category,
          price: d.price,
          tax: d.tax,
          description: d.description,
          tpvCode: d.tpvCode,
          recipeId: d.recipeId,
          active: fd.get('active') === 'on',
          visibleWeb: fd.get('visibleWeb') === 'on',
          allergens: ALLERGENS.filter(
            ([a]) => fd.get('allergen_' + a) === 'on',
          ).map(([a]) => a),
        })
        if (ok) item ? onDone?.() : form.reset()
      }}
    >
      <Field
        label="Nombre del plato"
        name="name"
        defaultValue={item?.name}
        required
      />
      <Field
        label="Categoría (entrantes, carnes...)"
        name="category"
        defaultValue={item?.category ?? 'Entrantes'}
      />
      <Field
        label="Precio de venta con IGIC (€)"
        name="price"
        defaultValue={item ? String(fromCents(item.priceCents)) : '0'}
        required
      />
      <SelectField
        label="Receta del escandallo"
        name="recipeId"
        defaultValue={item?.recipeId}
      >
        <RecipeOptions snap={snap} placeholder="Sin escandallo" />
      </SelectField>
      <Field
        label="Código del TPV (si existe)"
        name="tpvCode"
        defaultValue={item?.tpvCode ?? ''}
      />
      <Field
        label="Tipo IGIC (%)"
        name="tax"
        defaultValue={item ? String(fromBp(item.taxBp)) : '0'}
      />
      <TextArea
        label="Descripción"
        name="description"
        className="span3"
        defaultValue={item?.description ?? ''}
        placeholder="Descripción para carta, búsqueda y web"
      />
      <div className="span3 buttons">
        <Check
          label="Visible en la carta pública"
          name="visibleWeb"
          defaultChecked={item ? item.visibleWeb : true}
        />
        <Check
          label="Plato activo"
          name="active"
          defaultChecked={item ? item.active : true}
        />
      </div>
      <div className="span3">
        <label className="small">
          <b>Alérgenos declarados</b> (comprueba ingredientes y contaminación
          cruzada)
        </label>
        <div className="allergen-grid">
          {ALLERGENS.map(([id, label]) => (
            <Check
              key={id}
              label={label}
              name={'allergen_' + id}
              defaultChecked={item?.allergens.includes(id)}
            />
          ))}
        </div>
      </div>
      <div className="span3 buttons">
        <button className="btn">
          {item ? 'Guardar plato' : '+ Añadir plato a la carta'}
        </button>
        {item && (
          <button type="button" className="btn ghost" onClick={onDone}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  )
}

function Carta() {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [search, setSearch] = useState('')
  const [stockSearch, setStockSearch] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const list = snap.menuItems
    .filter((x) =>
      norm(x.name + ' ' + x.description + ' ' + x.category).includes(
        norm(search),
      ),
    )
    .sort(byName)
  const products = snap.products
    .filter((p) => norm(p.name).includes(norm(stockSearch)))
    .sort(byName)
  return (
    <div className="stack">
      <Panel
        title="Carta del restaurante"
        subtitle="Enlaza cada plato con su escandallo y con el código del TPV. Precios de carta con IGIC incluido."
      >
        <MenuForm />
      </Panel>
      <Panel
        title="Platos de la carta"
        subtitle="Puedes buscar por nombre, categoría o descripción y editar en la misma página."
      >
        <div className="field mb">
          <label htmlFor="menu-search">Buscar platos</label>
          <input
            id="menu-search"
            className="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ej. tortilla, pescado a la plancha..."
          />
        </div>
        {list.length ? (
          list.map((m) => {
            const { cost, margin } = menuMargin(snap, m)
            return (
              <section className="recipe" key={m.id}>
                <button
                  type="button"
                  className="recipe-summary"
                  onClick={() => setOpen(open === m.id ? null : m.id)}
                >
                  <span>
                    <b>{m.name}</b>
                    <br />
                    <span className="small muted">
                      {m.category || 'Sin categoría'} ·{' '}
                      {m.tpvCode || 'Sin código TPV'}{' '}
                      {m.active ? '' : ' · inactivo'}
                    </span>
                  </span>
                  <span className="recipe-right">
                    <b>{money(m.priceCents)}</b>{' '}
                    <span className="muted">{open === m.id ? '▴' : '▾'}</span>
                  </span>
                </button>
                {open === m.id && (
                  <div className="recipe-detail">
                    {edit === m.id ? (
                      <MenuForm item={m} onDone={() => setEdit(null)} />
                    ) : (
                      <>
                        <p className="muted mb">
                          {m.description || 'Sin descripción'}
                        </p>
                        <div className="cols3 mb">
                          <div className="asidebox">
                            <span className="tiny muted">
                              Coste de ingredientes/ración
                            </span>
                            <h3>
                              {cost === null ? 'Sin escandallo' : euro(cost)}
                            </h3>
                          </div>
                          <div className="asidebox">
                            <span className="tiny muted">
                              Margen bruto orientativo
                            </span>
                            <h3>
                              {margin === null ? '—' : nfmt(margin, 1) + ' %'}
                            </h3>
                          </div>
                          <div className="asidebox">
                            <span className="tiny muted">Visibilidad web</span>
                            <h3>{m.visibleWeb ? 'Visible' : 'Oculto'}</h3>
                          </div>
                        </div>
                        <p className="small muted mb">
                          Alérgenos:{' '}
                          {m.allergens.map(allergenLabel).join(', ') ||
                            'No indicados'}
                        </p>
                        <div className="buttons">
                          <button
                            className="btn small"
                            onClick={() => setEdit(m.id)}
                          >
                            Editar plato
                          </button>
                          <Link className="btn small ghost" to="/app/recetas">
                            Ver escandallos
                          </Link>
                          <button
                            className="btn small danger"
                            onClick={() =>
                              run('toggleMenuArchive', { id: m.id })
                            }
                          >
                            {m.active ? 'Archivar' : 'Reactivar'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </section>
            )
          })
        ) : (
          <Empty>
            No hay platos con ese texto. Crea el primer plato o ajusta la
            búsqueda.
          </Empty>
        )}
      </Panel>
      <Panel
        title="Stock teórico por ingrediente"
        subtitle="Estimación basada en compras, recetas, ventas por producto del TPV y recuentos. No reemplaza el inventario físico."
      >
        <input
          className="search mb"
          value={stockSearch}
          onChange={(e) => setStockSearch(e.target.value)}
          placeholder="Buscar ingrediente"
          aria-label="Buscar ingrediente"
        />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ingrediente</th>
                <th className="right">Comprado</th>
                <th className="right">Consumo teórico</th>
                <th className="right">Stock teórico</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const q = stockQuantity(snap, p.id)
                return (
                  <tr key={p.id}>
                    <td>
                      {p.name}{' '}
                      {p.minQty > 0 && q < p.minQty && (
                        <span className="badge orange">Bajo mínimo</span>
                      )}
                    </td>
                    <td className="right">
                      {nfmt(purchasedQty(snap, p.id), 1)} {p.unit}
                    </td>
                    <td className="right">
                      {nfmt(theoreticalConsumed(snap, p.id), 1)} {p.unit}
                    </td>
                    <td className="right">
                      <b>
                        {nfmt(q, 1)} {p.unit}
                      </b>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!products.length && <Empty>No hay productos.</Empty>}
        <CountForm />
      </Panel>
    </div>
  )
}

/** Recuento físico: ajusta el stock teórico por la diferencia (queda en el historial). */
function CountForm() {
  const { snap } = useWorkspace()
  const run = useCommand()
  return (
    <form
      className="inline-edit fields three mt"
      onSubmit={async (e) => {
        const form = e.currentTarget
        const d = formData(e)
        if (
          await run('recordCount', {
            productId: d.productId,
            counted: d.counted,
            reason: d.reason,
          })
        )
          form.reset()
      }}
    >
      <SelectField label="Recuento físico de" name="productId" required>
        <ProductOptions snap={snap} />
      </SelectField>
      <Field label="Cantidad contada (unidad base)" name="counted" required />
      <Field label="Motivo" name="reason" defaultValue="Inventario físico" />
      <div className="span3">
        <button className="btn small secondary">
          Registrar recuento y ajustar
        </button>
      </div>
    </form>
  )
}
