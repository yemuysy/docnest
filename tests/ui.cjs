// Run against a scratch copy only. No native IPC or real installations.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const browser = process.argv[2];
if (!browser) throw Error('Pass a Chrome or Chromium executable / 请指定 Chrome 或 Chromium 路径');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docnest-test-'));
try {
  for (const x of ['app.js', 'book.png', 'models.js', 'models.css', 'preferences.css', 'preferences.js', 'release.js', 'messages.js', 'style.css'])
    fs.copyFileSync('ui/' + x, path.join(dir, x));
  fs.copyFileSync('tests/desktop.js', path.join(dir, 'desktop.js'));
  const file = path.join(dir, 'test.html');
  fs.writeFileSync(
    file,
    fs
      .readFileSync('ui/index.html', 'utf8')
      .replace('<script defer', '<script src="desktop.js"></script><script defer'),
  );
  for (const [key, width, dark] of [
    ['zh', 1130, false],
    ['en-answer', 900, true],
    ['en-settings', 900, false],
    ['zh-reader', 900, true],
    ['zh-models', 1130, false],
    ['en-models', 900, true],
    ['en-models', 1130, false],
    ['zh-models', 900, true],
  ]) {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--disable-background-networking',
      '--disable-extensions',
      '--disable-sync',
      '--user-data-dir=' + path.join(dir, key + '-' + width),
      '--window-size=' + width + ',590',
      '--virtual-time-budget=6400',
      '--dump-dom',
    ];
    if (dark) args.push('--force-dark-mode');
    const p = spawnSync(browser, [...args, pathToFileURL(file).href + '#' + key], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
    });
    if (p.status !== 0 || !p.stdout.includes('data-qa="pass"'))
      throw Error(key + ' ' + (p.error || p.stdout?.match(/data-qa="[^"]+"/)?.[0] || p.stderr));
    console.log('OK', key, width, dark ? 'dark' : 'light');
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
}
