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

test('consumer scaffold preserves an existing entrypoint without a services directory', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const {execFileSync} = require('node:child_process');
  const dir = fs.mkdtempSync('/tmp/backkit-bootstrap-');
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const index = path.join(dir, 'index.js');
  fs.writeFileSync(index, '// existing application entrypoint\n');
  execFileSync(process.execPath, ['configure.js'], {
    cwd: path.join(__dirname, '..'),
    env: {...process.env, INIT_CWD: dir, NO_INTERACTIVE: 'true', NO_AUTOCONF: ''}
  });
  assert.equal(fs.readFileSync(index, 'utf8'), '// existing application entrypoint\n');
  assert.equal(fs.existsSync(path.join(dir, 'services/.gitkeep')), true);
});
