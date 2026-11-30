import { createFileRoute } from '@tanstack/react-router'
import { publicSiteFn } from '#/server/fns'
import { PublicLayout } from '#/client/PublicLayout'
import { Note } from '#/client/ui'

export const Route = createFileRoute('/privacidad')({
  loader: () => publicSiteFn(),
  head: () => ({ meta: [{ title: 'Privacidad' }] }),
  component: () => {
    const site = Route.useLoaderData()
    return (
      <PublicLayout name={site.restaurantName}>
        <div className="panel stack">
          <h2>Información sobre privacidad</h2>
          <Note tone="warn">
            Plantilla pendiente de completar por el responsable del tratamiento
            antes de publicar la web en internet.
          </Note>
          <p>
            <b>Responsable:</b> [razón social, NIF, dirección y correo de
            contacto del restaurante].
          </p>
          <p>
            <b>Finalidad:</b> gestionar tu solicitud de reserva y comunicarnos
            contigo sobre ella.
          </p>
          <p>
            <b>Base jurídica:</b> aplicación de medidas precontractuales a
            petición tuya (art. 6.1.b RGPD).
          </p>
          <p>
            <b>Conservación:</b> los datos de contacto se anonimizan
            transcurridos los meses configurados por el restaurante desde tu
            última reserva.
          </p>
          <p>
            <b>Destinatarios:</b> no se ceden datos a terceros salvo obligación
            legal. Proveedor de alojamiento: [indicar].
          </p>
          <p>
            <b>Derechos:</b> acceso, rectificación, supresión, oposición,
            limitación y portabilidad escribiendo a [correo]. Puedes reclamar
            ante la Agencia Española de Protección de Datos (aepd.es).
          </p>
        </div>
      </PublicLayout>
    )
  },
})
