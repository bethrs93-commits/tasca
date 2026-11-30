import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { download, errorMessage, useWorkspace } from '#/client/workspace'
import { Note, Panel, StatLine, useToast } from '#/client/ui'
import {
  auditFn,
  confirmBackupFn,
  exportBackupFn,
  previewBackupFn,
} from '#/server/fns'
import { formatDateTime } from '#/domain/util'

export const Route = createFileRoute('/app/datos')({ component: Datos })

function Datos() {
  const { snap, today, user } = useWorkspace()
  const router = useRouter()
  const toast = useToast()
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [preview, setPreview] = useState<Awaited<
    ReturnType<typeof previewBackupFn>
  > | null>(null)
  const [audit, setAudit] = useState<Awaited<ReturnType<typeof auditFn>>>([])
  useEffect(() => {
    auditFn().then(setAudit, () => setAudit([]))
  }, [snap])
  return (
    <div className="stack">
      <Panel
        title="Copias de seguridad"
        subtitle="Los datos se guardan en la base de datos SQLite del servidor. Descarga copias JSON con frecuencia y guárdalas fuera de este equipo."
      >
        <div className="buttons">
          <button
            className="btn"
            onClick={async () => {
              const json = await exportBackupFn()
              download(
                json,
                `TASCA_copia_${today}.json`,
                'application/json;charset=utf-8',
              )
              toast('Copia JSON descargada')
            }}
          >
            ↓ Exportar copia JSON
          </button>
        </div>
        <p className="muted small mt">
          La copia usa el mismo formato que el prototipo HTML v0.9.4, así que
          puede abrirse también allí. Las fotos y facturas adjuntas se conservan
          en la carpeta de datos del servidor (data/files).
        </p>
      </Panel>
      <Panel
        title="Importar una copia (desde el prototipo HTML v0.8–v0.9.4 o desde esta aplicación)"
        subtitle="Importar sustituye todos los datos de trabajo, solo después de revisar el resumen y confirmar. Los usuarios no se modifican."
      >
        <div className="field">
          <label htmlFor="backup-file">Archivo JSON</label>
          <input
            id="backup-file"
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              setPreview(null)
              if (!f) return setFile(null)
              if (f.size > 20 * 1024 * 1024)
                return window.alert(
                  'La copia supera 20 MB. Solicita una migración asistida.',
                )
              const text = await f.text()
              setFile({ name: f.name, text })
              try {
                setPreview(await previewBackupFn({ data: { text } }))
              } catch (err) {
                window.alert('No se pudo leer la copia: ' + errorMessage(err))
              }
            }}
          />
        </div>
        {preview && file && (
          <div className="mt">
            <h3>Vista previa del archivo</h3>
            <p className="small">
              {file.name} · {preview.summary}{' '}
              {preview.photos ? `· ${preview.photos} fotos de cierres` : ''}
            </p>
            {preview.warning && (
              <Note tone={preview.safe ? undefined : 'warn'} className="mt">
                {preview.warning}
              </Note>
            )}
            <div className="buttons mt">
              <button
                className="btn"
                disabled={!preview.safe || user.role !== 'admin'}
                onClick={async () => {
                  if (
                    !window.confirm(
                      'Esta operación sustituirá todos los datos de trabajo de TASCA. ¿Has descargado una copia JSON de tus datos actuales?',
                    )
                  )
                    return
                  try {
                    const r = await confirmBackupFn({
                      data: { text: file.text },
                    })
                    toast('Importación completada')
                    setPreview(null)
                    setFile(null)
                    window.alert('Importación completada: ' + r.summary)
                    await router.invalidate()
                  } catch (err) {
                    window.alert(errorMessage(err))
                  }
                }}
              >
                Confirmar sustitución de datos
              </button>
              <button className="btn ghost" onClick={() => setPreview(null)}>
                Cancelar
              </button>
            </div>
            {user.role !== 'admin' && (
              <p className="small muted mt">
                Solo la administración puede sustituir los datos.
              </p>
            )}
          </div>
        )}
      </Panel>
      <Panel title="Configuración y auditoría">
        <StatLine label="Productos" value={snap.products.length} />
        <StatLine label="Recetas" value={snap.recipes.length} />
        <StatLine label="Compras" value={snap.purchases.length} />
        <StatLine label="Movimientos de actividad" value={snap.events.length} />
        <StatLine label="Platos de la carta" value={snap.menuItems.length} />
        <StatLine label="Mesas" value={snap.diningTables.length} />
        <StatLine label="Reservas" value={snap.reservations.length} />
        <StatLine label="Cuentas de mesa" value={snap.tableSessions.length} />
        <StatLine
          label="Importaciones del TPV"
          value={snap.tpvImports.length}
        />
        <StatLine label="Gastos" value={snap.expenses.length} />
        <h3 className="mt mb">Registro de auditoría (últimos 300)</h3>
        <div className="table-wrap scrollsmall">
          <table>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}>
                  <td className="tiny muted" style={{ whiteSpace: 'nowrap' }}>
                    {formatDateTime(a.date)}
                  </td>
                  <td className="small">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}
