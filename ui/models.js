'use strict';
// Loaded with the document editor. No model reads or GPU probes until Models is opened.
(() => {
  const rpc = (op, data = {}) => invoke('models', { op, data });
  const shown = () => !$('modelSurface').hidden;
  const size = n => (n / 1073741824).toFixed(2) + ' GiB';
  let catalog = null, selected = '', gpu = null, probe = 0;
  let status = '', stale = false, result = null, digest = null;
  const active = () => catalog?.items.find(m => m.path === selected);
  const target = m => ({ id: m.id, path: m.path });
  const available = () => !busy && !document.querySelector('dialog[open]');
  const device = $('runDevice');
  device.value = $('prefDevice').value;
  function message(key = '') {
    status = key;
    $('modelStatus').hidden = !status;
    $('modelStatus').classList.toggle('modelWarning', !!key && key !== 'modelBusy');
    say('modelStatus', key ? t(key) : '');
  }
  function changePath(path) {
    if (path === selected) return;
    selected = path;
    digest = result = null;
    $('modelBody').scrollTop = 0;
  }
  function renderList() {
    const needle = $('modelSearch').value.trim().toLowerCase();
    const rows = (catalog?.items || []).filter(item =>
      [item.name, item.path].some(v => v?.toLowerCase().includes(needle)));
    if (!rows.some(r => r.path === selected))
      changePath((rows.find(r => r.current) || rows[0])?.path || '');
    const box = $('modelList');
    const top = box.scrollTop;
    box.replaceChildren();
    say('modelCount', t('modelCount', { n: rows.length }));
    for (const m of rows) {
      const current = m.path === selected;
      const item = button('', () => {
        if (busy) return;
        changePath(m.path);
        renderList();
        renderBody();
        const next = box.querySelector('[aria-current=true]');
        next?.focus({ preventScroll: true });
        next?.scrollIntoView({ block: 'nearest' });
      }, current ? 'selected' : '');
      item.type = 'button';
      item.id = 'modelItem' + m.id;
      item.title = m.path;
      item.setAttribute('aria-current', String(current));
      const name = el('span');
      const note = m.current && m.qa ? t('bothDefault') : m.current ? t('trialDefault') :
        m.qa ? t('qaDefault') : '';
      name.append(el('strong', m.name), el('small', m.valid ? size(m.size) : t('invalidModel')));
      if (note) name.append(el('small', note, 'modelUse'));
      item.append(icon(el('i'), 'cube'), name);
      box.append(item);
    }
    box.scrollTop = top;
  }
  function gpuText() {
    if (gpu === null) return t('gpuWait');
    if (!gpu) return t('noGPU');
    return gpu.trim().split('\n').map(line => {
      const [name, total, free] = line.split(/,\s*/);
      return total && free ? name + ' · ' + total + ' / ' + free + ' MiB' : t('noGPU');
    }).join('\n');
  }
  function renderBody() {
    const m = active();
    const noMatch = !m && catalog?.items.length;
    const valid = !!m?.valid;
    $('modelBody').hidden = !catalog;
    if (!catalog) return;
    say('modelName', m?.name || t(noMatch ? 'noMatchingModels' : 'noModels'));
    say('modelPath', m?.path || t(noMatch ? 'modelHint' : 'addHint'));
    $('fileActions').hidden = !m;
    $('revealModel').disabled = $('hashModel').disabled = !valid;
    $('forgetModel').hidden = !m || m.preset || m.current || m.qa;
    $('invalidModel').hidden = !m || valid;
    $('modelSizeRow').hidden = $('memoryRow').hidden = !valid;
    if (valid) {
      say('modelSize', size(m.size));
      say('modelMemory', '≈ ' + size(m.size + 1.5 * 1073741824));
    }
    say('gpuValue', gpuText());
    $('hashRow').hidden = !digest;
    say('hashText', digest?.sha || '');
    say('hashCaption', digest?.known ? t('knownHash') : 'SHA-256');
    $('setTrial').hidden = !valid || m.current;
    $('useForQA').hidden = !valid || m.qa;
    $('resetTrial').hidden = !catalog.custom || (m && !m.current && catalog.items.some(x => x.current));
    $('resetQA').hidden = !catalog.qaCustom || (m && !m.qa && catalog.items.some(x => x.qa));
    $('defaultActions').hidden = !Array.from($('defaultActions').children).some(b => !b.hidden);
    $('modelEngine').hidden = !!catalog.ready;
    $('trial').hidden = !valid;
    $('testModel').disabled = !catalog.ready;
    $('trialResult').hidden = !result;
    say('trialAnswer', result?.answer || '');
    say('trialStats', !result ? '' : t('trialStats', {
      first: result.first ?? '—', elapsed: result.elapsed ?? '—', rate: result.rate ?? '—',
    }));
  }
  function translateModels() {
    label($('modelSearch'), ($('modelSearch').placeholder = t('modelSearch')));
    label($('modelNav'), t('models'));
    label($('documentNav'), t('documents'));
    $('promptText').placeholder = t('trialPromptHint');
    message(status);
    renderList();
    renderBody();
  }
  function update(next, added = false) {
    if (!next) return;
    const previous = active();
    const newest = added && next.items.find(m => !catalog?.items.some(old => old.path === m.path));
    catalog = next;
    stale = false;
    if (added) {
      $('modelSearch').value = '';
      changePath((newest || next.items.at(-1))?.path || '');
    }
    if (previous && (previous.valid !== active()?.valid || previous.size !== active()?.size))
      digest = result = null;
    const epoch = ++probe;
    gpu = next.gpu ?? null;
    if (gpu === null && shown()) {
      rpc('gpu').catch(() => '').then(value => {
        if (probe !== epoch) return;
        gpu = typeof value === 'string' ? value : '';
        say('gpuValue', gpuText());
      });
    }
  }
  async function task(fn, stage = '') {
    if (!available()) return;
    const focus = document.activeElement;
    const started = Date.now();
    let timer;
    busy = true;
    message(stage ? '' : 'modelBusy');
    $('modelSurface').setAttribute('aria-busy', 'true');
    $('modelSurface').inert = $('modelTools').inert = $('sidebar').inert = true;
    if (stage) {
      say('stage', t(stage));
      say('elapsed', '');
      say('stop', t('stop'));
      $('stop').disabled = false;
      $('progress').removeAttribute('value');
      $('wait').showModal();
      timer = setInterval(() => {
        say('elapsed', t('seconds', { n: Math.floor((Date.now() - started) / 1000) }));
      }, 400);
    }
    try {
      await fn();
      message();
    } catch (e) {
      message(typeof e === 'string' && Object.hasOwn(messages, e) ? e : 'failed');
    } finally {
      clearInterval(timer);
      if (stage) $('wait').close();
      busy = false;
      $('modelSurface').inert = $('modelTools').inert = $('sidebar').inert = false;
      $('modelSurface').removeAttribute('aria-busy');
      renderList();
      renderBody();
      if (focus !== document.body && focus?.offsetWidth && !focus.disabled) focus.focus({preventScroll:true});
      else if (focus !== document.body) $('modelSearch').focus({preventScroll:true});
    }
  }

  function confirmAction(title, explanation, action, apply, path = '') {
    if (!available()) return;
    const dialog = $('modelDialog');
    say('modelQuestion', t(title));
    say('modelExplain', t(explanation));
    say('modelTarget', path);
    $('modelTarget').hidden = !path;
    say('confirmModel', t(action));
    $('confirmModel').onclick = () => {
      dialog.close();
      apply();
    };
    $('abortModel').onclick = () => dialog.close();
    dialog.showModal();
    $('abortModel').focus();
  }
  function refresh() {
    return task(async () => {
      update(await rpc('list'));
      digest = result = null;
    });
  }
  const scrollPositions = new Map();
  function selectView(models) {
    if (!available()) return;
    if (shown() === models) {
      if (models) {
        if ($('sidebar').hidden) $('side').click();
        $('modelSearch').focus();
      }
      else if (stats) $('query').focus();
      return;
    }
    const docs = ['list', 'detail', 'documentNav'];
    const modelViews = ['modelList', 'modelBody'];
    for (const id of models ? docs : modelViews) scrollPositions.set(id, $(id).scrollTop);
    $('modelNav').hidden = $('modelSurface').hidden = $('modelTools').hidden =
      $('modelsTitle').hidden = !models;
    $('documentNav').hidden = $('docSurface').hidden = $('title').hidden = models;
    $('newChat').hidden = models || !stats || !turns.length;
    $('clear').hidden = models || !stats;
    $('modelsTab').setAttribute('aria-pressed', String(models));
    $('documentsTab').setAttribute('aria-pressed', String(!models));
    for (const id of models ? modelViews : docs) $(id).scrollTop = scrollPositions.get(id) || 0;
    if (models) {
      if ($('sidebar').hidden) $('side').click();
      $('modelSearch').focus();
      if (!catalog || stale) refresh();
    } else {
      $(stats ? 'query' : 'open').focus();
    }
  }
  $('modelsTab').onclick = () => selectView(true);
  $('documentsTab').onclick = () => selectView(false);
  $('modelSearch').oninput = () => { renderList(); renderBody(); };
  $('refreshModels').onclick = refresh;
  $('addModel').onclick = () => task(async () => update(await rpc('add'), true));
  $('downloadModel').onclick = () => confirmAction('downloadModel', 'downloadAsk', 'downloadNow',
    () => task(async () => update(await rpc('download'), true), 'downloading'));
  $('revealModel').onclick = () => task(() => rpc('open', target(active())));
  $('hashModel').onclick = () => task(async () => {
    digest = null;
    digest = await rpc('verify', target(active()));
  }, 'hashing');
  $('forgetModel').onclick = () => {
    const m = active();
    if (!m || m.preset || m.current || m.qa) return;
    confirmAction('forgetModel', 'forgetAsk', 'remove', () => task(async () => {
      update(await rpc('forget', target(m)) || await rpc('list'));
    }), m.path);
  };
  const preference = (op, m = null) => task(async () => {
    await rpc(op, m ? target(m) : {});
    stale = true;
    if (op === 'exportDocNest' || op === 'resetDocNest') {
      await window.reloadAnswerModel();
      if (/Mac/.test(navigator.platform)) {
        try { localStorage.setItem('modelSelectionRevision', String(Date.now())); }
        catch { throw 'storageFail'; }
      }
    }
    update(await rpc('list'));
  });
  $('setTrial').onclick = () => preference('setLocal', active());
  $('resetTrial').onclick = () => confirmAction('resetTrial', 'resetTrialAsk', 'resetConfirm',
    () => preference('resetLocal'));
  $('useForQA').onclick = () => {
    const m = active();
    if (m?.valid) confirmAction('useForQA', 'useForQAAsk', 'useForQA',
      () => preference('exportDocNest', m), m.path);
  };
  $('resetQA').onclick = () => confirmAction('resetQA', 'resetQAAsk', 'resetConfirm',
    () => preference('resetDocNest'));
  $('testModel').onclick = async () => {
    const m = active();
    if (!available() || !m?.valid || !catalog.ready) return;
    const prompt = $('promptText').value.trim() || t('trialPromptHint');
    if (Array.from(prompt).length > 2000) return message('promptError');
    await task(async () => {
      result = null;
      result = await rpc('test', { ...target(m), prompt, cpu: device.value === 'cpu' });
    }, 'testing');
    if (result) $('trialResult').scrollIntoView({block:'nearest'});
  };
  window.modelPreference = key => {
    if (key === 'testDevice') device.value = $('prefDevice').value;
    if (key === 'locale') queueMicrotask(translateModels);
  };
  window.modelPreferencesChanged = () => {
    stale = true;
    if (shown() && available()) refresh();
  };
  $('prefsPanel').addEventListener('close', () => {
    if (shown() && stale && available()) refresh();
  });
  window.modelShortcut = k => {
    if (k === 'b') $('side').click();
    if (k === 'r') refresh();
    if (k === 'o') $('addModel').click();
    if (k === 'enter') $('testModel').click();
    if (k === 'f') {
      if ($('sidebar').hidden) $('side').click();
      $('modelSearch').focus();
    }
  };
  translateModels();
})();
