export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/chat") {
      const corsHeaders = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization"
      };

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
          status: 405,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      if (!env.ZHIPU_API_KEY) {
        return new Response(JSON.stringify({
          error: "Missing ZHIPU_API_KEY in Cloudflare Pages environment variables"
        }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      try {
        const body = await request.text();

        const upstream = await fetch(
          "https://open.bigmodel.cn/api/paas/v4/chat/completions",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": "Bearer " + env.ZHIPU_API_KEY
            },
            body: body
          }
        );

        const text = await upstream.text();

        return new Response(text, {
          status: upstream.status,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
          }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
    }

    // PubChem PUG REST 同源代理：仅允许转发到 PubChem 的 /rest/pug/ 路径，
    // 用于浏览器直连 PubChem 失败（CORS/网络）时兜底，避免开放代理。
    if (url.pathname === "/api/pubchem") {
      const target = url.searchParams.get("url") || "";
      const allowed = /^https:\/\/pubchem\.ncbi\.nlm\.nih\.gov\/rest\/pug\/[A-Za-z0-9\-_.~%()\[\]+,;:@!$&'*=\/]+$/.test(target);
      if (!allowed) {
        return new Response(JSON.stringify({ error: "Invalid PubChem URL" }), {
          status: 400,
          headers: { "Content-Type": "application/json" }
        });
      }
      try {
        const upstream = await fetch(target, { headers: { "Accept": "application/json" } });
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": upstream.ok ? "public, max-age=86400" : "no-store"
          }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 502,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    // NCI/CADD CACTUS Chemical Identifier Resolver 同源代理：PubChem 备用源，
    // 仅允许转发到 cactus.nci.nih.gov 的 /chemical/structure/ 路径，避免开放代理。
    if (url.pathname === "/api/cactus") {
      const target = url.searchParams.get("url") || "";
      const allowed = /^https:\/\/cactus\.nci\.nih\.gov\/chemical\/structure\/[A-Za-z0-9\-_.~%()'\*+,;:@!$&=\/]+$/.test(target);
      if (!allowed) {
        return new Response(JSON.stringify({ error: "Invalid CACTUS URL" }), {
          status: 400,
          headers: { "Content-Type": "application/json" }
        });
      }
      try {
        const upstream = await fetch(target, { headers: { "Accept": "text/plain" } });
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: {
            "Content-Type": "text/plain; charset=UTF-8",
            "Cache-Control": upstream.ok ? "public, max-age=86400" : "no-store"
          }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 502,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    // 其他请求交给 Pages 静态资源
    return env.ASSETS.fetch(request);
  }
};