'use strict';
process.env.GARAGE_AUTOSTART_LOG = require('path').join(require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'garage-')), 'autostart.log');
// Garage Home on top of the Custom launcher: open it at power-on, and again when leaving an app falls back to the TV's own screens.
const assert = require('assert').strict;
const EventEmitter = require('events');
const http = require('http');
const auto = require('../service/garage-autostart.js');
const flush = async (n) => { for (let i = 0; i < (n || 6); i++) await new Promise(r => setImmediate(r)); };

// Runs start() with fake timers and a TV that reports "on"; returns the apps it opened.
async function powerOn(foregroundApp, on) {
  const realInterval = global.setInterval, realTimeout = global.setTimeout, realGet = http.get;
  const intervals = [], timeouts = [], opened = [];
  global.setInterval = fn => { intervals.push(fn); return {unref() {}}; };
  global.setTimeout = fn => { timeouts.push(fn); return 0; };
  http.get = (opts, cb) => {
    const res = new EventEmitter(), req = new EventEmitter(); req.destroy = () => {};
    process.nextTick(() => { cb(res); res.emit('data', JSON.stringify({device: {PowerState: 'on'}})); res.emit('end'); });
    return req;
  };
  try {
    auto.start(() => on, () => true, id => { opened.push(id); return Promise.resolve(); }, () => Promise.resolve(foregroundApp));
    intervals[0](); await flush();
    while (timeouts.length) { timeouts.shift()(); await flush(); }
  } finally { global.setInterval = realInterval; global.setTimeout = realTimeout; http.get = realGet; }
  return opened;
}

(async () => {
  // Power-on: retried while the TV's own screens are in front (up to 18 tries in 2.5 min), never over an app the viewer opened.
  assert.equal((await powerOn('org.tizen.tv-viewer', true)).length, 18);
  assert.equal((await powerOn('3201907018807.Netflix', true)).length, 1);
  // Garage Home in front: watched, not opened again.
  assert.equal((await powerOn('GarageHome.launcher', true)).length, 1);
  // Nothing at all unless the Custom launcher is on with Garage Home.
  assert.equal((await powerOn('org.tizen.tv-viewer', false)).length, 0);

  // Leaving an app that falls back to Samsung's Home: Garage Home opens and Samsung's Home is closed behind it.
  const cmds = [], launched = [];
  let fg = 'MCmYXNxgcu.DisneyPlus';
  const execute = cmd => {
    cmds.push(cmd);
    if (/current_fullscreen_appid/.test(cmd)) return Promise.resolve({stdout: 'memory/appfw/current_fullscreen_appid, value = ' + fg + ' (string)\n'});
    return Promise.resolve({exit_code: 0});
  };
  const realInterval = global.setInterval; let tick;
  global.setInterval = fn => { tick = fn; return {unref() {}}; };
  auto.watchExits(() => true, () => true, id => { launched.push(id); return Promise.resolve(); }, execute);
  global.setInterval = realInterval;
  tick(); await flush();
  fg = 'com.samsung.tv.csfs';
  tick(); await flush();
  assert.deepEqual(launched, ['GarageHome.launcher']);
  assert.equal((cmds.filter(c => /app_launcher -k com\.samsung\.tv\.csfs/.test(c))[0].match(/app_launcher -k/g) || []).length, 5);

  // homeGuard never throws, even without root.
  await auto.homeGuard(() => Promise.reject(new Error('agent gone')));
  const logged = require('fs').readFileSync(process.env.GARAGE_AUTOSTART_LOG, 'utf8');
  assert.match(logged, /service start/); assert.match(logged, /chosen by the viewer: leave it/); assert.match(logged, /the TV's own screen/);
  console.log('PASS garage autostart: power-on retries only over the TV\'s own screens, off unless the Custom launcher is Garage Home, leaving an app returns to it');
})().catch(e => { console.error(e); process.exitCode = 1; });
