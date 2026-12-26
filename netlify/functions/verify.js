const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/json'
};

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        valid: false,
        code: 'CONFIG_ERROR',
        message: 'SUPABASE_URL / SUPABASE_ANON_KEY belum diatur di Environment Variables Netlify.'
      })
    };
  }

  let app = '';
  let key = '';
  let hwid = null;

  try {
    if (event.httpMethod === 'POST') {
      const body = JSON.parse(event.body || '{}');
      app = String(body.app || body.slug || body.p_app_slug || '').trim();
      key = String(body.key || body.license_key || body.p_license_key || '').trim();
      hwid = body.hwid || body.p_hwid || null;
    } else if (event.httpMethod === 'GET') {
      const qs = event.queryStringParameters || {};
      app = String(qs.app || qs.slug || '').trim();
      key = String(qs.key || qs.license_key || '').trim();
      hwid = qs.hwid || null;
    } else {
      return {
        statusCode: 405,
        headers: CORS_HEADERS,
        body: JSON.stringify({ valid: false, code: 'METHOD_NOT_ALLOWED', message: 'Gunakan GET atau POST.' })
      };
    }
  } catch {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({ valid: false, code: 'BAD_JSON', message: 'Format JSON tidak valid.' })
    };
  }

  if (!key) {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({ valid: false, code: 'MISSING_KEY', message: 'Parameter key wajib diisi.' })
    };
  }

  const rpcName = app ? 'verify_app_license' : 'verify_license';
  const payload = app
    ? { p_app_slug: app, p_license_key: key, p_hwid: hwid ? String(hwid).trim() : null }
    : { p_license_key: key, p_hwid: hwid ? String(hwid).trim() : null };

  try {
    const resp = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${rpcName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify(payload)
    });

    const data = await resp.json();
    if (!resp.ok) {
      return {
        statusCode: resp.status,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          valid: false,
          code: 'RPC_ERROR',
          message: data?.message || 'Gagal memanggil verifikasi lisensi.'
        })
      };
    }

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify(data)
    };
  } catch (err) {
    return {
      statusCode: 502,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        valid: false,
        code: 'UPSTREAM_ERROR',
        message: err?.message || 'Tidak dapat menghubungi Supabase.'
      })
    };
  }
};
