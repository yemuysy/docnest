'use strict';
// Run in DocNest before committing a change. Only reviewed OCR edits travel to AutoFlow.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {root, source, pin, read, inspect, compare, digest} = require('./ocr.cjs');
// A Git hook can export its own working tree, index or object directory.
for (const key of Object.keys(process.env)) {
  if (/^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/i.test(key))
    delete process.env[key];
}

const files = [source, pin];
const clean = text => text.replace(/\r\n/g, '\n');

function git(cwd, args, input) {
  return execFileSync('git', args, {cwd, input, encoding: 'utf8', stdio: 'pipe'});
}
function baseline(dir) {
  const text = clean(git(dir, ['show', 'HEAD:' + source]));
  if (digest(text) !== git(dir, ['show', 'HEAD:' + pin]).trim())
    throw Error('Invalid committed OCR pin / 已提交的 OCR 摘要无效');
  return text;
}

function main(args) {
  if (args.length === 1 && args[0] === '--record') {
    const hash = digest(read(root, source));
    const current = read(root, pin).trim();
    if (hash !== current) {
      if (digest(baseline(root)) !== current)
        throw Error('Review the edited pin first / 请先检查已修改的摘要');
      fs.writeFileSync(path.join(root, pin), hash + '\n');
    }
    inspect(root, 'DocNest');
    return;
  }
  if (args.length !== 2 || args[0] !== '--sync' || !args[1])
    throw Error('Usage / 用法  node scripts/sync-ocr.cjs --record | --sync ../autoflow');

  const peer = fs.realpathSync(args[1]);
  const local = inspect(root, 'DocNest');
  const target = inspect(peer, 'AutoFlow');
  if (git(peer, ['rev-parse', '--show-prefix']).trim() ||
      git(peer, ['status', '--porcelain', '--', ...files]).trim() ||
      target.text !== baseline(peer))
    throw Error('Keep local AutoFlow edits and review them / 请先处理 AutoFlow 本地修改');
  if (target.text === local.text) return;
  if (target.text !== baseline(root))
    throw Error('AutoFlow differs from the DocNest base / AutoFlow 与 DocNest 原版不一致');
  // A checked patch keeps the destination unstaged. Never copy a whole directory.
  const patch = git(root, ['diff', '--no-ext-diff', '--no-textconv', '--no-color',
    '--src-prefix=a/', '--dst-prefix=b/', 'HEAD', '--', ...files]);
  git(peer, ['apply', '--check', '-'], patch);
  git(peer, ['apply', '-'], patch);
  compare(local, inspect(peer, 'AutoFlow'));
}

try {
  main(process.argv.slice(2));
  console.log('OCR ready for review / 请复核 OCR 改动');
} catch (error) {
  console.error('OCR sync failed / OCR 同步失败', error.message);
  process.exitCode = 1;
}
