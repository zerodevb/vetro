'use strict';
// Garage Home: which requests skip Vetro's sign-in (garage-access.js).
const assert = require('assert').strict;
const access = require('../service/garage-access.js');

function call(method, url, opts) {
  opts = opts || {};
  const req = {method, url, socket: {remoteAddress: opts.ip || '127.0.0.1'}, headers: Object.assign({host: '127.0.0.1:8099'}, opts.headers || {})};
  const res = {headers: {}, code: null, body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, writeHead(c, h) { this.code = c; Object.assign(this.headers, h || {}); }, end(b) { this.body = b || ''; }};
  return {who: access.decide(req, res, url), res};
}
const tv = {headers: {origin: 'null'}};

// The Garage apps on the TV: their routes pass, with the opaque origin allowed; the preflight is answered here.
for (const [m, u] of [['POST', '/control'], ['GET', '/tv-settings'], ['POST', '/apps/launch'], ['GET', '/monitor'], ['POST', '/components/action'], ['GET', '/garage/inbox'], ['GET', '/proxy']]) {
  const r = call(m, u, tv);
  assert.equal(r.who, 'tv', m + ' ' + u);
  assert.equal(r.res.headers['access-control-allow-origin'], 'null');
}
const pre = call('OPTIONS', '/control', {headers: {origin: 'null', 'access-control-request-method': 'POST'}});
assert.equal(pre.who, 'tv'); assert.equal(pre.res.code, 204);
assert.equal(call('GET', '/control', tv).who, null, 'only the methods Garage Home uses');
assert.equal(call('GET', '/monitor', {headers: {}}).who, 'tv', 'no Origin from the TV counts too');

// Not the TV app: Vetro's sign-in decides.
assert.equal(call('POST', '/exec', tv).who, null, 'root commands are never let through');
assert.equal(call('POST', '/control', {ip: '192.168.1.20'}).who, null, 'the LAN pairs');
assert.equal(call('POST', '/control', {headers: {origin: 'http://evil.example'}}).who, null, 'a web page in the TV browser');
assert.equal(call('POST', '/control', {headers: {origin: 'null', host: 'evil.example:8099'}}).who, null, 'a rebound host name');

// The phone playlist page: open to the network, at most 10 posts a minute.
assert.equal(call('GET', '/garage/setup', {ip: '192.168.1.30'}).who, 'phone');
access._reset();
for (let i = 0; i < 10; i++) assert.equal(call('POST', '/garage/inbox', {ip: '192.168.1.30'}).who, 'phone');
const limited = call('POST', '/garage/inbox', {ip: '192.168.1.30'});
assert.equal(limited.who, 'limited'); assert.equal(limited.res.code, 429);
assert.equal(call('GET', '/garage/inbox', {ip: '192.168.1.30'}).who, null, 'collecting a playlist is for the TV app only');
console.log('PASS garage access: Garage apps on the TV reach their routes, /exec never, LAN and web pages still pair, phone page rate-limited');
