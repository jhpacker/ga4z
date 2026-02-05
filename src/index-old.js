export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const debug = url.searchParams.get('debug') === 'true';

    // Return request information if path matches '/requestInfo'
    if (url.pathname === '/requestInfo') {
      const requestInfo = {
        url: request.url,
        method: request.method,
        headers: Object.fromEntries(request.headers),
        cf: request.cf,
        ip: request.headers.get('CF-Connecting-IP'),
        userAgent: request.headers.get('User-Agent'),
        timestamp: new Date().toISOString()
      };

      return new Response(JSON.stringify(requestInfo, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }
 
//    if (url.pathname.startsWith('/botd.esm.min.js')) {
//	    return env.ASSETS.fetch(request)
//    }

//    if (url.pathname.startsWith('/botd.esm.js')) {
//	    return env.ASSETS.fetch(request)
//    }
   // static assets
    if (url.pathname.startsWith('/ga4mp.min.js')) {
      return env.ASSETS.fetch(request)
    }
    
 
      // do the proxy to GA if it's a measurement request
    // Check if path matches '/gap'
    if (url.pathname === '/gap') {
      
      // only send it to the EU just for extra safety
      const targetUrl = new URL('https://region1.google-analytics.com/g/collect');

      // Append original request's query parameters
      targetUrl.search = url.search;

      // Create a new request preserving method, headers, and body
      const proxyRequest = new Request(targetUrl, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        redirect: 'manual'
      });
    
      // Perform the fetch to Google Analytics endpoint
      const response = await fetch(proxyRequest);

      // Return response directly, optionally tweaking headers as needed
      return new Response(response.body, {
        status: response.status,
        headers: response.headers
      });
    }

    const ip = request.headers.get('CF-Connecting-IP')

    // Skip KV cache if in debug mode
    let ipData;
    if (!debug) {
      ipData = await env.IPINFO_CACHE.get(ip, { type: 'json' })
    }

    if (!ipData) {
      const IPINFO_TOKEN = env.IPINFO_TOKEN
      const ipinfoResp = await fetch(`https://ipinfo.io/${ip}/json?token=${IPINFO_TOKEN}`)
      
      if (!ipinfoResp.ok) {
        return new Response(JSON.stringify({
          error: 'IPInfo API Error',
          ip: ip,
          ipinfoResponse: await ipinfoResp.clone().text()
        }), { status: 502 });
      }

      const ipinfo = await ipinfoResp.json()

      ipData = {
        ip: ip,
        tld: ipinfo.hostname ? ipinfo.hostname.split('.').slice(-2).join('.') : 'unknown',
        organization: ipinfo.org ? ipinfo.org.replace(/^AS\d+\s+/, '') : 'unknown',
        debug: debug
        // ASN information
        // asn: {
        //   asn: ipinfo.asn?.asn || 'unknown',
        //   name: ipinfo.asn?.name || 'unknown',
        //   domain: ipinfo.asn?.domain || 'unknown'
        // },
        // Privacy information
        // privacy: ipinfo.privacy || {}
      }

      // Only cache if not in debug mode
      if (!debug) {
        await env.IPINFO_CACHE.put(ip, JSON.stringify(ipData), { expirationTtl: 86400 })
      }
    }

    // Respond with cached or fetched data
    return new Response(JSON.stringify(ipData), {
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*' // optional, for client-side scripts
      }
    })
  }
}
