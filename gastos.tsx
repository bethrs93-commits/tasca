import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { errorMessage, useCommand, useWorkspace } from '#/client/workspace'
import { Empty, Field, Panel, SelectField, useToast } from '#/client/ui'
import { saveExpenseFn } from '#/server/fns'
import { EXPENSE_CATEGORIES } from '#/domain/expenses'
import { money } from '#/domain/util'

export const Route = createFileRoute('/app/gastos')({ component: Gastos })

function Gastos() {
  const { snap, today } = useWorkspace()
  const run = useCommand()
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  return (
    <div className="stack">
      <Panel
        title="Registrar gasto y factura recibida"
        subtitle="Gastos generales independientes de las compras del catálogo. El impuesto es IGIC; no utilices esta pantalla para volver a contabilizar una compra ya registrada."
      >
        <form
          className="fields three"
          onSubmit={async (e) => {
            e.preventDefault()
            const form = e.currentTarget
            setBusy(true)
            try {
              await saveExpenseFn({ data: new FormData(form) })
              toast('Gasto registrado')
              form.reset()
              await router.invalidate()
            } catch (err) {
              window.alert(errorMessage(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <Field
            label="Fecha"
            name="date"
            type="date"
            defaultValue={today}
            required
          />
          <Field label="Proveedor" name="supplier" required />
          <SelectField label="Categoría" name="category">
            {EXPENSE_CATEGORIES.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </SelectField>
          <Field
            label="Base imponible (€)"
            name="base"
            defaultValue="0"
            required
          />
          <Field label="IGIC (€)" name="tax" defaultValue="0" required />
          <Field
            label="Fecha de vencimiento (opcional)"
            name="dueDate"
            type="date"
          />
          <Field label="Número de factura (opcional)" name="invoice" />
          <Field
            label="Foto o PDF de la factura (opcional)"
            name="document"
            type="file"
            accept=".pdf,image/jpeg,image/png,image/webp,image/heic"
          />
          <div className="span3">
            <button className="btn" disabled={busy}>
              + Registrar gasto
            </button>
          </div>
        </form>
        <p className="muted small mt">
          El adjunto se guarda con su huella SHA-256 y aparece en la exportación
          para la gestoría. Conserva también la factura original.
        </p>
      </Panel>
      <Panel title="Gastos y vencimientos">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Proveedor</th>
                <th>Categoría</th>
                <th>Vence</th>
                <th className="right">Total</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {[...snap.expenses]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((e) => (
                  <tr key={e.id}>
                    <td>{e.date}</td>
                    <td>
                      {e.supplier}
                      <br />
                      <span className="tiny muted">
                        {e.invoice}{' '}
                        {e.docHash && (
                          <a
                            className="link"
                            href={`/api/files/${e.docHash}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            · {e.docName || 'adjunto'}
                          </a>
                        )}
                      </span>
                    </td>
                    <td>{e.category}</td>
                    <td>
                      {e.dueDate || '—'} {e.paid ? '· Pagado' : ''}
                    </td>
                    <td className="right">{money(e.baseCents + e.taxCents)}</td>
                    <td>
                      <button
                        className="btn xsmall ghost"
                        onClick={() => run('togglePaid', { id: e.id })}
                      >
                        {e.paid ? 'Marcar pendiente' : 'Marcar pagado'}
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {!snap.expenses.length && (
          <Empty>Todavía no hay gastos generales.</Empty>
        )}
      </Panel>
    </div>
  )
}
