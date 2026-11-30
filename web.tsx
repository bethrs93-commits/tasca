import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { useWorkspace } from '#/client/workspace'
import { Empty, Note, Panel } from '#/client/ui'
import { allergenLabel, publicMenu } from '#/domain/menu'
import { money } from '#/domain/util'

export const Route = createFileRoute('/app/web')({ component: WebPreview })

function WebPreview() {
  const { snap } = useWorkspace()
  const [search, setSearch] = useState('')
  const list = publicMenu(snap, search)
  return (
    <div className="stack">
      <Panel
        title="Web pública del restaurante"
        subtitle="Páginas accesibles sin iniciar sesión."
      >
        <div className="buttons">
          <a className="btn" href="/" target="_blank">
            Abrir la carta pública
          </a>
          <a className="btn ghost" href="/reservar" target="_blank">
            Abrir el formulario de reservas
          </a>
          <a className="btn ghost" href="/privacidad" target="_blank">
            Información de privacidad
          </a>
        </div>
        <Note tone="warn" className="mt">
          Antes de publicar la web en internet, completa el texto legal de
          privacidad con los datos reales del responsable del tratamiento y
          configura un dominio con HTTPS.
        </Note>
      </Panel>
      <Panel
        title="Vista previa de la carta"
        subtitle="Muestra exclusivamente los platos activos con la casilla «Visible en web»."
      >
        <div className="field mb">
          <label htmlFor="public-search">Buscar en la carta</label>
          <input
            id="public-search"
            className="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nombre o descripción"
          />
        </div>
        {list.length ? (
          list.map((m) => (
            <div className="menu-public" key={m.id}>
              <div>
                <div className="kicker">{m.category || 'Carta'}</div>
                <h3>{m.name}</h3>
                <p className="small muted">{m.description}</p>
                <p className="tiny muted mt">
                  Alérgenos:{' '}
                  {m.allergens.map(allergenLabel).join(', ') ||
                    'No informados: consultar al establecimiento'}
                </p>
              </div>
              <b>{money(m.priceCents)}</b>
            </div>
          ))
        ) : (
          <Empty>No hay platos visibles con esta búsqueda.</Empty>
        )}
      </Panel>
    </div>
  )
}
