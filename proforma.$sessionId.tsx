import { createFileRoute, redirect } from '@tanstack/react-router'
import { getSessionFn, tableDocFn } from '#/server/fns'
import {
  lineTotalCents,
  sessionTotalCents,
  PAY_ES,
} from '#/domain/tableService'
import { money } from '#/domain/util'

/** Proforma / datos para emitir factura en el TPV. Documento informativo SIN valor fiscal. R42 */
export const Route = createFileRoute('/proforma/$sessionId')({
  beforeLoad: async () => {
    const s = await getSessionFn()
    if (!s.user) throw redirect({ to: '/login' })
  },
  loader: ({ params }) => tableDocFn({ data: { sessionId: params.sessionId } }),
  head: () => ({ meta: [{ title: 'Proforma · NO ES FACTURA' }] }),
  component: Proforma,
})

function Proforma() {
  const { session: s, restaurantName } = Route.useLoaderData()
  const kind =
    s.fiscalRequest?.type === 'simplificada' ||
    s.fiscalRequest?.type === 'completa'
      ? 'datos'
      : 'proforma'
  const title =
    kind === 'proforma'
      ? 'DOCUMENTO PROFORMA · NO ES FACTURA'
      : 'DATOS PARA EMITIR FACTURA EN EL TPV · NO ES FACTURA'
  return (
    <div className="proforma">
      <h1>
        {restaurantName} · {title}
      </h1>
      <div className="notice-fiscal">
        Documento informativo, sin valor fiscal. No sustituye al ticket ni a la
        factura emitida por el TPV. No es un justificante de cobro.
      </div>
      <p>
        Mesa: {s.tableName} · Comensales: {s.covers} · Fecha: {s.date}
      </p>
      {s.fiscalRequest?.type === 'completa' && (
        <p>
          Cliente (para el TPV): {s.fiscalRequest.customerName} ·{' '}
          {s.fiscalRequest.customerTaxId} · {s.fiscalRequest.customerAddress}{' '}
          {s.fiscalRequest.customerEmail &&
            '· ' + s.fiscalRequest.customerEmail}
        </p>
      )}
      {s.payments?.method && (
        <p>Medio de pago declarado: {PAY_ES[s.payments.method]}</p>
      )}
      {s.payments?.tpvReference && (
        <p>Referencia registrada en TPV: {s.payments.tpvReference}</p>
      )}
      <table>
        <thead>
          <tr>
            <th>Concepto</th>
            <th>Ud.</th>
            <th>Precio</th>
            <th className="right">Importe</th>
          </tr>
        </thead>
        <tbody>
          {s.lines.map((l) => (
            <tr key={l.id}>
              <td>
                {l.name}
                {l.giftQty ? ` (incluye ${l.giftQty} invitación/es)` : ''}
              </td>
              <td>{l.qty}</td>
              <td>{money(l.priceCents)}</td>
              <td className="right">{money(lineTotalCents(l))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2 className="right mt">
        Total orientativo: {money(s.totalSnapshotCents ?? sessionTotalCents(s))}
      </h2>
      <div className="buttons mt no-print">
        <button className="btn" onClick={() => window.print()}>
          Imprimir
        </button>
      </div>
    </div>
  )
}
