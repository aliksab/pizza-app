import { prisma } from '@/prisma/prisma-client'
export async function GET(
    _: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params
    const photo = await prisma.photo.findUnique({ where: { id } })
    return photo
        ? new Response(new Uint8Array(photo.data), {
              headers: {
                  'Content-Type': 'image/webp',
                  'Cache-Control': 'public, max-age=86400, immutable'
              }
          })
        : new Response(null, { status: 404 })
}
