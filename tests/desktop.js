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
window.__TAURI__ = {
  core: {
    async invoke(cmd, args) {
      switch (cmd) {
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
