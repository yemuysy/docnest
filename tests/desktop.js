// Browser-only fixture. Real documents and model weights are never loaded here.
const cn = location.hash.startsWith('#zh');
const examples = cn
  ? [
      ['观测手册.md', 'text', '极光观测站将在 12 月 21 日 20 时开放，观测窗口持续两小时。'],
      ['冬季观测计划.pdf', 'pdf', '请在开放前 30 分钟到达北侧入口，领取观测设备和记录本。'],
      ['观测站平面图.png', 'image', '观测平台位于二层。入口和寄存处位于北侧。'],
      ['设备清单.docx', 'word', '低温环境下，请携带备用电池。'],
    ]
  : [
      [
        'Field notes.md',
        'text',
        'The aurora station opens at 8 PM on December 21 for a two-hour observation window.',
      ],
      [
        'Winter plan.pdf',
        'pdf',
        'Arrive 30 minutes early at the north entrance to collect your equipment.',
      ],
      ['Station map.png', 'image', 'The observation deck is on level two. Use the north entrance.'],
      ['Equipment.docx', 'word', 'Pack spare batteries for cold weather.'],
    ];
const docs = examples.map(([name, kind, snippet], id) => ({
  id,
  name,
  kind,
  snippet,
  page: id + 1,
  number: 2,
  clipped: false,
}));
let custom = false,
  scans = 0;
function settingsMock() {
  return {
    ready: true,
    custom,
    path: custom ? 'D:\\Models\\Example.gguf' : 'D:\\DocNest\\models\\Qwen3-4B-Q4_K_M.gguf',
  };
}
// Synthetic catalog. No model files, host probes or network access.
let qaId = 0, trialId = 0, simulatedFailure = '', delayTest = false, cancelTest;
let runtimeAvailable = true;
const modelCalls = [];
const modelEntries = [
  ['Qwen3-4B-Q4_K_M', 2497280256],
  ['Qwen3-8B-Q4_K_M', 5024247808],
  ['Qwen3-0.6B-Q8_0', 645423104],
];
function catalogMock() {
  return {
    ready: runtimeAvailable, custom: !!trialId, qaCustom: !!qaId,
    items: modelEntries.map(([name, size], id) => ({
      name: name + '.gguf', path: 'D:\\Models\\' + name + '.gguf', id, size, valid: !!size,
      preset: id === 0 || id === trialId || id === qaId,
      current: trialId === id, qa: qaId === id,
    })),
  };
}
async function mockModels({ op, data }) {
  modelCalls.push({ op, ...data });
  if (op === 'gpu') return 'RTX 5060 Ti, 16311, 14320';
  if (simulatedFailure) throw simulatedFailure;
  if ('id' in data && data.path !== catalogMock().items[data.id]?.path) throw 'missing';
  switch (op) {
    case 'list': return catalogMock();
    case 'add':
      modelEntries.push(['Example', 134217728]);
      return catalogMock();
    case 'forget':
      if (catalogMock().items[data.id].preset) throw 'preset';
      modelEntries.splice(data.id, 1);
      return catalogMock();
    case 'setLocal': trialId = data.id; return null;
    case 'resetLocal': trialId = 0; return null;
    case 'exportDocNest': qaId = data.id; custom = true; return null;
    case 'resetDocNest': qaId = 0; custom = false; return null;
    case 'open': return null;
    case 'verify': return { known: data.id === 0, sha: 'ab'.repeat(32) };
    case 'test':
      if (delayTest) return new Promise((_, reject) => { cancelTest = () => reject('cancelled'); });
      return {
        first: 521, elapsed: 2348, rate: 40.3,
        answer: cn
          ? '天空呈蓝色，是因为大气中的分子更容易散射波长较短的蓝光。'
          : 'The sky looks blue because air molecules scatter shorter blue wavelengths more strongly.',
      };
    default: throw Error('Unexpected model operation ' + op);
  }
}

window.__TAURI__ = {
  core: {
    async invoke(cmd, args) {
      switch (cmd) {
        case 'models': return mockModels(args);
        case 'cancel': return cancelTest?.();
        case 'settings':
          return settingsMock();
        case 'change':
          custom = !args.reset;
          return settingsMock();
        case 'choose':
          return 'D:\\Library\\Aurora';
        case 'index':
          scans++;
          return { count: 4, skipped: 0, limit: false };
        case 'search':
          const matches=docs.filter((d) => args.filter === 'all' || args.filter === d.kind);
          return {total:matches.length,items:matches.slice(args.offset,args.offset+50)};
        case 'ask':
          if (args.query === 'missing') throw 'noMatch';
          return {
            text: cn
              ? '观测站将于 12 月 21 日 20 时开放，观测持续两小时 [1]。\n\n建议 19 时 30 分到达北侧入口，预留半小时领取设备 [2]。'
              : 'The station opens at 8 PM on December 21 for two hours [1].\n\nArrive at 7:30 PM at the north entrance to collect your equipment [2].',
            hits: docs.slice(0, 2),
          };
        case 'document':
          return {
            ...docs[args.id],
            passages: [
              cn ? '冬季野外观测 · 现场须知' : 'Winter observations · Field guide',
              docs[args.id].snippet,
              cn ? '夜间请关闭闪光灯，保持观测平台安静。' : 'Turn off your flash at night.',
            ].map((text, i) => ({ text, number: i + 1, page: args.id + 1 })),
          };
        case 'clear':
          return;
        default:
          throw Error(cmd);
      }
    },
  },
};
window.addEventListener('load', async () => {
  const g = (id) => document.getElementById(id),
    step = () => new Promise((r) => setTimeout(r, 20));
  const click = async (id) => {
    g(id).click();
    await step();
  };
  const assert = (x, msg) => {
    if (!x) throw Error(msg);
  };
  const locale = (v) => {
    g('lang').value = v;
    g('lang').dispatchEvent(new Event('change'));
  };
  const query = (v) => {
    g('query').value = v;
    g('query').dispatchEvent(new Event('input'));
  };
  try {
    const lang = cn ? 'zh' : 'en';
    if (!sessionStorage.getItem('saved')) {
      locale(lang);
      sessionStorage.setItem('saved', '1');
      location.reload();
      return;
    }
    assert(g('lang').value === lang, 'language persisted');
    locale(cn ? 'en' : 'zh');
    assert(g('title').textContent === (cn ? 'Library' : '知识库'), 'language changed');
    locale(lang);
    await click('open');
    await click('cancel');
    assert(!scans, 'cancel');
    await click('open');
    await click('media');
    await click('yes');
    assert(g('list').children.length === 4, 'list');
    g('filters').children[3].click();
    await step();
    assert(g('list').children.length === 1, 'pdf');
    g('filters').children[0].click();
    await step();
    await click('openSettings');
    await click('model');
    assert(custom && g('short').textContent === 'Example.gguf', 'switch model');
    await click('default');
    assert(custom, 'confirm before reset');
    await click('resetConfirm');
    await click('prefDone');
    assert(!custom && scans === 1, 'reset model');
    query('missing');
    await click('ask');
    assert(g('notice').textContent.includes(cn ? '未调用' : 'not called'), 'no evidence');
    query(
      cn
        ? '观测站什么时候开放？需要提前多久到？'
        : 'When does the station open and when should I arrive?',
    );
    await click('ask');
    assert(!g('persist').checked&&!g('newChat').hidden,'private defaults')
    await click('ask')
    assert(g('detail').querySelector('details'),'history')
    assert(g('detail').querySelectorAll('.ref').length === 2, 'sources');
    g('detail').querySelector('.ref').click();
    await step();
    assert(g('detail').querySelector('.match').textContent === docs[0].snippet, 'passage');
    if (!location.hash.includes('reader')) {
      g('list').firstElementChild.click();
      await step();
    }
    assert(!modelCalls.length, 'do not load model catalog or GPU from Documents or Settings');
    if (location.hash.includes('models')) {
      const shortcut = key => document.dispatchEvent(new KeyboardEvent('keydown', {key, ctrlKey:true}));
      const set = (id, value) => {
        g(id).value = value;
        g(id).dispatchEvent(new Event('input'));
      };
      const chosen = () => g('modelList').querySelector('[aria-current=true]');
      const last = op => modelCalls.filter(x => x.op === op).at(-1);
      const draft = g('query').value;
      shortcut('2');
      await step();
      assert(last('gpu') && g('gpuValue').textContent.includes('14320'), 'lazy GPU');
      assert(g('modelList').children.length === 3 && g('forgetModel').hidden, 'model list');
      await click('modelItem1');
      set('modelSearch', '8B');
      assert(chosen()?.id === 'modelItem1', 'model filter');
      set('promptText', '会话草稿 · Draft');
      shortcut(',');
      await step();
      assert(g('prefsPanel').open, 'one settings dialog');
      locale(cn?'en':'zh');
      await step();
      const pref=g('prefDevice');
      pref.value='cpu';
      pref.dispatchEvent(new Event('change'));
      assert(g('runDevice').value==='cpu' && !g('cpu').checked, 'independent device preferences');
      assert(localStorage.getItem('testDevice') === 'cpu', 'device persistence');
      locale(lang);
      await click('prefDone');
      assert(chosen()?.id === 'modelItem1' && g('promptText').value.includes('Draft'), 'preserve selection and prompt');
      shortcut('1');
      await step();
      assert(g('query').value===draft && g('detail').querySelectorAll('.ref').length===2, 'preserve chat');
      await click('modelsTab');
      assert(g('modelSearch').value==='8B' && chosen()?.id==='modelItem1', 'preserve filter');
      await click('setTrial');
      assert(trialId === 1 && qaId === 0 && !g('resetTrial').hidden, 'trial only');
      await click('useForQA');
      assert(g('modelDialog').open && g('modelTarget').textContent.includes('8B') &&
             document.activeElement===g('abortModel'), 'safe confirm');
      await click('abortModel');
      assert(!last('exportDocNest'), 'no accidental selection');
      await click('useForQA');
      await click('confirmModel');
      assert(qaId === 1 && trialId === 1 && g('forgetModel').hidden, 'question model');
      await click('resetQA');
      await click('confirmModel');
      assert(!qaId && trialId === 1, 'independent reset');
      await click('resetTrial');
      await click('confirmModel');
      assert(!trialId, 'trial reset');
      set('modelSearch','missing');
      assert(!chosen() && g('fileActions').hidden && g('trial').hidden, 'empty results');
      set('modelSearch','');
      await click('addModel');
      assert(g('modelName').textContent==='Example.gguf', 'register GGUF');
      await click('revealModel');
      assert(last('open').path.endsWith('Example.gguf'), 'selected path');
      await click('forgetModel');
      await click('abortModel');
      assert(!last('forget'), 'remove cancelled');
      await click('forgetModel');
      await click('confirmModel');
      assert(modelEntries.length===3 && last('forget').id===3, 'remove selected record');
      await click('downloadModel');
      await click('abortModel');
      assert(!last('download'), 'download cancelled');
      simulatedFailure='network';
      await click('downloadModel');
      await click('confirmModel');
      assert(last('download') && !g('modelStatus').hidden, 'download failure');
      simulatedFailure='catalogError';
      await click('refreshModels');
      assert(g('modelStatus').textContent.includes('catalog.json'), 'catalog failure');
      simulatedFailure='';
      runtimeAvailable = false;
      await click('refreshModels');
      assert(!g('modelEngine').hidden && g('testModel').disabled, 'no runtime');
      runtimeAvailable = true;
      await click('refreshModels');
      await click('hashModel');
      assert(g('hashText').textContent.length===64, 'hash');
      await click('modelItem1');
      assert(g('hashRow').hidden, 'hash scoped to model');
      delayTest=true;
      await click('testModel');
      assert(g('wait').open && last('test').cpu, 'busy');
      await click('stop');
      assert(!g('wait').open && !g('modelStatus').hidden, 'cancel');
      delayTest=false;
      await click('modelItem0');
      pref.value = 'auto'; pref.dispatchEvent(new Event('change'));
      set('promptText', g('promptText').placeholder);
      shortcut('enter');
      await step();
      assert(!last('test').cpu && g('trialStats').textContent.includes('40.3'), 'test performance');
      assert(!document.body.innerText.includes('undefined') && g('modelBody').scrollWidth<=g('modelBody').clientWidth, 'model layout');
      g('modelBody').scrollTop=0;
      document.activeElement.blur();
    }
    if (location.hash.includes('settings')) await click('openSettings');
    if (!location.hash.includes('-')) {
      await click('clear');
      await click('yes');
      assert(!g('start').hidden, 'clear');
    }
    assert(document.documentElement.scrollWidth <= innerWidth, 'viewport');
    document.body.dataset.qa = 'pass';
  } catch (e) {
    document.body.dataset.qa = String(e);
  }
});
