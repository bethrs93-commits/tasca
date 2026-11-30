import { createFileRoute } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { useCommand, useWorkspace } from '#/client/workspace'
import {
  Badge,
  Empty,
  Field,
  Note,
  Panel,
  SelectField,
  StatLine,
  TextArea,
  formData,
} from '#/client/ui'
import { Options, ProductOptions } from '#/client/options'
import {
  find,
  groupStandard,
  ingredientCost,
  recipeCost,
  recipeIncomplete,
} from '#/domain/costs'
import { byName, euro, nfmt, norm, smallMoney } from '#/domain/util'
import type { Recipe } from '#/domain/types'

export const Route = createFileRoute('/app/recetas')({ component: Recipes })

function Recipes() {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const list = [...snap.recipes]
    .filter((r) => norm(r.name + ' ' + r.description).includes(norm(search)))
    .sort(byName)
  return (
    <div className="stack">
      <Panel
        title="Nueva receta"
        subtitle="Puedes escribir una descripción para encontrar la receta por palabras o frases completas."
      >
        <form
          className="fields"
          onSubmit={async (e) => {
            const form = e.currentTarget
            const d = formData(e)
            if (
              await run('saveRecipe', {
                name: d.name,
                servings: d.servings,
                description: d.description,
              })
            ) {
              form.reset()
              setSearch('')
            }
          }}
        >
          <Field
            label="Nombre"
            name="name"
            placeholder="Ej. Tortilla de papas"
            required
          />
          <Field
            label="Raciones de la elaboración"
            name="servings"
            defaultValue="1"
          />
          <TextArea
            label="Descripción (ingredientes, técnica, presentación, palabras clave...)"
            name="description"
            className="span2"
            placeholder="Ej. Tortilla jugosa con papas pochadas y cebolla..."
          />
          <div className="span2">
            <button className="btn">+ Crear receta</button>
          </div>
        </form>
      </Panel>
      <Panel
        title="Recetas guardadas"
        subtitle="Orden alfabético, plegadas por defecto. Busca por nombre o cualquier frase de la descripción."
        actions={<Badge tone="gray">{snap.recipes.length} recetas</Badge>}
      >
        <input
          className="search mb"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nombre o frase de la descripción..."
          aria-label="Buscar recetas"
        />
        {list.length ? (
          list.map((r) => (
            <RecipeCard
              key={r.id}
              r={r}
              open={open === r.id}
              toggle={() => setOpen(open === r.id ? null : r.id)}
            />
          ))
        ) : (
          <Empty>No se encontraron recetas con esa búsqueda.</Empty>
        )}
      </Panel>
    </div>
  )
}

function RecipeCard({
  r,
  open,
  toggle,
}: {
  r: Recipe
  open: boolean
  toggle: () => void
}) {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [editing, setEditing] = useState(false)
  const [editIng, setEditIng] = useState<string | null>(null)
  const newIngForm = useRef<HTMLFormElement>(null)
  const cost = recipeCost(snap, r)
  return (
    <section className="recipe">
      <button
        type="button"
        className="recipe-summary"
        onClick={toggle}
        aria-expanded={open}
      >
        <span>
          <b>{r.name}</b>
          <br />
          <span className="muted small">
            {nfmt(r.servings, 0)} raciones · {r.description.slice(0, 90)}
            {r.description.length > 90 ? '…' : ''}
          </span>
        </span>
        <span className="recipe-right">
          <span className="cost">{euro(cost.per)}/ración</span>
          <span aria-hidden="true">{open ? '▴' : '▾'}</span>
        </span>
      </button>
      {open && (
        <div className="recipe-detail">
          {editing ? (
            <form
              className="inline-edit fields"
              onSubmit={async (e) => {
                const d = formData(e)
                if (
                  await run('saveRecipe', {
                    id: r.id,
                    name: d.name,
                    servings: d.servings,
                    description: d.description,
                  })
                )
                  setEditing(false)
              }}
            >
              <Field label="Nombre" name="name" defaultValue={r.name} />
              <Field
                label="Raciones"
                name="servings"
                defaultValue={String(r.servings)}
              />
              <TextArea
                label="Descripción"
                name="description"
                className="span2"
                defaultValue={r.description}
              />
              <div className="span2 buttons">
                <button className="btn">Guardar</button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setEditing(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : (
            <div className="row mb">
              <div>
                <h3>Descripción</h3>
                <p className="muted">{r.description || 'Sin descripción'}</p>
              </div>
              <button
                className="btn small ghost"
                onClick={() => setEditing(true)}
              >
                Editar receta
              </button>
            </div>
          )}
          <div className="detail-grid">
            <div>
              <h3 className="mb">Ingredientes de la receta</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Producto</th>
                      <th>Cantidad</th>
                      <th className="right">Coste</th>
                      <th className="right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.ingredients.map((it) => {
                      const p = find(snap.products, it.productId)
                      return editIng === it.id ? (
                        <tr key={it.id}>
                          <td colSpan={4}>
                            <form
                              className="inline-edit fields three"
                              onSubmit={async (e) => {
                                const d = formData(e)
                                if (
                                  await run('saveIngredient', {
                                    recipeId: r.id,
                                    id: it.id,
                                    productId: d.productId,
                                    qty: d.qty,
                                    mode: d.mode as 'bruto',
                                  })
                                )
                                  setEditIng(null)
                              }}
                            >
                              <SelectField
                                label="Ingrediente"
                                name="productId"
                                defaultValue={it.productId}
                                required
                              >
                                <ProductOptions snap={snap} />
                              </SelectField>
                              <Field
                                label="Cantidad"
                                name="qty"
                                defaultValue={String(it.qty)}
                              />
                              <SelectField
                                label="Peso"
                                name="mode"
                                defaultValue={it.mode}
                              >
                                <option value="bruto">Bruto</option>
                                <option value="neto">Neto</option>
                              </SelectField>
                              <div className="span3 buttons">
                                <button className="btn">Guardar</button>
                                <button
                                  type="button"
                                  className="btn ghost"
                                  onClick={() => setEditIng(null)}
                                >
                                  Cancelar
                                </button>
                              </div>
                            </form>
                          </td>
                        </tr>
                      ) : (
                        <tr key={it.id}>
                          <td>{p?.name ?? 'Producto eliminado'}</td>
                          <td>
                            {nfmt(it.qty, it.qty % 1 ? 2 : 0)} {p?.unit ?? '?'}{' '}
                            {it.mode === 'neto' ? '(neto)' : ''}
                          </td>
                          <td className="right">
                            {smallMoney(ingredientCost(snap, it))}
                          </td>
                          <td className="right">
                            <button
                              className="btn xsmall ghost"
                              onClick={() => setEditIng(it.id)}
                            >
                              Editar
                            </button>{' '}
                            <button
                              className="btn xsmall danger"
                              onClick={() =>
                                run(
                                  'removeIngredient',
                                  { recipeId: r.id, id: it.id },
                                  {
                                    confirm:
                                      '¿Quitar este ingrediente de la receta?',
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
              <form
                ref={newIngForm}
                className="inline-edit fields three mt"
                onSubmit={async (e) => {
                  const form = e.currentTarget
                  const d = formData(e)
                  if (
                    await run('saveIngredient', {
                      recipeId: r.id,
                      productId: d.productId,
                      qty: d.qty,
                      mode: d.mode as 'bruto',
                      scope: d.scope as 'lote',
                    })
                  )
                    form.reset()
                }}
              >
                <SelectField label="Ingrediente" name="productId" required>
                  <ProductOptions snap={snap} />
                </SelectField>
                <Field label="Cantidad (g, ml o ud)" name="qty" required />
                <SelectField label="Introduzco cantidad para" name="scope">
                  <option value="lote">Toda la elaboración</option>
                  <option value="racion">Una ración</option>
                </SelectField>
                <SelectField label="Tipo de peso" name="mode">
                  <option value="bruto">Bruto / comprado</option>
                  <option value="neto">Neto / aprovechable</option>
                </SelectField>
                <div className="span3 buttons">
                  <button className="btn small">+ Añadir ingrediente</button>
                  <button
                    className="btn small ghost"
                    type="button"
                    onClick={() => {
                      const f = newIngForm.current!
                      const p = find(
                        snap.products,
                        (f.elements.namedItem('productId') as HTMLSelectElement)
                          .value,
                      )
                      if (!p || !(p.defaultQty > 0))
                        return window.alert(
                          'Este producto no tiene configurada una estimación por ración en el catálogo.',
                        )
                      ;(f.elements.namedItem('qty') as HTMLInputElement).value =
                        String(p.defaultQty)
                      ;(
                        f.elements.namedItem('scope') as HTMLSelectElement
                      ).value = 'racion'
                    }}
                  >
                    Aplicar estimación del catálogo
                  </button>
                </div>
              </form>
              <div className="hr" />
              <h3 className="mb">Gastos compartidos aplicados a este plato</h3>
              <div className="stack">
                {r.groupIds.map((gid) => {
                  const g = find(snap.sharedGroups, gid)
                  return g ? (
                    <div className="row asidebox" key={gid}>
                      <div>
                        <b>{g.name}</b>
                        <div className="small muted">
                          {euro(groupStandard(snap, g))} por ración
                        </div>
                      </div>
                      <button
                        className="btn xsmall danger"
                        onClick={() =>
                          run(
                            'unlinkGroup',
                            { recipeId: r.id, groupId: g.id },
                            {
                              confirm:
                                '¿Quitar este gasto compartido de la receta?',
                            },
                          )
                        }
                      >
                        Quitar
                      </button>
                    </div>
                  ) : null
                })}
                <form
                  className="fields"
                  onSubmit={async (e) => {
                    const d = formData(e)
                    await run('linkGroup', {
                      recipeId: r.id,
                      groupId: d.groupId,
                    })
                  }}
                >
                  <SelectField
                    label="Gasto compartido (opcional)"
                    name="groupId"
                    required
                  >
                    <Options
                      list={snap.sharedGroups.filter(
                        (g) => !r.groupIds.includes(g.id),
                      )}
                      placeholder="Selecciona el gasto que utiliza esta receta"
                    />
                  </SelectField>
                  <div className="field">
                    <label>Asignación manual</label>
                    <button
                      className="btn secondary"
                      disabled={!snap.sharedGroups.length}
                    >
                      + Asociar gasto
                    </button>
                  </div>
                </form>
              </div>
              <p className="muted tiny mt">
                Un gasto compartido solo se aplica a las recetas donde lo
                asocies. No permitimos duplicar el mismo producto como
                ingrediente directo y gasto compartido.
              </p>
            </div>
            <div>
              <div className="asidebox">
                <h3>Resumen de escandallo</h3>
                <StatLine label="Ingredientes" value={euro(cost.ingredients)} />
                <StatLine
                  label="Gastos compartidos"
                  value={euro(cost.shared)}
                />
                <StatLine label="Total elaboración" value={euro(cost.total)} />
                <StatLine label="Raciones" value={nfmt(r.servings, 0)} />
                <div className="hr" />
                <p className="muted tiny">Coste estándar por ración</p>
                <h2 className="cost">{euro(cost.per)}</h2>
                <p className="muted tiny mt">
                  No incluye mano de obra, alquiler ni gastos indirectos
                  generales.
                </p>
                {recipeIncomplete(snap, r) && (
                  <Note tone="warn" className="mt">
                    Hay productos sin precio de compra. Coste incompleto.
                  </Note>
                )}
              </div>
              <button
                className="btn danger small mt"
                onClick={() =>
                  run(
                    'removeRecipe',
                    { id: r.id },
                    { confirm: `¿Eliminar receta ${r.name}?` },
                  )
                }
              >
                Eliminar receta
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
