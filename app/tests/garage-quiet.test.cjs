'use strict';
// Garage Home opens Vetro's TV page with action=start-service only to start the service: the page stays hidden and closes.
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const script = /<script data-garage>\s*([\s\S]*?)<\/script>/.exec(html)[1];

function run(data) {
  const out = {launched: [], exits: 0, timers: []};
  const root = {className: ''};
  vm.runInNewContext(script, {
    document: {documentElement: root},
    setTimeout: (f, ms) => out.timers.push({f, ms}),
    tizen: {application: {
      launch: id => out.launched.push(id),
      getCurrentApplication: () => ({getRequestedAppControl: () => ({appControl: {data}}), exit: () => out.exits++})
    }}
  });
  out.timers.forEach(t => t.f());
  out.cls = root.className;
  return out;
}
const quiet = run([{key: 'action', value: ['start-service']}]);
assert.match(quiet.cls, /garage-quiet/); assert.deepEqual(quiet.launched, ['vetrotvapp.svc', 'GarageHome.launcher']); assert.equal(quiet.exits, 1);
assert.deepEqual(quiet.timers.map(t => t.ms), [1200, 1600], 'Garage Home is opened again before the page closes');
const normal = run([]);
assert.equal(normal.cls, ''); assert.equal(normal.launched.length, 0); assert.equal(normal.exits, 0);
console.log('PASS garage quiet start: start-service opens hidden, starts the service, reopens Garage Home and closes; a normal open is untouched');
