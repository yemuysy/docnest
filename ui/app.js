'use strict';
const $ = (id) => document.getElementById(id);
const icons = {
  tree: 'M5 4v13h5M5 8h5m0-3h10v6H10zM10 14h10v6H10z',
  right: 'M9 5l7 7-7 7',
  copy: 'M8 8h12v13H8zM4 16V4h12',
  box: 'M3 5h18v4H3zM5 9v11h14V9m-9 4h4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v6l3 1',
  folder: 'M2 6h8l2 2h10l-2 11H4zM3 10h18',
  sidebar: 'M3 4h18v16H3zM10 4v16M6 8h1m-1 4h1',

  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  refresh: 'M20 11A8 8 0 1 0 18 18M20 5v6h-6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  layers: 'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
};
function icon(e, name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'),
    path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', icons[name]);
  svg.append(path);
  e.replaceChildren(svg);
  return e;
}
function el(tag, txt, cls) {
  const n = document.createElement(tag);
  if (txt !== undefined) n.textContent = txt;
  if (cls) n.className = cls;
  return n;
}
const invoke = (cmd, args = {}) => window.__TAURI__.core.invoke(cmd, args);
Object.assign(icons, {
  spark: 'M11 3Q12 12 21 13Q12 14 11 23Q10 14 1 13Q10 12 11 3ZM19 1v6m-3-3h6',
  text: 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',
  word: 'M3 4h18v16H3zM7 9l2 6 3-5 3 5 2-6',
  image: 'M3 4h18v16H3zM3 17l6-6 6 6 3-3 3 3M15 8h1v1h-1z',
  pdf: 'M5 3h9l5 5v13H5zM14 3v6h5M8 14h8m-8 3h5',
});
let turns=[];
let lang = 0,
  root = '',
  pending = '',
  stats = null,
  filter = 'all',
  hits = [],
  answer = null,
  reader = null,
  info = null,
  busy = false,
  error = '',
  sequence = 0;
const t = (key, values = {}) =>
  (messages[key] || messages.failed)[lang].replace(/\{(\w+)\}/g, (_, k) => values[k]);
const say = (id, text) => ($(id).textContent = text);
const label = (n, txt) => {
  n.title = txt;
  n.setAttribute('aria-label', txt);
};
const file = (path) => path.split(/[\\/]/).pop();
const locate = (h) =>
  t(h.kind === 'pdf' ? 'page' : 'paragraph', { n: h.kind === 'pdf' ? h.page : h.number });
const button = (txt, click, cls) => {
  const b = el('button', txt, cls);
  b.onclick = click;
  return b;
};
function notice(key = '') {
  error = key;
  $('notice').hidden = !key;
  say('notice', key ? t(key) : '');
}
function translate() {
  const v = $('lang').value;
  lang = (v === 'auto' ? navigator.language : v).startsWith('zh') ? 0 : 1;
  document.documentElement.lang = lang ? 'en' : 'zh-CN';
  document.querySelectorAll('[data-t]').forEach((n) => (n.textContent = t(n.dataset.t)));
  label($('query'), ($('query').placeholder = t('placeholder')));
  label($('list'), t('find'));
  label($('detail'), t('source'));
  notice(error);
  draw();
}
function draw() {
  label($('side'), t($('sidebar').hidden ? 'show' : 'hide'));
  say('title', t(stats ? filter : 'library'));
  $('options').hidden = $('clear').hidden = $('workspace').hidden = !stats;
  $('start').hidden = !!stats;
  $('newChat').hidden=!stats||!turns.length;
  $('filters').replaceChildren();
  for (const [key, ico] of [
    ['all', 'layers'],
    ['text', 'text'],
    ['word', 'word'],
    ['pdf', 'pdf'],
    ['image', 'image'],
  ]) {
    const b = button(
      '',
      () => {
        filter = key;
        search();
      },
      key === filter ? 'selected' : '',
    );
    b.setAttribute('aria-pressed', String(key === filter));
    b.disabled = !stats || busy;
    b.append(icon(el('i'), ico), el('span', t(key)));
    $('filters').append(b);
  }
  say('short', info?.ready ? (info.custom ? file(info.path) : 'Qwen3 4B · Q4') : t('unavailable'));
  $('short').title = info?.path || t('unavailable');
  if (!stats) {
    $('detail').replaceChildren();
    $('list').replaceChildren();
    return;
  }
  say('folder', root);
  $('folder').title = root;
  say(
    'stats',
    t('stats', { n: hits.length, total: stats.count, skip: stats.skipped }) +
      (stats.limit ? ' · ' + t('limited') : ''),
  );
  $('ask').disabled = !$('query').value.trim() || !stats.count;
  render();
}
function render() {
  const list = $('list'),
    detail = $('detail');
  list.replaceChildren();
  detail.replaceChildren();
  detail.scrollTop = 0;
  if (answer) {
    const b = button(
      '',
      () => {
        reader = null;
        render();
      },
      'item answer' + (!reader ? ' selected' : ''),
    );
    b.append(el('strong', t(reader ? 'back' : 'answer')), el('p', answer.query));
    list.append(b);
  }
  for (const h of hits) {
    const b = button(
      '',
      (e) => read(h, e.detail === 0),
      'item' + (reader?.h.id === h.id ? ' selected' : ''),
    );
    b.title = h.name;
    b.append(
      el('strong', file(h.name)),
      el('p', h.snippet),
      el('small', t(h.kind) + ' · ' + locate(h)),
    );
    list.append(b);
  }
  if (reader) {
    const { h, doc } = reader;
    const tools = el('div', undefined, 'row');
    tools.append(
      el('small', t(h.kind) + ' · ' + locate(h)),
      button(t('reveal'), () => run('', () => invoke('reveal', { id: h.id }))),
    );
    detail.append(tools, el('h2', file(h.name)), el('small', h.name, 'subpath'));
    if (doc.clipped) detail.append(el('p', t('clipped'), 'muted'));
    if (['image', 'pdf'].includes(h.kind)) detail.append(el('p', t('ocrNote'), 'muted'));
    let page = 0,
      selected = null;
    for (const p of doc.passages) {
      if (h.kind === 'pdf' && page !== p.page) {
        page = p.page;
        detail.append(el('h3', t('page', { n: page })));
      }
      const row = el('p', p.text, 'passage');
      if (h.number === p.number) {
        selected = row;
        row.classList.add('match');
      }
      detail.append(row);
    }
    if (selected)
      requestAnimationFrame(() => {
        if (selected.isConnected && selected.offsetTop > detail.clientHeight * 0.72)
          detail.scrollTop = selected.offsetTop - 90;
      });
  } else if (answer) {
    detail.append(
      el('small', answer.model, 'modelname'),
      el('h2', answer.query),
      el('p', answer.text, 'reply'),
      el('small', t('verify')),
      el('h3', t('source')),
    );
    answer.hits.forEach((h, i) => {
      const b = button('', (e) => read(h, e.detail === 0), 'ref');
      b.append(
        el('b', '[' + (i + 1) + ']  ' + file(h.name) + ' · ' + locate(h)),
        el('p', h.snippet),
      );
      detail.append(b);
    });
    if(turns.length>1){
      const prior=el('details')
      prior.append(el('summary',t('prior')))
      for(const x of turns.slice(0,-1))prior.append(el('h3',x.query),el('p',x.text))
      detail.append(prior)
    }
  } else if (!hits.length) {
    const blank = el('div', undefined, 'blank');
    blank.append(
      icon(el('i'), 'search'),
      el('h2', t(stats.count ? 'none' : 'empty')),
      el('p', t(stats.count ? 'tip' : 'emptyHint')),
    );
    detail.append(blank);
  }
  $('split').classList.toggle('empty', !hits.length && !answer);
}
async function read(h, keyboard) {
  const id = ++sequence;
  try {
    const doc = await invoke('document', { id: h.id });
    if (id !== sequence) return;
    reader = { doc, h };
    render();
    if (keyboard) $('detail').focus({ preventScroll: true });
  } catch (e) {
    notice(e);
  }
}
async function search() {
  if (busy || !stats) return;
  const seq = ++sequence;
  notice();
  answer = reader = null;
  try {
    const rows = await invoke('search', { query: $('query').value.trim(), filter });
    if (seq !== sequence) return;
    hits = rows;
    $('list').scrollTop = 0;
    if (rows.length) {
      const doc = await invoke('document', { id: rows[0].id });
      if (seq !== sequence) return;
      reader = { doc, h: rows[0] };
    }
    draw();
  } catch (e) {
    if (seq === sequence) notice(e);
  }
}
function reset() {
  turns=[];
  hits = [];
  answer = reader = null;
  filter = 'all';
  $('query').value = '';
  sequence++;
}
async function run(stage, fn) {
  if (busy) return;
  busy = true;
  sequence++;
  notice();
  const start = Date.now();
  let timer;
  $('sidebar').inert = $('workspace').inert = $('start').inert = true;
  if (stage) {
    say('stage', t(stage));
    say('elapsed', '');
    say('stop', t('stop'));
    $('stop').disabled = false;
    $('progress').removeAttribute('value');
    $('wait').showModal();
    timer = setInterval(async () => {
      say('elapsed', t('seconds', { n: Math.floor((Date.now() - start) / 1000) }));
      if (stage === 'indexing') {
        const [i, n] = await invoke('progress');
        if (n) {
          $('progress').max = n;
          $('progress').value = i;
          say('stage', t(stage) + ' · ' + i + ' / ' + n);
        }
      }
    }, 400);
  }
  try {
    await fn();
  } catch (e) {
    notice(typeof e === 'string' && Object.hasOwn(messages, e) ? e : 'failed');
  } finally {
    clearInterval(timer);
    if (stage) $('wait').close();
    busy = false;
    $('sidebar').inert = $('workspace').inert = $('start').inert = false;
    draw();
  }
}
function sheet(kind, action, fn) {
  for (const id of ['setup', 'prefs']) $(id).hidden = id !== kind;
  say('caption', t(kind === 'setup' ? 'index' : kind === 'prefs' ? 'model' : 'clear'));
  say('yes', t(action));
  say('cancel', t(kind === 'prefs' ? 'close' : 'cancel'));
  say('explain', t(kind === 'clear' ? 'clearHelp' : 'privacy'));
  $('yes').onclick = () => {
    $('sheet').close();
    fn();
  };
  $('sheet').showModal();
  $('cancel').focus();
}
function setup(current) {
  say('location', pending);
  sheet('setup', 'index', async () => {
    let updated = false;
    await run('indexing', async () => {
      const result = await invoke('index', {
        current,
        recursive: $('recursive').checked,
        media: $('media').checked,persist:$('persist').checked,
      });
      reset();
      stats = result;
      root = pending;
      updated = true;
    });
    if (updated) {
      await search();
      $('query').focus();
    }
  });
}
$('choose').onclick = $('open').onclick = () =>
  run('', async () => {
    const p = await invoke('choose');
    if (!p) return;
    pending = p;
    $('persist').checked=$('media').checked = $('recursive').checked = false;
    setup(false);
  });
$('options').onclick = $('folder').onclick = () => {
  pending = root;
  setup(true);
};
$('newChat').onclick=()=>{if(busy)return;reset();draw();search()}
$('purge').onclick=$('clear').onclick = () =>
  sheet('clear', 'remove', () =>
    run('', async () => {
      await invoke('clear');
      reset();
      stats = null;
      root = pending = '';
      say('folder', '');
      $('folder').title = '';
      say('location', '');
    }),
  );
function change(reset) {
  return run('', async () => {
    info = await invoke('change', { reset });
  });
}
$('model').onclick = () =>
  run('', async () => {
    info = await invoke('settings');
    say('modelpath', info.path);
    say('state', t(info.ready ? 'ready' : 'unavailable'));
    $('default').hidden = !info.custom;
    sheet('prefs', 'pick', () => change(false));
  });
$('default').onclick = () => {
  $('sheet').close();
  change(true);
};
$('cancel').onclick = () => $('sheet').close();
$('cpu').checked = localStorage.getItem('cpu') === 'true';
$('cpu').onchange = () => localStorage.setItem('cpu', String($('cpu').checked));
$('form').onsubmit = (e) => {
  e.preventDefault();
  search();
};
$('query').oninput = () => {
  $('ask').disabled = !$('query').value.trim() || !stats?.count;
};
$('query').onsearch = () => {
  if (!$('query').value) search();
};
$('ask').onclick = async () => {
  const query = $('query').value.trim();
  await run('thinking', async () => {
    info=await invoke('settings')
    const previous=turns.slice(-2).map(x=>x.query+' — '+x.text)
    const result = await invoke('ask', { query, filter, zh: !lang, cpu: $('cpu').checked, previous,expand:$('expand').checked });
    answer = { ...result, query, model: file(info.path) };
    turns.push({query,text:result.text});turns=turns.slice(-8);
    reader = null;
    hits = answer.hits;
    $('list').scrollTop = 0;
  });
};
$('wait').oncancel = (e) => {
  e.preventDefault();
  $('stop').click();
};
$('stop').onclick = () => {
  say('stop', t('stopping'));
  $('stop').disabled = true;
  invoke('cancel');
};
$('side').onclick = () => {
  $('sidebar').hidden = !$('sidebar').hidden;
  $('side').setAttribute('aria-expanded', String(!$('sidebar').hidden));
  label($('side'), t($('sidebar').hidden ? 'show' : 'hide'));
};
document.addEventListener('keydown', (e) => {
  if (busy || $('sheet').open || !(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (['b', 'f', 'o', 'r', 'enter'].includes(k)) e.preventDefault();
  if (k === 'b') $('side').click();
  if (k === 'o') $('choose').click();
  if (stats && k === 'f') $('query').focus();
  if (stats && k === 'r') $('options').click();
  if (stats && k === 'enter') $('ask').click();
});
document.querySelectorAll('[data-icon]').forEach((n) => icon(n, n.dataset.icon));
$('lang').value = localStorage.getItem('locale') || 'auto';
$('lang').onchange = () => {
  localStorage.setItem('locale', $('lang').value);
  translate();
};
translate();
invoke('settings')
  .then((v) => {
    info = v;
    draw();
  })
  .catch(() => notice('config'));

;(()=>{
 if(!window.__TAURI__?.core?.invoke)return;
 const messages={
 label:['版本与更新','Version & updates'],current:['当前版本','Current version'],latest:['最新稳定版','Latest stable release'],check:['检查更新','Check for updates'],open:['下载并校验','Download & verify'],rollback:['回退上版','Restore previous'],close:['关闭','Close'],checking:['正在访问 GitHub…','Contacting GitHub…'],error:['无法检查或启动更新，请检查网络或访问发布页。','Unable to check or start the update. Check your connection or visit Releases.'],none:['已是最新版本','Up to date'],manual:['仅在点击检查时连接 GitHub。可复制下方地址查看完整安装包。','Only contacts GitHub on request. Copy the URL below for full packages.'],tip:['Windows 便携版只更换主程序，请先完成正在进行的任务。在新窗口中核对路径，退出本程序后输入 YES 确认。其他依赖变化请下载完整包。','The Windows portable updater replaces only the executable. Finish active tasks, check the path in the new window, quit the app and type YES. Use the full package for dependency changes.'],confirm:['继续打开版本管理窗口？','Open the version manager?'],started:['请在版本管理窗口继续。','Continue in the version manager window.']};
 const zh=()=>document.documentElement.lang.startsWith('zh');
 const vt=k=>messages[k][zh()?0:1];
 const make=(tag,txt)=>{let e=document.createElement(tag);e.textContent=txt||'';return e};
 const btn=(key,f)=>{let e=make('button',vt(key));e.type='button';e.onclick=f;return e};
 const invoke=window.__TAURI__.core.invoke;
 const entry=btn('label',open);
 entry.id='versionButton';
 const foot=document.querySelector('aside footer, aside .bottom');
 if(!foot)return;
 foot.append(entry);
 new MutationObserver(()=>entry.textContent=vt('label')).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 async function open(){
 const dlg=make('dialog');dlg.id='releaseWindow';dlg.setAttribute('aria-label',vt('label'));
 const text=make('p',vt('manual')),result=make('p'),actions=make('div'),close=btn('close',()=>dlg.close());
 result.setAttribute('role','status');dlg.append(make('h2',vt('label')),text,result,actions,close);document.body.append(dlg);dlg.onclose=()=>dlg.remove();dlg.showModal();
 try{
 const meta=await invoke('release_info',{check:false});
 const url=make('code','https://github.com/'+meta.repo+'/releases');
 text.before(make('p',vt('current')+'  '+meta.version));text.after(url);
 async function run(rollback,version){
 if(!confirm(vt('confirm')+'\n'+vt('tip')))return;
 try{await invoke('release_task',{rollback,zh:zh(),version});result.textContent=vt('started');actions.replaceChildren()}catch{result.textContent=vt('error')}
 }
 const check=btn('check',async()=>{
 result.textContent=vt('checking');check.disabled=true;
 try{
 let v=await invoke('release_info',{check:true});
 result.textContent=(v.newer?vt('latest'):vt('none'))+'  '+v.latest+(meta.windows&&v.bytes?' · '+(v.bytes/1048576).toFixed(1)+' MiB':'')+'\n'+v.notes;
 if(v.newer&&meta.windows&&v.bytes){actions.prepend(btn('open',()=>run(false,v.latest)));check.remove()}
 }catch{result.textContent=vt('error')}finally{check.disabled=false}
 });
 actions.append(check);
 if(meta.windows){result.before(make('p',vt('tip')));actions.append(btn('rollback',()=>run(true,'')))}
 }catch{result.textContent=vt('error')}
 }
})();
