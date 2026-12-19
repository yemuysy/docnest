'use strict';
(()=>{
  const byId=id=>document.getElementById(id);
  const native=document.body.hasAttribute('data-settings-window');
  const mac=/Mac/.test(navigator.platform)&&!!window.__TAURI__?.core;
  const localeKey='locale';
  const invoke=(name,args={})=>window.__TAURI__.core.invoke(name,args);
  const panel=document.createElement(native?'section':'dialog');
  panel.id='prefsPanel';
  panel.setAttribute('aria-labelledby','prefTitle');
  panel.innerHTML=`
    <h2 id="prefTitle" data-pref="prefTitle"></h2>
    <div class="prefList">
      <div class="prefGroup">
        <div class="prefLine">
          <label for="lang" data-pref="prefLanguage"></label>
          <select id="lang" autofocus><option value="auto" data-pref="systemDefault"></option><option value="zh">简体中文</option><option value="en">English</option></select>
        </div>
      </div>
      <h3 data-pref="runPreferences"></h3>
      <div id="prefRuntime" class="prefGroup"></div>
      <p id="prefHelp" data-pref="prefHelp"></p>
      <h3 data-pref="trialDefaults"></h3>
      <div class="prefGroup">
        <div class="prefLine">
          <label for="prefDevice" data-pref="defaultDevice"></label>
          <select id="prefDevice"><option value="auto" data-pref="trialAuto"></option><option value="cpu" data-pref="trialCpu"></option></select>
        </div>
      </div>
      <div class="prefGroup" id="prefVersions"></div>
    </div>
    <div class="prefEnd"><span id="prefFeedback" role="status"></span><button type="button" class="primary" id="prefDone" data-pref="prefDone"></button></div>`;
  document.body.append(panel);
  byId('prefRuntime').innerHTML=
`<div class="prefLine prefModel">
       <div><strong id="short"></strong><small id="state"></small></div>
       <button type="button" id="model" data-pref="pick"></button>
     </div>
     <div id="resetLine" class="prefLine" hidden>
       <button type="button" id="default" data-pref="restore"></button>
       <button type="button" id="resetConfirm" data-pref="resetConfirm" hidden></button>
     </div>
     <div class="prefLine"><label for="cpu" data-pref="cpu"></label><input type="checkbox" role="switch" id="cpu"></div>
     <div class="prefLine"><label for="expand" data-pref="expand"></label><input type="checkbox" role="switch" id="expand"></div>`;
  const entry=byId('openSettings');
  let lastFocus,info,warning='',reading=0;
  const read=(key,fallback)=>{
    try{return localStorage.getItem(key)??fallback;}
    catch{warning='storageFail';return fallback;}
  };
  const language=()=> (byId('lang').value==='auto'?navigator.language:byId('lang').value).toLowerCase().startsWith('zh');
  const tr=key=>messages[key][language()?0:1];
  const notice=key=>{
    warning=key;
    byId('prefFeedback').textContent=key?tr(key):'';
  };
  function showModel(){
    const title=info?.path||'';
    byId('short').textContent=title.split(/[\\/]/).pop()||tr('model');
    byId('short').title=title;
    byId('state').textContent=info?tr(info.ready?'ready':'unavailable'):'';
    byId('resetLine').hidden=!info?.custom;
  }
  async function reloadModel(reset){
    const id=++reading;
    byId('model').disabled=byId('default').disabled=true;
    byId('resetConfirm').hidden=true;
    try{
      const data=reset===undefined?await invoke('settings'):await invoke('change',{reset});
      if(id!==reading)return;
      info=data;showModel();
      if(reset!==undefined){
        notice('');
        if(!native)window.modelPreferencesChanged?.();
        else {
          try { localStorage.setItem('modelSelectionRevision',String(Date.now())); }
          catch { notice('storageFail'); }
        }
      }
    }catch(e){if(id===reading)notice(Object.hasOwn(messages,e)?e:'config');}
    finally{if(id===reading)byId('model').disabled=byId('default').disabled=false;}
  }
  function apply(changed){
    document.documentElement.lang=language()?'zh-CN':'en';
    panel.querySelectorAll('[data-pref]').forEach(el=>el.textContent=tr(el.dataset.pref));
    if(entry)entry.querySelector('span').textContent=tr('settingsEntry');
    if(mac){
      if(entry)entry.hidden=true;
      invoke('settings_language',{zh:language()}).catch(()=>{if(entry)entry.hidden=false;});
    }
    notice(warning);
    showModel();
    if(!native&&changed)window.applyPrefs?.(changed);
  }
  const controls=[[localeKey,'lang'],['cpu','cpu'],['expand','expand'],['testDevice','prefDevice']];
  function restore(key,id) {
    const el=byId(id);
    if(el.type==='checkbox')el.checked=read(key,'false')==='true';
    else{
      const value=read(key,'auto');
      el.value=Array.from(el.options).some(o=>o.value===value)?value:'auto';
    }
  }
  const saved=new Map();
  for(const [key,id] of controls){
    const el=byId(id);
    restore(key,id);
    const field=el.type==='checkbox'?'checked':'value';
    saved.set(key,el[field]);
    el.onchange=()=>{
      try{localStorage.setItem(key,el.type==='checkbox'?String(el.checked):el.value);}
      catch{el[field]=saved.get(key);notice('storageFail');return;}
      saved.set(key,el[field]);
      warning='';apply(key);
    };
  }
  {
    byId('model').onclick=()=>reloadModel(false);
    byId('default').onclick=()=>{
      byId('resetConfirm').hidden=false;
      byId('resetConfirm').focus();
    };
    byId('resetConfirm').onclick=()=>reloadModel(true);
  }
  window.reloadAnswerModel=reloadModel;
  function open(){
    if(native||document.querySelector('dialog[open]')||byId('sidebar')?.inert)return;
    lastFocus=document.activeElement;
    byId('resetConfirm').hidden=true;
    panel.showModal();panel.querySelector('.prefList').scrollTop=0;
    byId('lang').focus();reloadModel();
  }
  function done(){
    if(native)invoke('dismiss_settings').catch(()=>notice('closeFailed'));
    else panel.close();
  }
  byId('prefDone').onclick=done;
  if(native)reloadModel();
  else {
    window.showLocalSettings=open;
    entry.onclick=open;
    panel.onclose=()=>{
      const focus=lastFocus?.isConnected?lastFocus:byId(lastFocus?.id)||byId('query');
      if(focus?.offsetWidth&&focus!==document.body)focus.focus({preventScroll:true});
      else entry.focus({preventScroll:true});
      lastFocus=null;
    };
  }
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.repeat||byId('releaseWindow')?.open)return;
    if(native&&e.key==='Escape'){e.preventDefault();done();}
    if(!native&&!mac&&e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.key===','){e.preventDefault();open();}
  });
  window.addEventListener('languagechange',()=>{if(byId('lang').value==='auto')apply(localeKey);});
  window.addEventListener('storage',e=>{
    if(e.key==='modelSelectionRevision'){
      if(native)reloadModel();
      else window.modelPreferencesChanged?.();
    }
    const pair=controls.find(([key])=>key===e.key);
    if(pair){
      restore(...pair);
      const el=byId(pair[1]);
      saved.set(e.key,el.type==='checkbox'?el.checked:el.value);
      apply(e.key);
    }
  });
  apply();
})();
