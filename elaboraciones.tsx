import { createFileRoute } from '@tanstack/react-router'
import { useCommand, useWorkspace } from '#/client/workspace'
import {
  Badge,
  Empty,
  Field,
  Note,
  Panel,
  SelectField,
  formData,
} from '#/client/ui'
import { RecipeOptions } from '#/client/options'
import { find } from '#/domain/costs'
import { salesEffective } from '#/domain/activity'
import { euro, nfmt } from '#/domain/util'

export const Route = createFileRoute('/app/elaboraciones')({ component: Sales })

function Sales() {
  const { snap, today } = useWorkspace()
  const run = useCommand()
  const imported = salesEffective(snap).reduce(
    (n, x) => n + x.items.reduce((s, y) => s + y.qty, 0),
    0,
  )
  return (
    <div className="stack">
      <Note>
        <b>Ventas importadas del TPV:</b> {nfmt(imported, 0)} raciones. Las
        importaciones se utilizan automáticamente en la actividad económica y el
        stock teórico. No vuelvas a registrar manualmente esas mismas ventas:
        para los cálculos se da prioridad al TPV en coincidencias de fecha y
        receta. Aquí puedes anotar elaboraciones no vendidas y ventas sin
        importar.
      </Note>
      <Panel
        title="Registrar venta o elaboración no vendida"
        subtitle="Las cantidades producen datos de actividad para calcular el coste real de los gastos compartidos."
      >
        <form
          className="fields three"
          onSubmit={async (e) => {
            const d = formData(e)
            await run('addEvent', {
              kind: d.kind as 'venta',
              recipeId: d.recipeId,
              qty: d.qty,
              date: d.date,
              salePrice: d.salePrice,
            })
          }}
        >
          <SelectField label="Tipo de movimiento" name="kind">
            <option value="venta">Venta de raciones</option>
            <option value="no-venta">
              Elaboración no vendida (personal, prueba, desperdicio)
            </option>
          </SelectField>
          <SelectField label="Receta" name="recipeId" required>
            <RecipeOptions snap={snap} />
          </SelectField>
          <Field label="Número de raciones" name="qty" defaultValue="1" />
          <Field label="Fecha" name="date" type="date" defaultValue={today} />
          <Field
            label="Precio de venta por ración (opcional)"
            name="salePrice"
          />
          <div className="span3">
            <button className="btn">+ Registrar movimiento</button>
          </div>
        </form>
        <p className="muted small mt">
          No registres una misma ración como venta y como elaboración no
          vendida: se duplicaría la actividad. Cada movimiento conserva una
          fotografía del coste vigente en el momento del registro.
        </p>
      </Panel>
      <Panel
        title="Movimientos de actividad"
        subtitle="Se usan para contar raciones en ciclos y conciliaciones."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Tipo</th>
                <th>Receta</th>
                <th className="right">Raciones</th>
                <th className="right">Coste guardado/ración</th>
                <th className="right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {[...snap.events]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((e) => (
                  <tr key={e.id}>
                    <td>{e.date}</td>
                    <td>
                      <Badge tone={e.kind === 'venta' ? undefined : 'gray'}>
                        {e.kind === 'venta' ? 'Venta' : 'No vendida'}
                      </Badge>
                    </td>
                    <td>
                      {find(snap.recipes, e.recipeId)?.name ??
                        e.recipeName ??
                        'Receta eliminada'}
                    </td>
                    <td className="right">{nfmt(e.qty, 0)}</td>
                    <td className="right">
                      {e.snapshotPer != null ? euro(e.snapshotPer) : '—'}
                    </td>
                    <td className="right">
                      <button
                        className="btn xsmall danger"
                        onClick={() =>
                          run(
                            'removeEvent',
                            { id: e.id },
                            {
                              confirm:
                                '¿Eliminar el movimiento de venta/elaboración? Modificará los recuentos de ciclos aún abiertos y de futuras conciliaciones.',
                            },
                          )
                        }
                      >
                        Quitar
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {!snap.events.length && (
          <Empty>
            Registra las raciones vendidas y las elaboraciones no vendidas para
            obtener desviaciones reales.
          </Empty>
        )}
      </Panel>
    </div>
  )
}
