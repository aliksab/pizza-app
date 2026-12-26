import QR from 'qrcode'
export async function GET() {
    return new Response(
        new Uint8Array(
            await QR.toBuffer(process.env.APP_URL!, { width: 1024 })
        ),
        { headers: { 'Content-Type': 'image/png' } }
    )
}
