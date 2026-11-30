import type { Snapshot } from '#/domain/types'
import { byName } from '#/domain/util'

export function ProductOptions({
  snap,
  placeholder = 'Selecciona un producto del catálogo',
}: {
  snap: Snapshot
  placeholder?: string
}) {
  return (
    <>
      <option value="">{placeholder}</option>
      {[...snap.products].sort(byName).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </>
  )
}

export function RecipeOptions({
  snap,
  placeholder = 'Selecciona una receta',
}: {
  snap: Snapshot
  placeholder?: string
}) {
  return (
    <>
      <option value="">{placeholder}</option>
      {[...snap.recipes].sort(byName).map((r) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
    </>
  )
}

export function MenuOptions({ snap }: { snap: Snapshot }) {
  return (
    <>
      <option value="">Selecciona un plato de la carta</option>
      {snap.menuItems
        .filter((m) => m.active)
        .sort(byName)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
    </>
  )
}

export function Options({
  list,
  placeholder,
}: {
  list: Array<{ id: string; name: string }>
  placeholder: string
}) {
  return (
    <>
      <option value="">{placeholder}</option>
      {list.map((x) => (
        <option key={x.id} value={x.id}>
          {x.name}
        </option>
      ))}
    </>
  )
}
