// Trên Cloudflare Pages, /s/... phải đi qua Function này để tới được Worker
// (giống hệt pages/functions/api/[[path]].js) — nếu không, liên kết chia sẻ Facebook sẽ 404.
export const onRequest = ({ request, env }) => env.APP.fetch(request);