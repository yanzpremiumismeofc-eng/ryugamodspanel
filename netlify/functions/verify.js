// Netlify Serverless Proxy: /api/verify/<app_slug>
// Sembunyikan apikey Supabase dari aplikasi client.
// Wajib set Environment Variables di Netlify:
//   SUPABASE_URL      = URL project Supabase
//   SUPABASE_ANON_KEY = Publishable / Anon key Supabase (BUKAN service_role)

exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({
        valid: false,
        code: "METHOD_NOT_ALLOWED",
        message: "Gunakan metode POST."
      })
    };
  }

  const supaUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const supaKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  if (!supaUrl || !supaKey) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        valid: false,
        code: "SERVER_MISCONFIGURED",
        message: "SUPABASE_URL / SUPABASE_ANON_KEY belum diset di Netlify Environment Variables."
      })
    };
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const appSlug = String(
      event.queryStringParameters?.app || body.app || body.app_slug || ""
    ).trim().toLowerCase();
    const licenseKey = String(body.key || body.license_key || "").trim();
    const hwid = body.hwid ? String(body.hwid).trim() : null;

    if (!appSlug || !licenseKey) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({
          valid: false,
          code: "INVALID_INPUT",
          message: "Parameter app dan key wajib diisi."
        })
      };
    }

    const res = await fetch(`${supaUrl}/rest/v1/rpc/verify_app_license`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: supaKey
      },
      body: JSON.stringify({
        p_app_slug: appSlug,
        p_license_key: licenseKey,
        p_hwid: hwid
      })
    });

    const data = await res.json();
    return {
      statusCode: res.ok ? 200 : res.status,
      headers,
      body: JSON.stringify(data)
    };
  } catch {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        valid: false,
        code: "SERVER_ERROR",
        message: "Terjadi gangguan pada endpoint verifikasi."
      })
    };
  }
};
