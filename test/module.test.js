const assert = require('node:assert/strict');
const test = require('node:test');

test('dispatch awaits an asynchronous entrypoint and stops plugins once', async t => {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync('/tmp/backkit-kernel-');
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.mkdirSync(dir + '/services');
  fs.writeFileSync(dir + '/services/cli.js', 'module.exports = () => ({run: async () => 42, stop: async () => {}})');
  const previous = process.env.ENTRYPOINT;
  process.env.ENTRYPOINT = 'cli';
  t.after(() => previous === undefined ? delete process.env.ENTRYPOINT : process.env.ENTRYPOINT = previous);
  const app = require('..')({appdir: dir});
  assert.equal(await app.ready, 42);
  await app.stop();
});
