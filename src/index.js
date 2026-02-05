export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const hmacPrivateKey = "yoursecretkey";
    const debug=true;

    if (url.pathname === '/requestInfo') {
      // Define your HMAC private key      
      // Get relevant request data
      const userAgent = request.headers.get('User-Agent') || '';
      
      // Get host and requestUri from query parameters if provided, otherwise use defaults
      const host = url.searchParams.get('host');
      const requestUri = url.searchParams.get('uri');
      const requestTime = Math.floor(Date.now() / 1000);
      
      // Create the string to sign
      const requestToSign = `${userAgent}:${host}:${requestUri}:${requestTime}`;
      
      // Generate HMAC signature
      const encoder = new TextEncoder();
      const keyData = encoder.encode(hmacPrivateKey);
      const messageData = encoder.encode(requestToSign);
      
      // Generate the signature using SubtleCrypto
      const signature = await crypto.subtle.importKey(
        'raw', 
        keyData,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      ).then(key => {
        return crypto.subtle.sign(
          'HMAC',
          key,
          messageData
        );
      }).then(sig => {
        // Convert the signature to base64
        return btoa(String.fromCharCode.apply(null, new Uint8Array(sig)));
      });
      
      const ip = request.headers.get('CF-Connecting-IP')
      let truncatedIp = ip;
      if (ip.includes('.')) {  // IPv4
        truncatedIp = ip.split('.').slice(0, 3).join('.') + '.0';
      } else if (ip.includes(':')) {  // IPv6
        truncatedIp = ip.split(':').slice(0, 3).join(':') + '::';
      }
    

      const requestInfo = {
        url: request.url,
        method: request.method,
        headers: Object.fromEntries(request.headers),
        asn: request.cf.asOrganization,
        ip: ip,
        truncatedIp: truncatedIp,
        botCat: request.cf.verifiedBotCategory,
        timestamp: new Date().toISOString(),
        hmac_signature: signature,
        hmac_timestamp: requestTime,
        hmac_request_data: requestToSign,
        signed_host: host,
        signed_uri: requestUri
      };

      

      return new Response(JSON.stringify(requestInfo, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }
    
     // do the proxy to GA if it's a measurement request
    if (url.pathname === '/gap') {
      
      const targetUrl = new URL('https://www.google-analytics.com/g/collect');

      
      // Check for query params first, otherwise use POST body
      let searchParams;
      if (url.search) {
        searchParams = new URLSearchParams(url.search);
      } else {
        const postData = await request.json(); // Parse the JSON body
        searchParams = new URLSearchParams(); // Initialize URLSearchParams
        // Populate searchParams from the parsed JSON object
        for (const key in postData) {
          if (Object.hasOwnProperty.call(postData, key)) {
            searchParams.append(key, postData[key]);
          }
        }
      }
      
      // Extract hmac and timestamp directly from ep.hmac and ep.timestamp params
      let hmac = searchParams.get('ep.hmac');
      let timestamp = searchParams.get('ep.timestamp');
      let uri = searchParams.get('ep.uri');
      let host = searchParams.get('ep.host');
      let epDebugInfo;
      
      if (!hmac || !timestamp) {
        // Try the old method of extracting from JSON ep parameter as fallback
        const epParam = searchParams.get('ep');
        if (epParam) {
          try {
            const epData = JSON.parse(decodeURIComponent(epParam));
            hmac = epData.hmac;
            timestamp = epData.timestamp;
            
            if (debug) {
              epDebugInfo = {
                extractedData: epData,
                extractedHmac: hmac,
                extractedTimestamp: timestamp
              };
            }
            
            // Remove hmac and timestamp from ep
            delete epData.hmac;
            delete epData.timestamp;
            delete epData.host;
            delete epData.uri;

            // Add traffic_type parameter
            epData.traffic_type = 'ga4zero';
            
            // Update ep parameter without hmac/timestamp
            searchParams.set('ep', encodeURIComponent(JSON.stringify(epData)));
          } catch (e) {
            // Handle JSON parsing error
          }
        }
      } else {
        // Handle the new format where ep.hmac and ep.timestamp are separate parameters
        if (debug) {
          epDebugInfo = {
            extractedHmac: hmac,
            extractedTimestamp: timestamp
          };
        }
        
        // Remove ep.hmac and ep.timestamp from the URL parameters
        searchParams.delete('ep.hmac');
        searchParams.delete('ep.timestamp');
        searchParams.delete('ep.uri');
        searchParams.delete('ep.host');
        // Add traffic_type parameter
        // Check if there's an existing ep parameter to modify
        const epParam = searchParams.get('ep');
        if (epParam) {
          try {
            const epData = JSON.parse(decodeURIComponent(epParam));
            epData.traffic_type = 'ga4zero';
            searchParams.set('ep', encodeURIComponent(JSON.stringify(epData)));
          } catch {
            // If parsing fails, create a new ep parameter
            searchParams.set('ep', encodeURIComponent(JSON.stringify({traffic_type: 'ga4zero'})));
          }
        } else {
          // No existing ep parameter, create a new one
          searchParams.set('ep', encodeURIComponent(JSON.stringify({traffic_type: 'ga4zero'})));
        }
      }
      
      if (!hmac || !timestamp) {
        if (debug) {
          return new Response(JSON.stringify({
            error: 'Missing hmac or timestamp parameters',
            query: url.search
          }, null, 2), {
            status: 400,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*'
            }
          });
        } else {
          return new Response('Invalid request format', { status: 400 });
        }
      }
      
      // Update the URL search with modified parameters
      targetUrl.search = searchParams.toString();
      
      // Create a new request preserving method, headers, and body
      const proxyRequest = new Request(targetUrl, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        redirect: 'manual'
      });
      
      const requestDebugInfo = debug ? {
        targetUrl: targetUrl.toString(),
        originalUrl: request.url
      } : null;

      // Verify time window (request time shouldn't be off by > 5 minutes)
      const currentTime = Math.floor(Date.now() / 1000);
      if (Math.abs(currentTime - timestamp) > 300) {
        if (debug) {
          return new Response(JSON.stringify({
            error: 'Time window exceeded',
            currentTime: currentTime,
            requestTime: timestamp,
            difference: Math.abs(currentTime - timestamp),
            epDebugInfo: epDebugInfo,
            requestDebugInfo: requestDebugInfo
          }, null, 2), {
            status: 403,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*'
            }
          });
        }
        return new Response('Invalid request: Time window exceeded', { status: 403 });
      }

      // Validate HMAC
      const userAgent = request.headers.get('User-Agent') || '';
      
      const requestToValidate = `${userAgent}:${host}:${uri}:${timestamp}`;
      
      console.log('requestToValidate;', requestToValidate);
      // Create HMAC using SubtleCrypto
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(hmacPrivateKey),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      
      const signature = await crypto.subtle.sign(
        'HMAC',
        key,
        encoder.encode(requestToValidate)
      );
      
      const hmacSig = btoa(String.fromCharCode(...new Uint8Array(signature)));
      
      if (hmacSig !== hmac) {
        if (debug) {
          const debugInfo = {
            error: 'HMAC Verification Failed',
            generatedHmac: hmacSig,
            receivedHmac: hmac || 'undefined',
            requestToValidate: requestToValidate,
            epDebugInfo: epDebugInfo,
            requestDebugInfo: requestDebugInfo
          };
          
          return new Response(JSON.stringify(debugInfo, null, 2), { 
            status: 403,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*'
            }
          });      
        } else {
          return new Response('Invalid request', { status: 403 });      
        }
      }

      // Perform the fetch to Google Analytics endpoint
      const response = await fetch(proxyRequest);

      // Return response directly, optionally tweaking headers as needed
      return new Response(response.body, {
        status: response.status,
        headers: response.headers
      });
    }
    
    // Handle requests for assets (not necessary with the ASSETS set in wrangler.toml)
    //if (url.pathname.startsWith('/public/')) {
     // return env.ASSETS.fetch(request);
    //
    // Default response for any other routes
    return new Response('nothing here', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain'
      }
    });
  
  }
}
