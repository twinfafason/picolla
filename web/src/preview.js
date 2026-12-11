// Isolated design preview: no production gallery binding or credentials.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      const headers = {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'}
      if (request.method !== 'GET') return new Response(JSON.stringify({ok:false,message:'검토용 미리보기에서는 작품 등록과 메시지 전송을 받지 않습니다.'}), {status:403, headers})
      if (url.pathname === '/api/works') return new Response('[]', {headers})
      if (url.pathname === '/api/thanks') return new Response(JSON.stringify({count:0,notes:[]}), {headers})
      return new Response('{}', {status:404,headers})
    }
    const response = await env.ASSETS.fetch(request)
    if (!response.headers.get('content-type')?.includes('text/html')) return response
    return new HTMLRewriter().on('body', {
      element(element) {
        element.prepend('<aside style="padding:10px 18px;background:#3a3023;color:#f2ece1;font:13px/1.6 system-ui;text-align:center">검토용 미리보기 · 운영 사이트는 그대로입니다. 이곳에서는 갤러리 등록과 메시지 전송을 받지 않습니다.</aside>', {html:true})
      }
    }).transform(response)
  }
}
