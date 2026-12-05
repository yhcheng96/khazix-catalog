const UPSTREAM = 'https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse';
const ALLOWED_ORIGINS = new Set([
  'https://yhcheng96.github.io',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
]);

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Api-Key, X-Api-Resource-Id',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonError(status, message, origin) {
  return new Response(JSON.stringify({message}), {
    status,
    headers: {'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(origin)},
  });
}

export default {
  async fetch(request) {
    const requestOrigin = request.headers.get('Origin');
    if (requestOrigin && !ALLOWED_ORIGINS.has(requestOrigin)) {
      return jsonError(403, 'Origin is not allowed.', requestOrigin);
    }
    const origin = requestOrigin || '';
    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers: corsHeaders(origin)});
    }
    if (request.method !== 'POST') {
      return jsonError(405, 'Method not allowed.', origin);
    }
    const apiKey = request.headers.get('X-Api-Key');
    if (!apiKey) return jsonError(401, 'Missing X-Api-Key.', origin);
    const length = Number(request.headers.get('Content-Length') || 0);
    if (length > 200000) return jsonError(413, 'Request body is too large.', origin);

    try {
      const body = await request.arrayBuffer();
      if (body.byteLength > 200000) return jsonError(413, 'Request body is too large.', origin);
      const upstream = await fetch(UPSTREAM, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': apiKey,
          'X-Api-Resource-Id': 'seed-tts-2.0',
        },
        body,
      });
      const headers = corsHeaders(origin);
      headers['Content-Type'] = upstream.headers.get('Content-Type') || 'text/event-stream; charset=utf-8';
      headers['Cache-Control'] = 'no-store';
      for (const name of ['X-Tt-Logid', 'X-Api-Status-Code', 'X-Api-Message']) {
        const value = upstream.headers.get(name);
        if (value) headers[name] = value;
      }
      return new Response(upstream.body, {status: upstream.status, headers});
    } catch {
      return jsonError(502, 'Unable to reach Doubao speech service.', origin);
    }
  },
};
