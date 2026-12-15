'use strict';

// Local addition for Garage Home, on top of Vetro's Custom launcher. With the Custom launcher set to Garage Home,
// Vetro already puts it on the Home key, closes Samsung's Home behind it and switches Autorun Smart Hub off. This
// adds the two things the Custom launcher does not do:
//  - open Garage Home once the TV is on: after a cold boot and when it wakes from standby;
//  - open it again when leaving an app drops the TV back to Live TV or Samsung's Home.
// Nothing here runs unless the Custom launcher is on and set to Garage Home (isOn), so switching the Custom launcher
// off in Vetro also switches this off.
// The TV reports its power state ("on" / "standby") on its own local API at 127.0.0.1:8001/api/v2/.

var http = require('http');

var APP_ID = 'GarageHome.launcher';
var POLL_MS = 1000;   // a tiny local request; notices a wake within a second
var GIVE_UP_MS = 3 * 60000;
var CHECK_AFTER_MS = 6000, MAX_TRIES = 3, RETRY_WINDOW_MS = 90000;

// Samsung's Home is started again when leaving an app falls back to it; once Garage Home is up, close it behind us
// the way Vetro's launcher guard does (0.15, 0.45, 0.9, 1.6 and 2.8 s), since its start is slow.
var SAMSUNG_HOME = 'com.samsung.tv.csfs';
var HOME_GUARD = '( sleep 0.15; app_launcher -k ' + SAMSUNG_HOME + '; sleep 0.3; app_launcher -k ' + SAMSUNG_HOME +
    '; sleep 0.45; app_launcher -k ' + SAMSUNG_HOME + '; sleep 0.7; app_launcher -k ' + SAMSUNG_HOME +
    '; sleep 1.2; app_launcher -k ' + SAMSUNG_HOME + ' ) >/dev/null 2>&1 &';
function homeGuard(execute) { return execute(HOME_GUARD, 5000).catch(function () {}); }

// The TV's own screens: what it shows when nothing the viewer chose is in front.
var TV_SIDE = /^(org\.tizen\.tv-viewer|com\.samsung\.tv\.csfs)$/;
var NOT_AN_APP = /^(org\.tizen\.tv-viewer|com\.samsung\.tv\.csfs|com\.samsung\.tv\.coba\.|com\.samsung\.tv\.home\.|org\.tizen\.menu|vetrotvapp|com\.samsung\.tv\.(screeneffectorapp|multiscreen|quickpanel)|org\.tizen\.(hbbtv|welcome-mode))/;

function powerState(cb) {
    var req = http.get({host: '127.0.0.1', port: 8001, path: '/api/v2/', timeout: 3000}, function (res) {
        var body = '';
        res.on('data', function (c) { body += c; });
        res.on('end', function () {
            try { cb(String(JSON.parse(body).device.PowerState || '').toLowerCase()); } catch (e) { cb(null); }
        });
    });
    req.on('timeout', function () { req.destroy(); });
    req.on('error', function () { cb(null); });
}

// isOn(): the Custom launcher is on with Garage Home. agentReady(): root can launch apps (and the boot has settled
// enough for Vetro to share the root agent). launch(appId): a promise. foreground(): promise of the app id in front.
// execute(cmd, ms): a root command.
function start(isOn, agentReady, launch, foreground, execute) {
    // The TV's own startup (Live TV, Samsung Home) can come up after us, so look again a few seconds later and try
    // again a couple of times, but only while the TV's own screens are in front: an app the viewer opened is left alone.
    function attempt(tries, since) {
        launch(APP_ID).catch(function () {}).then(function () {
            if (!foreground || tries >= MAX_TRIES) return;
            setTimeout(function () {
                if (Date.now() - since > RETRY_WINDOW_MS || !isOn()) return;
                foreground().then(function (id) { if (id && id.indexOf(APP_ID) < 0 && NOT_AN_APP.test(id)) attempt(tries + 1, since); }, function () {});
            }, CHECK_AFTER_MS);
        });
    }
    var previous = null, pendingSince = Date.now();   // service start counts as a boot
    var lastTick = Date.now();
    var timer = setInterval(function () {
        // In standby the TV may freeze this service; a long gap between ticks means we just woke up.
        var now = Date.now(), resumed = now - lastTick > 5000;
        lastTick = now;
        powerState(function (state) {
            if (state === 'on' && (previous === 'standby' || resumed)) pendingSince = Date.now();
            if (state) previous = state;
            if (pendingSince === null) return;
            if (Date.now() - pendingSince > GIVE_UP_MS) { pendingSince = null; return; }
            if (state !== 'on' || !isOn() || !agentReady()) return;
            pendingSince = null;
            attempt(1, Date.now());
        });
    }, POLL_MS);
    if (timer.unref) timer.unref();
    if (execute) watchExits(isOn, agentReady, launch, execute);
    return timer;
}

// Leaving an app (Back/Exit) hands control to Live TV or Samsung's Home. When the app you were in was not Garage Home
// and the TV falls back to one of those, open Garage Home instead. Choosing Live TV or a source from Garage Home does
// not trigger this, because the previous app was Garage Home itself.
var EXIT_CMD = 'vconftool get memory/appfw/current_fullscreen_appid';
function watchExits(isOn, agentReady, launch, execute) {
    var prev = '', busy = false, lastLaunch = 0;
    var t = setInterval(function () {
        if (busy || !isOn() || !agentReady()) return;
        busy = true;
        execute(EXIT_CMD, 4000).then(function (r) {
            var m = /value = (\S+)/.exec(String(r && r.stdout || '')), full = m ? m[1] : '';
            if (full && full !== prev) {
                var left = prev && !NOT_AN_APP.test(prev) && prev.indexOf(APP_ID) < 0;
                if (left && TV_SIDE.test(full) && Date.now() - lastLaunch > 3000) {
                    lastLaunch = Date.now();
                    launch(APP_ID).catch(function () {}).then(function () { if (full === SAMSUNG_HOME) homeGuard(execute); });
                }
                prev = full;
            }
        }, function () {}).then(function () { busy = false; });
    }, POLL_MS);
    if (t.unref) t.unref();
}

module.exports = {APP_ID: APP_ID, start: start, powerState: powerState, watchExits: watchExits, homeGuard: homeGuard, HOME_GUARD: HOME_GUARD};
