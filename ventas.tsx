import {
  createFileRoute,
  Link,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { Fragment, useMemo, useState } from 'react'
import { z } from 'zod'
import { errorMessage, useCommand, useWorkspace } from '#/client/workspace'
import {
  Badge,
  Empty,
  Field,
  Metric,
  Note,
  Panel,
  SelectField,
  Tabs,
  useToast,
  formData,
} from '#/client/ui'
import { MenuOptions } from '#/client/options'
import { previewTpvFn, confirmTpvFn } from '#/server/fns'
import {
  CIERRE_FIELDS,
  PRODUCTO_FIELDS,
  TPV_STATUS_ES,
  autoMapping,
  rowsToData,
  unmappedCodes,
} from '#/domain/tpv'
import type { TpvKind } from '#/domain/tpv'
import { linkedMenu, salesEffective } from '#/domain/activity'
import {
  zones,
  zoneOf,
  openSessionFor,
  sessionTotalCents,
  sessionOriginalCents,
  sessionGiftCents,
  lineTotalCents,
  PAY_ES,
  docLabel,
} from '#/domain/tableService'
import { formatDateTime, money, nfmt } from '#/domain/util'
import type {
  DiningTable,
  Snapshot,
  TableSession,
  TpvMapping,
} from '#/domain/types'

type Tab = 'mesas' | 'cierres' | 'producto' | 'codigos' | 'historial'
export const Route = createFileRoute('/app/ventas')({
  validateSearch: z.object({
    tab: z
      .enum(['mesas', 'cierres', 'producto', 'codigos', 'historial'])
      .optional(),
    mesa: z.string().optional(),
  }),
  component: Ventas,
})

function Ventas() {
  const { tab = 'mesas' } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  return (
    <div className="stack">
      <Tabs<Tab>
        value={tab}
        onChange={(t) => navigate({ search: { tab: t } })}
        options={[
          ['mesas', 'Ventas en mesa'],
          ['cierres', 'Cierres diarios'],
          ['producto', 'Ventas por producto'],
          ['codigos', 'Códigos sin enlazar'],
          ['historial', 'Historial y revisiones'],
        ]}
      />
      {tab === 'mesas' && <TableService />}
      {(tab === 'cierres' || tab === 'producto') && (
        <TpvImport key={tab} kind={tab === 'cierres' ? 'cierre' : 'producto'} />
      )}
      {tab === 'codigos' && <Unmapped />}
      {tab === 'historial' && <ImportHistory />}
    </div>
  )
}

// ═════════════════════════ Ventas en mesa (v0.9.4) ═════════════════════════

function TableService() {
  const { snap } = useWorkspace()
  const { mesa } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [zone, setZone] = useState(() =>
    mesa
      ? zoneOf(snap.diningTables.find((t) => t.id === mesa) ?? { zone: 'Sala' })
      : 'Sala',
  )
  const selected = snap.diningTables.find((t) => t.id === mesa)
  const session = selected ? openSessionFor(snap, selected.id) : null
  const open = snap.tableSessions.filter((s) => s.status === 'abierta')
  const pick = (id: string | undefined) =>
    navigate({ search: { tab: 'mesas', mesa: id } })
  const allZones = zones(snap)
  const tables = snap.diningTables
    .filter((t) => zoneOf(t) === zone)
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
  return (
    <div className="stack">
      <Note>
        <b>Ventas en mesa.</b> Selecciona una mesa de Sala o Terraza para abrir
        una cuenta e indicar cuántos comensales hay. Los precios de cada cuenta
        quedan fijados al abrirla. Los ingresos fiscales siguen procediendo del
        TPV.
      </Note>
      <div className="cols3">
        <Metric label="Mesas en servicio" value={open.length} />
        <Metric
          label="Comensales actuales"
          value={open.reduce((a, s) => a + s.covers, 0)}
        />
        <Metric
          label="Cuentas cerradas"
          value={
            snap.tableSessions.filter((s) => s.status === 'cerrada').length
          }
        />
      </div>
      <Panel
        title="Ventas en mesa"
        subtitle="Selecciona la zona y pulsa una mesa para abrir o continuar su cuenta."
        actions={<Badge>{open.length} en servicio</Badge>}
      >
        <div className="v094-zone-tabs" role="tablist" aria-label="Zonas">
          {allZones.map((z) => (
            <button
              key={z}
              type="button"
              role="tab"
              aria-selected={z === zone}
              className={'v094-zone ' + (z === zone ? 'active' : '')}
              onClick={() => {
                setZone(z)
                pick(undefined)
              }}
            >
              {z}{' '}
              <small>
                {snap.diningTables.filter((t) => zoneOf(t) === z).length}
              </small>
            </button>
          ))}
        </div>
        <div className="v094-map">
          {tables.length ? (
            tables.map((t) => (
              <TableButton
                key={t.id}
                t={t}
                snap={snap}
                selected={mesa === t.id}
                onPick={() => pick(t.id)}
              />
            ))
          ) : (
            <Empty>
              Todavía no hay mesas en {zone}. Créalas en{' '}
              <Link
                className="link"
                to="/app/reservas"
                search={{ tab: 'config' }}
              >
                Sala y reservas → Mesas y horarios
              </Link>
              .
            </Empty>
          )}
        </div>
        <div className="v094-map-legend">
          <span>
            <i className="v094-dot" />
            Mesa libre
          </span>
          <span>
            <i className="v094-dot occupied" />
            Cuenta abierta
          </span>
        </div>
      </Panel>
      {selected &&
        (session ? (
          <Account
            key={session.id}
            s={session}
            onClose={() => pick(undefined)}
          />
        ) : (
          <Opening t={selected} onClose={() => pick(undefined)} />
        ))}
      <ClosedHistory />
    </div>
  )
}

function TableButton({
  t,
  snap,
  selected,
  onPick,
}: {
  t: DiningTable
  snap: Snapshot
  selected: boolean
  onPick: () => void
}) {
  const s = openSessionFor(snap, t.id)
  return (
    <button
      type="button"
      className={`v094-table ${s ? 'occupied' : ''} ${selected ? 'selected' : ''} ${t.shape === 'round' ? 'round' : 'oval'}`}
      onClick={onPick}
      aria-label={`Mesa ${t.name}${s ? ` · ${s.covers} comensales` : ' · libre'}`}
    >
      <span className="v094-table-name">{t.name}</span>
      <span className="v094-table-status">
        {s ? `${s.covers} comensales · en servicio` : 'Libre'}
      </span>
    </button>
  )
}

function Opening({ t, onClose }: { t: DiningTable; onClose: () => void }) {
  const run = useCommand()
  return (
    <Panel
      title={
        <>
          <span className="kicker">ABRIR CUENTA</span>
          <br />
          {t.name} · {zoneOf(t)}
        </>
      }
      subtitle="La carta y los precios se fijarán al abrir esta cuenta y no cambiarán aunque después edites la carta."
      actions={
        <button className="btn ghost small" onClick={onClose}>
          Cerrar
        </button>
      }
    >
      <form
        className="fields"
        onSubmit={async (e) => {
          const d = formData(e)
          await run('openSession', {
            tableId: t.id,
            covers: d.covers,
            notes: d.notes,
          })
        }}
      >
        <Field
          label="Comensales *"
          name="covers"
          type="number"
          min={1}
          step={1}
          placeholder="¿Cuántas personas hay?"
          required
          autoFocus
        />
        <Field label="Observaciones" name="notes" placeholder="Opcional" />
        <div className="span2 buttons">
          <button className="btn">Abrir cuenta</button>
        </div>
      </form>
    </Panel>
  )
}

function Account({ s, onClose }: { s: TableSession; onClose: () => void }) {
  const run = useCommand()
  const [category, setCategory] = useState('Todas')
  const [editing, setEditing] = useState<string | null>(null)
  const [paying, setPaying] = useState(false)
  const cats = [
    'Todas',
    ...[...new Set(s.catalogSnapshot.map((m) => m.category))].sort((a, b) =>
      a.localeCompare(b, 'es'),
    ),
  ]
  const dishes = s.catalogSnapshot
    .filter((m) => category === 'Todas' || m.category === category)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return (
    <Panel
      className="v094-account"
      title={
        <>
          <span className="kicker">CUENTA ABIERTA</span>
          <br />
          {s.tableName} · {s.covers} comensales
        </>
      }
      subtitle={`Abierta ${formatDateTime(s.openedAt)}${s.catalogLegacy ? ' · Carta recuperada sin fecha histórica verificable' : ''}`}
      actions={
        <button className="btn ghost small" onClick={onClose}>
          Cerrar panel
        </button>
      }
    >
      <div className="v094-workspace">
        <section className="v094-menu" aria-label="Carta de platos">
          <div className="v094-pane-title">
            <h3>Carta de platos</h3>
            <small>Precios fijados al abrir la cuenta</small>
          </div>
          <div className="v094-categories">
            {cats.map((c) => (
              <button
                key={c}
                type="button"
                className={'v094-cat ' + (c === category ? 'active' : '')}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="v094-dishes">
            {dishes.length ? (
              dishes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="v094-dish"
                  onClick={() =>
                    run('addDish', { sessionId: s.id, menuId: m.id })
                  }
                  aria-label={`Añadir ${m.name}`}
                >
                  <span>
                    <b>{m.name}</b>
                    <small>{(m.description || m.category).slice(0, 100)}</small>
                  </span>
                  <strong>
                    {money(m.priceCents)} <span>＋</span>
                  </strong>
                </button>
              ))
            ) : (
              <p className="small muted">No hay platos en esta categoría.</p>
            )}
          </div>
        </section>
        <section className="v094-bill" aria-label="Cuenta de la mesa">
          <div className="v094-pane-title">
            <h3>Cuenta de la mesa</h3>
            <small>Edición inmediata de cantidades e invitaciones</small>
          </div>
          <form
            className="v094-covers"
            onSubmit={async (e) => {
              const d = formData(e)
              await run('updateCovers', { sessionId: s.id, covers: d.covers })
            }}
          >
            <label>
              Comensales
              <input
                name="covers"
                type="number"
                min={1}
                step={1}
                defaultValue={s.covers}
                key={s.covers}
                required
              />
            </label>
            <button className="btn small secondary">Actualizar</button>
          </form>
          {s.lines.length ? (
            <div className="v094-lines">
              {s.lines.map((l) =>
                editing === l.id ? (
                  <form
                    key={l.id}
                    className="v094-edit-line"
                    onSubmit={async (e) => {
                      const d = formData(e)
                      if (
                        await run('editLine', {
                          sessionId: s.id,
                          lineId: l.id,
                          qty: d.qty,
                          giftQty: d.giftQty,
                        })
                      )
                        setEditing(null)
                    }}
                  >
                    <b>{l.name}</b>
                    <div className="v094-edit-inline">
                      <label>
                        Cantidad
                        <input
                          name="qty"
                          type="number"
                          min={1}
                          step={1}
                          defaultValue={l.qty}
                          required
                        />
                      </label>
                      <label>
                        Unidades invitadas
                        <input
                          name="giftQty"
                          type="number"
                          min={0}
                          max={l.qty}
                          step={1}
                          defaultValue={l.giftQty}
                          required
                        />
                      </label>
                    </div>
                    <div className="buttons">
                      <button className="btn small">Guardar</button>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => setEditing(null)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="v094-line" key={l.id} data-testid="bill-line">
                    <div>
                      <b>{l.name}</b>
                      <small>
                        {nfmt(l.qty, 0)} × {money(l.priceCents)}{' '}
                        {l.giftQty > 0 && (
                          <span className="v094-gift">
                            · {l.giftQty} invitadas
                          </span>
                        )}
                      </small>
                    </div>
                    <strong>{money(lineTotalCents(l))}</strong>
                    <div className="v094-line-buttons">
                      <button
                        type="button"
                        className="btn xsmall ghost"
                        onClick={() => setEditing(l.id)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn xsmall secondary"
                        onClick={() =>
                          run('toggleGift', { sessionId: s.id, lineId: l.id })
                        }
                      >
                        {l.giftQty === l.qty ? 'Quitar invitación' : 'Invitar'}
                      </button>
                      <button
                        type="button"
                        className="btn xsmall danger"
                        onClick={() =>
                          run(
                            'removeLine',
                            { sessionId: s.id, lineId: l.id },
                            { confirm: `¿Eliminar ${l.name} de esta cuenta?` },
                          )
                        }
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                ),
              )}
            </div>
          ) : (
            <Empty>Todavía no has añadido platos. Pulsa uno en la carta.</Empty>
          )}
          <div className="v094-summary">
            <div>
              <span>Importe original</span>
              <b>{money(sessionOriginalCents(s))}</b>
            </div>
            <div>
              <span>Invitaciones</span>
              <b>−{money(sessionGiftCents(s))}</b>
            </div>
            <div className="v094-summary-total">
              <span>Total de cuenta</span>
              <strong data-testid="bill-total">
                {money(sessionTotalCents(s))}
              </strong>
            </div>
          </div>
          {paying ? (
            <PaymentForm
              s={s}
              onCancel={() => setPaying(false)}
              onDone={onClose}
            />
          ) : (
            <div className="buttons">
              <button className="btn" onClick={() => setPaying(true)}>
                Cobro y cierre de cuenta
              </button>
              <Link
                className="btn ghost"
                to="/proforma/$sessionId"
                params={{ sessionId: s.id }}
                target="_blank"
              >
                Ver proforma
              </Link>
            </div>
          )}
        </section>
      </div>
    </Panel>
  )
}

function PaymentForm({
  s,
  onCancel,
  onDone,
}: {
  s: TableSession
  onCancel: () => void
  onDone: () => void
}) {
  const run = useCommand()
  const [method, setMethod] = useState<'efectivo' | 'tarjeta' | 'mixto'>(
    'efectivo',
  )
  const [doc, setDoc] = useState<
    'ninguno' | 'proforma' | 'simplificada' | 'completa'
  >('ninguno')
  const total = sessionTotalCents(s)
  return (
    <div className="v094-payment">
      <h3>Registrar cobro — control interno</h3>
      <p className="small muted">
        No realiza un cargo bancario, no emite factura y no sustituye al TPV
        fiscal.
      </p>
      <form
        onSubmit={async (e) => {
          const d = formData(e)
          if (
            doc === 'completa' &&
            !window.confirm(
              'Estos datos del cliente se guardan para trasladarlos al TPV. ¿Continuar?',
            )
          )
            return
          const ok = await run(
            'closeSession',
            {
              sessionId: s.id,
              method,
              cash: d.cash,
              card: d.card,
              docType: doc,
              customerName: d.customerName,
              customerTaxId: d.customerTaxId,
              customerAddress: d.customerAddress,
              customerEmail: d.customerEmail,
              tpvReference: d.tpvReference,
            },
            {
              confirm: `¿Cerrar la cuenta con ${money(total)} (${method})? Esta acción NO realiza un cargo ni emite una factura.`,
            },
          )
          if (ok) onDone()
        }}
      >
        <div className="fields">
          <SelectField
            label="Método de pago"
            name="method"
            value={method}
            onChange={(e) => setMethod(e.target.value as 'efectivo')}
          >
            <option value="efectivo">Efectivo</option>
            <option value="tarjeta">Tarjeta</option>
            <option value="mixto">Efectivo + tarjeta</option>
          </SelectField>
          <SelectField
            label="Documento solicitado"
            name="docType"
            value={doc}
            onChange={(e) => setDoc(e.target.value as 'ninguno')}
          >
            <option value="ninguno">Ninguno</option>
            <option value="proforma">Proforma (no fiscal)</option>
            <option value="simplificada">
              Factura simplificada — emitir en TPV
            </option>
            <option value="completa">Factura completa — emitir en TPV</option>
          </SelectField>
          {method === 'mixto' && (
            <>
              <Field
                label="Importe en efectivo (€)"
                name="cash"
                inputMode="decimal"
                pattern="[0-9]+([.,][0-9]{1,2})?"
                defaultValue="0"
                required
              />
              <Field
                label="Importe con tarjeta (€)"
                name="card"
                inputMode="decimal"
                pattern="[0-9]+([.,][0-9]{1,2})?"
                defaultValue="0"
                required
              />
            </>
          )}
          {doc === 'completa' && (
            <>
              <Field
                label="Nombre o razón social del cliente"
                name="customerName"
                placeholder="Para trasladar al TPV"
                required
              />
              <Field
                label="NIF/CIF/NIE"
                name="customerTaxId"
                placeholder="Para trasladar al TPV"
                required
              />
              <Field
                label="Domicilio fiscal"
                name="customerAddress"
                placeholder="Para trasladar al TPV"
                required
              />
              <Field
                label="Correo (opcional)"
                name="customerEmail"
                type="email"
                placeholder="Opcional"
              />
            </>
          )}
          <Field
            label="Referencia del ticket/factura del TPV (si ya existe)"
            name="tpvReference"
            className="span2"
            placeholder="Ej. FS-2026-00018"
          />
          <div className="span2">
            <Note tone="warn" className="small">
              La factura simplificada y la completa deben emitirse desde el TPV
              o un sistema de facturación conforme. TASCA solo registra los
              datos necesarios para solicitarla.
            </Note>
          </div>
          <div className="span2">
            <b>Total a registrar: {money(total)}</b>
          </div>
          <div className="span2 buttons">
            <button className="btn" type="submit">
              Registrar método y cerrar
            </button>
            <button className="btn ghost" type="button" onClick={onCancel}>
              Volver a la cuenta
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}

function ClosedHistory() {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [editRef, setEditRef] = useState<string | null>(null)
  const closed = snap.tableSessions
    .filter((s) => s.status === 'cerrada')
    .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''))
    .slice(0, 30)
  return (
    <Panel
      title="Últimas cuentas cerradas"
      subtitle="Cuentas históricas sin recálculos. Los cobros internos no se suman a las ventas fiscales del TPV."
    >
      {closed.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mesa</th>
                <th>Fecha</th>
                <th>Comensales</th>
                <th>Total</th>
                <th>Pago declarado</th>
                <th>Documento</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {closed.map((s) => (
                <Fragment key={s.id}>
                  <tr>
                    <td>
                      <b>{s.tableName}</b>
                    </td>
                    <td>{formatDateTime(s.closedAt ?? s.openedAt)}</td>
                    <td>{s.covers}</td>
                    <td>
                      {money(s.totalSnapshotCents ?? sessionTotalCents(s))}
                    </td>
                    <td>
                      {PAY_ES[s.payments?.method ?? ''] ?? 'Sin registrar'}
                    </td>
                    <td>
                      {docLabel(s)}
                      {s.payments?.tpvReference && (
                        <>
                          <br />
                          <small>Ref. TPV: {s.payments.tpvReference}</small>
                        </>
                      )}
                    </td>
                    <td>
                      <div className="buttons">
                        <Link
                          className="btn xsmall ghost"
                          to="/proforma/$sessionId"
                          params={{ sessionId: s.id }}
                          target="_blank"
                        >
                          {s.fiscalRequest?.type === 'proforma'
                            ? 'Ver proforma'
                            : 'Ver detalle'}
                        </Link>
                        <button
                          className="btn xsmall secondary"
                          onClick={() => setEditRef(s.id)}
                        >
                          Ref. TPV
                        </button>
                      </div>
                    </td>
                  </tr>
                  {editRef === s.id && (
                    <tr>
                      <td colSpan={7}>
                        <form
                          className="fields inline-edit"
                          onSubmit={async (e) => {
                            const d = formData(e)
                            if (
                              await run('setTpvReference', {
                                sessionId: s.id,
                                reference: d.reference,
                              })
                            )
                              setEditRef(null)
                          }}
                        >
                          <Field
                            label="Referencia del ticket o factura emitido por el TPV"
                            name="reference"
                            defaultValue={s.payments?.tpvReference ?? ''}
                            placeholder="Ej. FACT-2026-00018"
                          />
                          <div className="buttons">
                            <button className="btn small">
                              Guardar referencia
                            </button>
                            <button
                              className="btn ghost small"
                              type="button"
                              onClick={() => setEditRef(null)}
                            >
                              Cancelar
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Todavía no hay cuentas cerradas.</Empty>
      )}
    </Panel>
  )
}

// ═════════════════════════ Importación del TPV ═════════════════════════

type Draft = Awaited<ReturnType<typeof previewTpvFn>>

function TpvImport({ kind }: { kind: TpvKind }) {
  const { today, snap } = useWorkspace()
  const router = useRouter()
  const toast = useToast()
  const navigate = useNavigate({ from: Route.fullPath })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [mapping, setMapping] = useState<TpvMapping>({})
  const [busy, setBusy] = useState(false)
  const parsed = useMemo(
    () =>
      draft
        ? rowsToData(
            draft.headers,
            draft.rawRows,
            kind,
            draft.date,
            draft.declaredCents,
            mapping,
          )
        : null,
    [draft, mapping, kind],
  )
  const fields = kind === 'cierre' ? CIERRE_FIELDS : PRODUCTO_FIELDS
  return (
    <>
      <Panel
        title={
          kind === 'cierre'
            ? 'Importar cierre diario del TPV'
            : 'Importar ventas por producto'
        }
        subtitle="Paso 1. Selecciona el archivo; paso 2. comprueba la vista previa; paso 3. confirma. No se emiten tickets ni facturas."
      >
        <form
          className="fields three"
          onSubmit={async (e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            fd.set('kind', kind)
            setBusy(true)
            try {
              const d = await previewTpvFn({ data: fd })
              setDraft(d)
              setMapping(d.mapping)
            } catch (err) {
              window.alert(errorMessage(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <Field
            label="Día del cierre"
            name="date"
            type="date"
            defaultValue={today}
            required
          />
          <Field
            label="Archivo CSV o Excel .xlsx"
            name="file"
            type="file"
            accept=".csv,.xlsx,.txt"
            required
          />
          {kind === 'cierre' && (
            <>
              <Field
                label="Foto del cierre Z (obligatoria)"
                name="photo"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                capture="environment"
                required
              />
              <Field
                label="Total declarado de la foto (€)"
                name="declared"
                placeholder="2345,60"
                required
              />
            </>
          )}
          <div className="span3 buttons">
            <button className="btn" disabled={busy}>
              Comprobar archivo y preparar vista previa
            </button>
          </div>
        </form>
        <p className="small muted mt">
          Compatible con CSV (UTF-8 o Windows-1252; separador ; , o tabulador) y
          Excel .xlsx. Para archivos .xls antiguos exporta CSV. Se guardan el
          archivo original y la foto con su huella SHA-256; la miniatura de la
          foto se genera sin datos de ubicación.
        </p>
      </Panel>
      {draft && parsed && (
        <Panel
          title="Paso 2 · Vista previa del archivo"
          actions={
            <Badge
              tone={
                parsed.errors.length
                  ? 'red'
                  : parsed.totals.differenceCents
                    ? 'orange'
                    : undefined
              }
            >
              {parsed.errors.length ? 'Con errores' : 'Listo para confirmar'}
            </Badge>
          }
        >
          <p className="small muted mb">
            {draft.fileName} · SHA-256: {draft.hash.slice(0, 16)}… ·{' '}
            {draft.rawRows.length} filas
          </p>
          <div className="table-wrap mb">
            <table>
              <thead>
                <tr>
                  {draft.headers.map((h, i) => (
                    <th key={i}>{h || '(sin título)'}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {draft.rawRows.slice(0, 8).map((r, i) => (
                  <tr key={i}>
                    {draft.headers.map((_, j) => (
                      <td key={j}>{r[j] ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {kind === 'cierre' ? (
            <>
              <div className="cols3 mb">
                <div className="asidebox">
                  <span className="small muted">Total leído</span>
                  <h2>{money(parsed.totals.grossCents)}</h2>
                </div>
                <div className="asidebox">
                  <span className="small muted">Declarado en foto</span>
                  <h2>{money(draft.declaredCents)}</h2>
                </div>
                <div className="asidebox">
                  <span className="small muted">Diferencia</span>
                  <h2 data-testid="tpv-difference">
                    {money(parsed.totals.differenceCents)}
                  </h2>
                </div>
              </div>
              <p className="small muted mb">
                Tarjeta: {money(parsed.totals.cardCents)} · Efectivo:{' '}
                {money(parsed.totals.cashCents)} · Venta neta:{' '}
                {money(parsed.totals.netCents)} · IGIC:{' '}
                {money(parsed.totals.taxCents)}
              </p>
              {draft.photoHash && (
                <img
                  className="photo-thumb mb"
                  src={`/api/files/${draft.photoHash}?thumb=1`}
                  alt="Vista previa del cierre del TPV"
                />
              )}
            </>
          ) : (
            <p className="small muted mb">
              <b>{parsed.items.length} filas interpretadas</b> · Raciones
              totales{' '}
              {nfmt(
                parsed.items.reduce((s, i) => s + i.qty, 0),
                0,
              )}{' '}
              · Códigos sin enlazar{' '}
              {parsed.items.filter((i) => !linkedMenu(snap, i.code)).length}
            </p>
          )}
          <details className="mb">
            <summary
              style={{
                cursor: 'pointer',
                color: 'var(--brand)',
                fontWeight: 650,
              }}
            >
              ¿Las columnas no coinciden? Configurar correspondencia de campos
            </summary>
            <p className="small muted mt mb">
              Selecciona qué columna contiene cada dato. La vista previa se
              actualiza al momento y la correspondencia se recordará al
              confirmar.
            </p>
            <div className="fields three">
              {fields.map(([key, label]) => (
                <SelectField
                  key={key}
                  label={label}
                  value={String(
                    mapping[key] ?? autoMapping(key, draft.headers),
                  )}
                  onChange={(e) =>
                    setMapping({ ...mapping, [key]: Number(e.target.value) })
                  }
                >
                  <option value="-1">No disponible</option>
                  {draft.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || 'Columna ' + (i + 1)}
                    </option>
                  ))}
                </SelectField>
              ))}
            </div>
          </details>
          {parsed.errors.length > 0 ? (
            <Note tone="error" className="mb">
              <b>No se puede confirmar:</b>
              <ul>
                {parsed.errors.slice(0, 12).map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </Note>
          ) : parsed.totals.differenceCents ? (
            <Note tone="warn" className="mb">
              El archivo y la foto no cuadran. Se guardará como{' '}
              <b>descuadrado</b> y aparecerá una notificación hasta su revisión.
            </Note>
          ) : null}
          <div className="buttons">
            <button
              className="btn"
              disabled={!!parsed.errors.length || busy}
              onClick={async () => {
                const replaces = snap.tpvImports.some(
                  (x) =>
                    x.kind === kind &&
                    x.date === draft.date &&
                    x.status !== 'superseded',
                )
                const label = replaces
                  ? 'La nueva importación sustituirá en los informes la versión anterior (que permanecerá en el historial).'
                  : 'Se guardará esta importación y sus resultados.'
                if (!window.confirm(`${label} ¿Confirmar ${draft.fileName}?`))
                  return
                setBusy(true)
                try {
                  await confirmTpvFn({
                    data: {
                      kind,
                      date: draft.date,
                      hash: draft.hash,
                      photoHash: draft.photoHash,
                      declaredCents: draft.declaredCents,
                      mapping: Object.fromEntries(
                        Object.entries(mapping).filter(
                          ([, v]) => v !== undefined,
                        ),
                      ) as Record<string, number>,
                    },
                  })
                  toast('Importación guardada')
                  setDraft(null)
                  await router.invalidate()
                  await navigate({ search: { tab: 'historial' } })
                } catch (err) {
                  window.alert(errorMessage(err))
                } finally {
                  setBusy(false)
                }
              }}
            >
              Paso 3 · Confirmar importación
            </button>
            <button className="btn ghost" onClick={() => setDraft(null)}>
              Cancelar vista previa
            </button>
          </div>
        </Panel>
      )}
    </>
  )
}

function Unmapped() {
  const { snap } = useWorkspace()
  const run = useCommand()
  const codes = unmappedCodes(snap)
  return (
    <Panel
      title="Códigos TPV pendientes de enlazar"
      subtitle="Al relacionarlos con la carta, se calculará el consumo teórico sin volver a importar el archivo."
    >
      {codes.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Código TPV</th>
                <th>Plato en TASCA</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((code) => (
                <tr key={code}>
                  <td>
                    <b>{code}</b>
                  </td>
                  <td colSpan={2}>
                    <form
                      className="buttons"
                      onSubmit={async (e) => {
                        const d = formData(e)
                        const m = snap.menuItems.find((x) => x.id === d.menuId)
                        if (!m)
                          return window.alert('Selecciona un plato de la carta')
                        await run(
                          'linkTpvCode',
                          { code, menuId: m.id },
                          {
                            confirm: `¿Vincular el código ${code} al plato ${m.name}? Se recalculará el consumo teórico de stock.`,
                          },
                        )
                      }}
                    >
                      <select
                        name="menuId"
                        className="search"
                        aria-label={`Plato para ${code}`}
                        style={{ maxWidth: 320 }}
                      >
                        <MenuOptions snap={snap} />
                      </select>
                      <button className="btn small">Vincular</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>
          Todos los códigos importados están vinculados o todavía no has
          importado ventas por producto.
        </Empty>
      )}
      <p className="tiny muted mt">
        {salesEffective(snap).length} importaciones de ventas por producto
        vigentes.
      </p>
    </Panel>
  )
}

function ImportHistory() {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [reviewing, setReviewing] = useState<string | null>(null)
  const list = [...snap.tpvImports].sort((a, b) =>
    b.savedAt.localeCompare(a.savedAt),
  )
  return (
    <Panel
      title="Historial del TPV"
      subtitle="Cada reimportación sustituye la versión vigente sin borrar la original."
    >
      {list.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Tipo</th>
                <th>Importe / raciones</th>
                <th>Foto</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {list.map((x) => (
                <Fragment key={x.id}>
                  <tr>
                    <td>{x.date}</td>
                    <td>{x.kind === 'cierre' ? 'Cierre' : 'Productos'}</td>
                    <td>
                      {x.kind === 'cierre'
                        ? money(x.totals.grossCents)
                        : nfmt(
                            x.items.reduce((s, i) => s + i.qty, 0),
                            0,
                          ) + ' raciones'}
                    </td>
                    <td>
                      {x.photoHash ? (
                        <a
                          className="link"
                          href={`/api/files/${x.photoHash}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Ver foto
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <Badge
                        tone={
                          x.status === 'mismatch'
                            ? 'red'
                            : x.status === 'superseded'
                              ? 'gray'
                              : undefined
                        }
                      >
                        {TPV_STATUS_ES[x.status] ?? x.status}
                        {x.reviewedAt ? ' · revisado' : ''}
                      </Badge>
                      {x.reviewNote && (
                        <div className="tiny muted">{x.reviewNote}</div>
                      )}
                    </td>
                    <td>
                      {x.status === 'mismatch' && !x.reviewedAt && (
                        <button
                          className="btn xsmall"
                          onClick={() => setReviewing(x.id)}
                        >
                          Revisar descuadre
                        </button>
                      )}
                    </td>
                  </tr>
                  {reviewing === x.id && (
                    <tr>
                      <td colSpan={6}>
                        <form
                          className="fields inline-edit"
                          onSubmit={async (e) => {
                            const d = formData(e)
                            if (
                              await run('reviewMismatch', {
                                id: x.id,
                                note: d.note,
                              })
                            )
                              setReviewing(null)
                          }}
                        >
                          <Field
                            label="Describe la causa del descuadre (obligatorio)"
                            name="note"
                            required
                          />
                          <div className="buttons">
                            <button className="btn small">
                              Guardar revisión
                            </button>
                            <button
                              className="btn ghost small"
                              type="button"
                              onClick={() => setReviewing(null)}
                            >
                              Cancelar
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Todavía no hay importaciones.</Empty>
      )}
    </Panel>
  )
}
