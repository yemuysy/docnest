const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const assert = require('node:assert/strict');
const src = (f) => readFileSync('ui/' + f, 'utf8');
const messages = runInNewContext(src('messages.js') + '\nmessages');
for (const [id, pair] of Object.entries(messages)) {
  assert.equal(pair.length, 2, id);
  assert.ok(
    pair.every((s) => s.trim()),
    id,
  );
  const slots = (s) => (s.match(/\{[a-z]+\}/gi) || []).sort();
  assert.deepEqual(slots(pair[0]), slots(pair[1]), id);
}
for (const m of (src('index.html') + src('app.js') + src('models.js')).matchAll(/(?:data-t="|[^\w]t\(['\"])(\w+)/g)) {
  assert.ok(messages[m[1]], m[1]);
}
for (const match of src('preferences.js').matchAll(/data-pref="(\w+)"/g))
  assert.ok(messages[match[1]], match[1]);
for (const match of src('models.js').matchAll(/confirmAction\('([a-zA-Z]+)', '([a-zA-Z]+)', '([a-zA-Z]+)'/g))
  for (const key of match.slice(1)) assert.ok(messages[key], key);
for (const key of ['legacyCatalog', 'catalogError', 'network', 'missing', 'openError', 'exists', 'mismatch',
  'promptError', 'generation', 'timeout', 'cancelled', 'preset', 'badModel', 'busy', 'config', 'engine',
  'downloading', 'testing', 'hashing', 'noMatchingModels', 'noModels'])
  assert.ok(messages[key], key);
console.log(Object.keys(messages).length, 'EN + zh-CN');
