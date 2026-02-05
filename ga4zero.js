// Constants and configuration
const salt = 'NaCl'; // this could be anything, but it's not high security at all since it's saved client-side
const domain = window.location.hostname; // Get the hostname of the current page
const userAgent = navigator.userAgent;
const GID = document.currentScript.dataset.gid;

// Utility functions
function createSessionId(salt, domain, ip, userAgent) {
    var str = salt + domain + ip + userAgent;
     
    // FNV-1a hash initialization -- FNV is good here since it's fast and doesn't require external Crytpo lib like SHA256 would
    var hash = 2166136261;
    var i, charCode;

    for (i = 0; i < str.length; i++) {
        charCode = str.charCodeAt(i);
        hash ^= charCode;
        // FNV-1a: multiply hash by FNV prime (2^24 + 2^8 + 0x93)
        // Using shifts/adds for efficiency and ES5-compatibility 
        hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    }

    hash = hash >>> 0;
    var hashStr = String(hash);
    // Pad to 10 digits (leading zeros if needed)

    return ('0000000000' + hashStr).slice(-10);
}

function getMidnightTodayUnixTime() {
    var now = new Date();
    var midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    // Convert to Unix time in seconds
    return Math.floor(midnight.getTime() / 1000);
}

// Main initialization
(async () => {
    try {
        const midnightTimestamp = getMidnightTodayUnixTime();

        // Validate required variables
        if (!GID) throw new Error('GID is not defined');
        if (!salt) throw new Error('salt is not defined');
        if (!domain) throw new Error('domain is not defined');
        if (!userAgent) throw new Error('userAgent is not defined');
        if (!midnightTimestamp) throw new Error('midnightTimestamp is not defined');

        // Get current location information
        const currentHost = window.location.hostname;
        const currentUri = window.location.pathname + window.location.search;

        // Fetch request information with HMAC signature
        const response = await fetch(`https://ga4z.ga4zero.com/requestInfo?host=${encodeURIComponent(currentHost)}&uri=${encodeURIComponent(currentUri)}`);
        const responseData = await response.json();

        // Extract IP data and HMAC information
        const ipData = {
            ip: responseData.ip,
            truncatedIp: responseData.truncatedIp,
            asn: responseData.asn,
            botCat: responseData.botCat
        };

        // Store HMAC signature for later use
        const hmacSignature = responseData.hmac_signature;
        const hmacTimestamp = responseData.hmac_timestamp;

        const sessionId = createSessionId(salt, domain, ipData.ip, userAgent);
        const client_id = sessionId + "." + midnightTimestamp;
        
        console.log("domain:" + domain + " ip: " + ipData.ip + " ua: " + userAgent + 
          " hmac:" + hmacSignature + " timestamp:" + hmacTimestamp);

        // Initialize GA4MP
        window.ga4track = ga4mp(GID, { 
            client_id: client_id,
            endpoint: `https://ga4z.ga4zero.com/gap`,
            user_ip_address: ipData.truncatedIp,
            debug: true,
            non_personalized_ads: true
        });

        // First, import the BotD library
        const botdPromise = import('https://ga4zero.com/botd.js').then((Botd) => Botd.load());

        // Using async/await to properly sequence the operations
        try {
            // Wait for bot detection to complete
            const botd = await botdPromise;
            const botResult = await botd.detect();
            
            console.log(botResult);
            
            // Now that we have the bot result, we can use it with GA4
            ga4track.setEventsParameter('bot_detected', botResult.bot);
            ga4track.setEventsParameter('bot_kind', botResult.bot ? botResult.botKind : 'human');                
        } catch (error) {
            console.error('Error during bot detection:', error);
        }
        // set fake events with the hmac info
        ga4track.setEventsParameter('hmac', hmacSignature);
        ga4track.setEventsParameter('timestamp', hmacTimestamp);            
        ga4track.setEventsParameter('network', ipData.asn);
        ga4track.setEventsParameter('bot_category', ipData.botCat);
        ga4track.setEventsParameter('uri', currentUri);
        ga4track.setEventsParameter('host', currentHost);
        ga4track.trackEvent('page_view', {});
    } catch (err) {
        console.error('Error initializing GA4MP:', err);
    }
})(); 