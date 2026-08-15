const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

for (const file of ['index.html', 'admin.html', 'migrate.html']) {
  test(file + ' inline scripts parse as JavaScript', () => {
    const html = readFileSync(join(__dirname, '..', file), 'utf8');
    const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0, file + ' contains at least one inline script');
    for (const [index, match] of scripts.entries()) {
      assert.doesNotThrow(() => new vm.Script(match[1], { filename: file + ':script-' + index }));
    }
  });
}
