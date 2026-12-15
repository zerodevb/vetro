'use strict';

// Local addition for Garage Home: which requests skip Vetro's sign-in, decided before auth.gate.
//
// Vetro lets only its own TV page call it without a key. Garage Home and Garage Player are TV apps too (loopback,
// opaque "null" or no Origin), and they need a few more routes: remote keys, TV settings, launching apps, the
// running-apps list, closing an app, and the playlist inbox and proxy. Those routes are let through for apps on the
// TV itself, as in the Garage branch before Vetro 0.5, and nothing else is. Anything on the network still pairs.
// The phone page that sends a playlist (GET /garage/setup, POST /garage/inbox) stays open to the network: it can only
// queue a playlist under the 4-digit code the TV shows, at most 10 times a minute.

// method + path the Garage apps call. GET /status, /probe and /auth/pending are Vetro's own TV-page routes already.
var TV_APP_ROUTES = {
    'POST /control': true, 'GET /tv-settings': true, 'POST /tv-settings': true, 'POST /apps/launch': true,
    'GET /monitor': true, 'POST /components/action': true, 'GET /garage/inbox': true, 'GET /proxy': true
};
var PHONE_ROUTES = {'GET /garage/setup': true, 'POST /garage/inbox': true};

function isLoopback(req) {
    var a = req.socket ? req.socket.remoteAddress : '127.0.0.1';
    return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}
// An IP or localhost Host: a rebound host name on loopback never counts as the TV.
function hostOk(req) {
    var host = String((req.headers || {}).host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    return host === '' || host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^[0-9a-f:]+$/i.test(host);
}
function tvApp(req) {
    var o = (req.headers || {}).origin;
    return isLoopback(req) && hostOk(req) && (o === undefined || o === 'null');
}

var phoneHits = [];
function phoneAllowed(now) {
    phoneHits = phoneHits.filter(function (t) { return now - t < 60000; });
    if (phoneHits.length >= 10) return false;
    phoneHits.push(now);
    return true;
}

// Returns 'tv' (a Garage app on the TV), 'phone' (the playlist page), 'limited' (too many phone posts, already
// answered) or null (Vetro's sign-in decides). For a TV app it also answers the CORS preflight and allows the
// opaque origin, as the TV runtime may enforce CORS.
function decide(req, res, url) {
    var method = req.method === 'OPTIONS' ? String((req.headers || {})['access-control-request-method'] || '').toUpperCase() : req.method;
    var key = method + ' ' + url;
    if (TV_APP_ROUTES[key] && tvApp(req)) {
        if ((req.headers || {}).origin === 'null') { res.setHeader('Access-Control-Allow-Origin', 'null'); res.setHeader('Vary', 'Origin'); }
        if (req.method === 'OPTIONS') {
            res.writeHead(204, {'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Garage-App'});
            res.end();
        }
        return 'tv';
    }
    if (PHONE_ROUTES[key] && req.method !== 'OPTIONS') {
        if (req.method === 'POST' && !phoneAllowed(Date.now())) {
            res.writeHead(429, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
            res.end(JSON.stringify({ok: false, error: 'Too many tries; wait a minute'}) + '\n');
            return 'limited';
        }
        return 'phone';
    }
    return null;
}

module.exports = {decide: decide, tvApp: tvApp, hostOk: hostOk, TV_APP_ROUTES: TV_APP_ROUTES, _reset: function () { phoneHits = []; }};
