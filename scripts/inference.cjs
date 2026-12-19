'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const src = 'src/inference.rs';
const clean = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const digest = data => createHash('sha256').update(data).digest('hex');
const body = clean(src);
const sum = digest(body);
const record = 'docs/inference.sha256';
const [arg, peer] = process.argv.slice(2);
if (arg === '--record' && !peer) {
  fs.writeFileSync(record, sum+'\n');
} else {
  if (clean(record).trim() !== sum)
    throw Error('Review changes to the shared runner / 请核对共用推理代码的改动');
  if (arg === '--compare' && peer) {
    if (body !== clean(path.join(peer,src)) || clean(path.join(peer,record)).trim() !== sum)
      throw Error('Runner copies differ / 两份推理代码不一致');
  } else if (arg || peer) {
    throw Error('Usage / 用法: node scripts/inference.cjs [--record | --compare ../peer]');
  }
}
console.log('Local runner / 本地推理',sum);
