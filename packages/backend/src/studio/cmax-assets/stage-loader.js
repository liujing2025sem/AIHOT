(() => {
  const byId = id => document.getElementById(id);
  const trigger = document.querySelector('[data-stage-trigger]');
  const facts = JSON.parse(byId('wall-facts').textContent);
  const notice = byId('notice');
  if (trigger) {
    trigger.hidden = false;
    const stage = byId('stage');
    let activation;
    trigger.onclick = async () => {
      stage.hidden = !stage.hidden;
      trigger.setAttribute('aria-expanded',String(!stage.hidden));
      trigger.textContent = stage.hidden ? 'Launch 3D Wall Stage (On Demand)' : 'Close 3D Wall Stage';
      if (stage.hidden) return;
      try {
        activation ??= import('./stage-3d.js').then(module => module.openStage(stage,facts));
        await activation;
        byId('stage-note').textContent = stage.dataset.stageStatus === 'static-fallback'
          ? '3D is unavailable here. Use the elevation and configuration controls below.' : 'Drag the wall or use the arrow keys to rotate.';
      } catch (error) {
        stage.dataset.stageStatus = 'error';
        byId('stage-note').textContent = '3D stage could not open. '+error.message;
      }
    };
  }
  const market = byId('market'), volts = byId('siteV'), phases = byId('phases'), mapping = byId('mapping');
  const controls = byId('config');
  const pasted = byId('config-link');
  if (pasted) byId('restore').onclick = async () => {
    let source;
    try { source = new URL(pasted.value,location.href); }
    catch (error) { notice.textContent = 'Enter a configuration link.'; return; }
    const encoded = source.searchParams.get('intent');
    engine ??= await import('./intent-engine.js');
    const result = engine.replayCmaxInquiry(encoded);
    if (!result.ok || result.draftVersion !== facts.draftVersion) {
      notice.textContent = 'Configuration rejected: '+(result.ok ? 'DRAFT_VERSION' : result.errorCode);
      return;
    }
    const local = new URL('project-rfq.html',location.href);
    local.searchParams.set('intent',encoded);
    location.assign(local.href);
  };
  const token = new URL(location.href).searchParams.get('intent');
  controls.hidden = false;
  let engine, replay;
  function updateSupply() {
    const supply = engine.marketSupply[market.value];
    volts.replaceChildren(...supply.volts.map(v => new Option(v+' V',v)));
    updatePhases();
  }
  function updatePhases() {
    const values = market.value === 'EU' && volts.value === '400' ? [3] : market.value === 'US' && volts.value === '208' ? [1,3] : [1];
    phases.replaceChildren(...values.map(p => new Option(String(p),p)));
  }
  function update() {
    replay = undefined;
    byId('copy').disabled = true;
    byId('send').hidden = true;
    if (byId('save')) byId('save').disabled = true;
    if (!market.value) { notice.textContent = 'Choose the project market.'; return; }
    const intent = {...facts.intentBase, market:market.value, siteV:Number(volts.value),
      phases:Number(phases.value), mappingMode:mapping.value};
    const encoded = engine.encodeStudioIntentV1(intent);
    replay = engine.replayCmaxInquiry(encoded);
    if (!replay.ok) throw Error(replay.errorCode);
    const url = new URL('project-rfq.html',location.href);
    url.searchParams.set('intent',encoded);
    byId('send').href = url.href;
    byId('send').hidden = !!byId('save');
    byId('copy').disabled = false;
    if (byId('save')) byId('save').disabled = false;
    notice.textContent = [facts.summary, intent.market+' · '+intent.siteV+' V · '+replay.snapshot.frequencyHz+' Hz · '+intent.phases+' phase',
      intent.catalogVersion+' · draft '+intent.draftVersion, 'Engineering Submittal: Blocked (MISSING_DATA — project inquiry capture ready)'].join('\n');
  }
  controls.onchange = async event => {
    engine ??= await import('./intent-engine.js');
    if (event.target === market) {
      volts.replaceChildren(); phases.replaceChildren();
      if (market.value) updateSupply();
    }
    if (event.target === volts) updatePhases();
    update();
  };
  byId('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(byId('send').href); byId('copy-status').textContent = 'Configuration link copied.'; }
    catch (error) { byId('copy-status').textContent = 'Copy this configuration link: '+byId('send').href; }
  };
  if (byId('save')) byId('save').onclick = () => {
    const draft = {...replay, requirement:byId('requirement').value};
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft,null,2)],{type:'application/json'}));
    const link = document.createElement('a');
    link.href = url; link.download = facts.inquiryFilename || 'project-inquiry.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  };
  if (token !== null) (async () => {
    engine = await import('./intent-engine.js');
    const result = engine.replayCmaxInquiry(token);
    if (!result.ok || result.draftVersion !== facts.draftVersion) {
      controls.hidden = true;
      notice.textContent = 'Configuration rejected: '+(result.ok ? 'DRAFT_VERSION' : result.errorCode);
      return;
    }
    market.value = result.market; updateSupply();
    volts.value = String(result.intent.siteV); updatePhases(); phases.value = String(result.intent.phases);
    mapping.value = result.intent.mappingMode;
    facts.intentBase = result.intent;
    update();
  })();
})();

