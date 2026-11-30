import { createFileRoute } from '@tanstack/react-router'
import { getDb } from '#/server/db/client'
import { currentUser } from '#/server/auth'
import { readStoredFile } from '#/server/files'

/** Descarga autenticada de adjuntos por su huella SHA-256 (`?thumb=1` para la miniatura). */
export const Route = createFileRoute('/api/files/$sha')({
  server: {
    handlers: {
      GET: ({ params, request }) => {
        if (!currentUser())
          return new Response('No autorizado', { status: 401 })
        if (!/^[a-f0-9]{64}$/.test(params.sha))
          return new Response('No encontrado', { status: 404 })
        const thumb = new URL(request.url).searchParams.get('thumb') === '1'
        const f = readStoredFile(getDb(), params.sha, thumb)
        if (!f) return new Response('No encontrado', { status: 404 })
        return new Response(new Uint8Array(f.bytes), {
          headers: {
            'Content-Type': f.mime,
            'Content-Disposition': `inline; filename="${encodeURIComponent(f.name)}"`,
            'Cache-Control': 'private, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      },
    },
  },
})
