'use strict';
const $ = (id) => document.getElementById(id);
const icons = {
  cube: 'M12 2 21 7V17L12 22 3 17V7ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
  plus: 'M12 4v16M4 12h16',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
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
const pageSize = 50;
let turns=[], matchCount=0, pageOffset=0, shownQuery='', shownFilter='all';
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
  $('options').hidden = $('workspace').hidden = !stats;
  $('clear').hidden = !stats || !$('modelSurface').hidden;
  $('start').hidden = !!stats;
  $('newChat').hidden=!stats||!turns.length||!$('modelSurface').hidden;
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
  if (!stats) {
    $('detail').replaceChildren();
    $('list').replaceChildren();
    return;
  }
  $('pager').hidden=!!answer || matchCount<=pageSize;
  $('prevPage').disabled=pageOffset===0;
  $('nextPage').disabled=pageOffset+hits.length>=matchCount;
  say('pageRange', t('pageRange',{start:pageOffset+1,end:pageOffset+hits.length,total:matchCount}));
  say('folder', root);
  $('folder').title = root;
  say(
    'stats',
    t('stats', { n: matchCount, total: stats.count, skip: stats.skipped }) +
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
    if (keyboard && !$('docSurface').hidden) $('detail').focus({ preventScroll: true });
  } catch (e) {
    notice(e);
  }
}
async function search(offset=0, paging=false) {
  if (busy || !stats) return;
  const seq = ++sequence;
  const query = paging ? shownQuery : $('query').value.trim();
  const requestedFilter = paging ? shownFilter : filter;
  notice();
  try {
    const result = await invoke('search', { query, filter:requestedFilter, offset });
    if (seq !== sequence) return;
    const rows = result.items;
    if (!rows.length && offset>0) return search();
    const doc=rows.length?await invoke('document', { id:rows[0].id }):null;
    if (seq !== sequence) return;
    shownQuery=query;
    shownFilter=filter=requestedFilter;
    pageOffset=offset;
    matchCount=result.total;
    hits=rows;
    answer=null;
    reader=doc?{doc,h:rows[0]}:null;
    $('list').scrollTop = 0;
    draw();
    if (paging && !$('docSurface').hidden) $('list').firstElementChild?.focus({preventScroll:true});
  } catch (e) {
    if(seq===sequence){filter=shownFilter;notice(e);}
  }
}
$('prevPage').onclick=()=>search(Math.max(0,pageOffset-pageSize),true);
$('nextPage').onclick=()=>search(pageOffset+pageSize,true);
function reset() {
  turns=[];
  matchCount=pageOffset=0;
  shownQuery='';
  shownFilter='all';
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
  $('setup').hidden=kind!=='setup';
  say('caption', t(kind === 'setup' ? 'index' : 'clear'));
  say('yes', t(action));
  say('cancel', t('cancel'));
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
$('cancel').onclick = () => $('sheet').close();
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
    matchCount=hits.length;
    pageOffset=0;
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
  invoke('cancel').catch(()=>{
    say('stop',t('stop'));
    $('stop').disabled=false;
    say('stage',t('failed'));
  });
};
$('side').onclick = () => {
  $('sidebar').hidden = !$('sidebar').hidden;
  $('side').setAttribute('aria-expanded', String(!$('sidebar').hidden));
  label($('side'), t($('sidebar').hidden ? 'show' : 'hide'));
};
document.addEventListener('keydown', (e) => {
  if (busy || e.isComposing || e.repeat || e.altKey || e.shiftKey ||
      document.querySelector('dialog[open]') || !(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (['1', '2', 'b', 'f', 'o', 'r', 'enter'].includes(k)) e.preventDefault();
  if (k === '1' || k === '2') return $(k==='1'?'documentsTab':'modelsTab').click();
  if (!$('modelSurface').hidden) return window.modelShortcut(k);
  if (k === 'b') $('side').click();
  if (k === 'o') $('choose').click();
  if (stats && k === 'f') $('query').focus();
  if (stats && k === 'r') $('options').click();
  if (stats && k === 'enter') $('ask').click();
});
document.querySelectorAll('[data-icon]').forEach((n) => icon(n, n.dataset.icon));
window.applyPrefs = key => {
  window.modelPreference?.(key);
  if (key !== 'locale') return;
  const listTop=$('list').scrollTop, detailTop=$('detail').scrollTop;
  const expanded=$('detail').querySelector('details')?.open;
  const seq=sequence;
  translate();
  if(expanded && $('detail').querySelector('details')) $('detail').querySelector('details').open=true;
  requestAnimationFrame(()=>{
    if(seq===sequence){ $('list').scrollTop=listTop; $('detail').scrollTop=detailTop; }
  });
};
translate();
