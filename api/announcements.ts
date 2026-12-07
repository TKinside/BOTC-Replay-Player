export async function GET(): Promise<Response> {
  return Response.json(
    {
      available: false,
      announcements: [],
      siteInfo: { icpBeian: null, mpsBeian: null, mpsBeianCode: null },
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
