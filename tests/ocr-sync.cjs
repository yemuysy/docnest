'use strict';
// Exercise a sync with a synthetic AutoFlow checkout, without needing AutoFlow.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {execFileSync, spawnSync} = require('node:child_process');
const {digest, root, source, pin} = require('../scripts/ocr.cjs');

// A Git hook can export its own working tree, index or object directory.
for (const key of Object.keys(process.env)) {
  if (/^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/i.test(key))
    delete process.env[key];
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr checks-'));
const doc = path.join(temp, 'DocNest'), auto = path.join(temp, 'AutoFlow');
const git = (cwd, ...args) => execFileSync('git', args, {cwd, stdio: 'pipe'});
const commit = cwd => {
  git(cwd, 'add', '.');
  git(cwd, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgSign=false', 'commit', '-qm', 'fixture');
};
const read = (cwd, file) => fs.readFileSync(path.join(cwd, file), 'utf8');
const write = (cwd, file, text) => fs.writeFileSync(path.join(cwd, file), text);
const run = (file, ...args) => spawnSync(process.execPath, ['scripts/'+file+'.cjs', ...args],
  {cwd: doc, encoding:'utf8'});
const ok = result => assert.equal(result.status, 0, result.stderr);
const fail = (result, message) => {
  assert.equal(result.status, 1);
  assert.match(result.stderr, message);
  assert.match(result.stderr, /[\u4e00-\u9fff]/);
};
const sync = () => run('sync-ocr', '--sync', auto);
const compare = () => run('ocr', '--compare', auto);

try {
  for (const cwd of [doc, auto]) {
    for (const folder of ['src', 'docs', 'scripts'])
      fs.mkdirSync(path.join(cwd, folder), {recursive:true});
    git(cwd, 'init', '-q');
    write(cwd, '.gitattributes', '* text=auto eol=lf\n');
    write(cwd, 'tauri.conf.json', JSON.stringify({productName:path.basename(cwd)}));
    write(cwd, source, '// OCR\n');
    write(cwd, pin, digest(read(cwd, source)) + '\n');
    if (cwd === doc) {
      for (const file of ['scripts/ocr.cjs', 'scripts/sync-ocr.cjs'])
        write(cwd, file, read(root, file));
    }
    commit(cwd);
  }
  ok(run('ocr'));
  ok(compare());
  ok(sync());
  fail(run('sync-ocr', '--sync', doc), /Expected project/);
  write(doc, source, '// OCR\r\n');
  ok(compare());
  write(doc, source, '// New OCR\n');
  fail(sync(), /Review the OCR source/);
  ok(run('sync-ocr', '--record'));
  fail(compare(), /copies differ/);
  write(auto, source, '// local edit\n');
  fail(sync(), /Review the OCR source/);
  assert.equal(read(auto, source), '// local edit\n');
  write(auto, pin, digest(read(auto, source)) + '\n');
  git(auto, 'add', '.');
  fail(sync(), /Keep local/);
  assert.equal(read(auto, source), '// local edit\n');
  git(auto, 'restore', '--worktree', '--staged', '--', source, pin);
  ok(sync());
  ok(compare());
  assert.equal(read(auto, source), read(doc, source));
  assert.equal(git(auto, 'diff', '--cached', '--name-only').length, 0);
  write(auto, source, '// unrelated revision\n');
  write(auto, pin, digest(read(auto, source)) + '\n');
  commit(auto);
  fail(sync(), /differs from the DocNest base/);
  assert.equal(read(auto, source), '// unrelated revision\n');
  console.log('OCR synchronization tests passed / OCR 同步测试通过');
} finally {
  fs.rmSync(temp, {recursive:true, force:true});
}
