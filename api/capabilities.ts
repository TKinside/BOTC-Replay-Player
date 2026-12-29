export async function GET(): Promise<Response> {
  return Response.json(
    {
      available: false,
      auth: false,
      sync: false,
      social: false,
      media: false,
      scriptMaker: false,
      registrationMode: 'closed',
      cosBackupConfigured: false,
      cosMediaConfigured: false,
      maintenance: null,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=300',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  )
}
