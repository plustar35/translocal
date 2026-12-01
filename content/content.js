(() => {
  if (globalThis.__localTranslateV2) return;
  globalThis.__localTranslateV2 = true;
  // Shared with content/selection.js (same isolated world), so a looked-up
  // word and the page translation belong to one page in the local connector.
  const pageInstance=globalThis.__translocalInstance||=crypto.randomUUID?.()||[...crypto.getRandomValues(new Uint32Array(4))].map(value=>value.toString(16)).join('');
  const runId=token=>`${pageInstance}:${token}`;
  const { normalize, splitText, markSegments, splitMarked, parseMarked, stripMarks } = globalThis.CodexTranslatorCore;
  const CLASS = 'codex-web-translator-translation';
  const SEMANTIC = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,td,th,dt,dd';
  const IGNORE = `local-translate-pill,translocal-selection,translocal-word,script,style,noscript,template,pre,textarea,input,select,svg,canvas,faceplate-screen-reader-content,screen-reader-alert-outlet,.immersive-translate-target-wrapper,.immersive-translate-target-inner,.sr-only,.screen-reader-only,.visually-hidden,.screen-reader-text,[contenteditable]:not([contenteditable="false"]),[hidden],[aria-hidden="true"],.${CLASS}`;
  const UI = 'nav,aside,footer,[role="navigation"],[role="complementary"],[role="menu"],[role="tablist"],button,[role="button"],[role="tab"]';
  // display: what the page shows. trans = translations (default); both =
  // translations and the rare words marked; words = only the rare words marked;
  // off = the page as it was (translations kept, just hidden).
  const DISPLAYS = ['trans','both','words','off'];
  const state = {phase:'idle',runToken:0,total:0,completed:0,cached:0,error:null,watching:false,active:0,firstMs:null,viewportMs:null,firstScreensMs:null,model:'Codex',effort:null,display:'trans',wordsLoading:0};
  const wordMarks = globalThis.TranslocalWords?.create();
  const needWords = () => state.display==='both'||state.display==='words';
  // Paragraphs translated before rare words were wanted; asked again for them.
  let wordsPending = new Map();
  let records = new Map(), pending = new Map(), byId = new Map(), nextId = 1, observer, debounce, progressTimer, styleTimer, started = 0;
  let roots = new Set(), styles = new WeakMap(), rects = new WeakMap();
  const foreignViews = new Map();
  const clipGroups = new WeakMap();
  const shown = new WeakMap();
  const FOREIGN = '.immersive-translate-target-wrapper';
  const TYPOGRAPHY = ['font-family','font-size','font-weight','font-style','font-stretch','font-variant','font-kerning','font-feature-settings','font-variation-settings','font-optical-sizing','font-synthesis','line-height','letter-spacing','word-spacing','text-align','text-align-last','text-indent','text-transform','text-decoration-line','text-decoration-style','text-decoration-color','text-decoration-thickness','text-underline-offset','text-shadow','color','-webkit-text-fill-color','-webkit-text-stroke-width','-webkit-text-stroke-color','direction','writing-mode','text-orientation','white-space'];
  function hideForeign(el){
    if(!foreignViews.has(el)){
      let previous;
      try{previous=JSON.parse(el.getAttribute('data-local-translate-foreign-display'));}catch{}
      previous ||= {value:el.style.getPropertyValue('display'),priority:el.style.getPropertyPriority('display')};
      foreignViews.set(el,previous);el.setAttribute('data-local-translate-foreign-display',JSON.stringify(previous));
    }
    if(el.style.getPropertyValue('display')!=='none'||el.style.getPropertyPriority('display')!=='important')el.style.setProperty('display','none','important');
  }
  function restoreForeign(){
    for(const [el,previous]of foreignViews){if(previous.value)el.style.setProperty('display',previous.value,previous.priority);else el.style.removeProperty('display');el.removeAttribute('data-local-translate-foreign-display');}
    foreignViews.clear();
  }
  let options = {}, root, headings = '', freeSlots = [0,1,2,3,4,5,6,7];
  const lanesFor = value => Array.from({length:Math.min(12,Math.max(1,Number(value)||8))},(_,index)=>index);
  chrome.runtime.onMessage.addListener((message,_sender,respond)=>{
    if(typeof message?.type==='string'&&message.type.endsWith('V2'))message={...message,type:message.type.slice(0,-2)};
    if(message?.type==='getStatus'){respond(status());return;}
    if(message?.type==='restorePage'){restore();respond(status());return;}
    if(message?.type==='stopTranslation'){stop();respond(status());return;}
    if(message?.type==='setDisplay'){setDisplay(message.mode);respond(status());return;}
    if(message?.type==='translationChunk'){
      if(!message.lookup&&message.runId===runId(state.runToken))apply(message.item,message);
      respond({ok:true});return;
    }
    if(message?.type==='translatePage'){start(message);respond(status());}
  });
  // The run a selection lookup joins: the page's current translation, or the
  // one the next click on translate starts (start() moves runToken on by one).
  globalThis.__translocalLookupRun=()=>runId(state.runToken&&state.phase!=='idle'?state.runToken:state.runToken+1);
  // Stop only when this document is really left or closed. In-page URL changes
  // keep translating, and new content is picked up by the observer.
  addEventListener('pagehide',()=>{if(state.phase==='translating')stop();if(state.runToken)chrome.runtime.sendMessage({type:'pageClosed',page:pageInstance}).catch(()=>{});});
  function start(message){
    if(state.phase==='translating')return;
    stop();clearNodes();records=new Map();pending=new Map();wordsPending=new Map();byId=new Map();nextId=1;freeSlots=lanesFor(message.lanes);
    state.display=DISPLAYS.includes(message.display)?message.display:'trans';state.wordsLoading=0;
    options={targetLanguage:message.targetLanguage||'zh-CN',includeInterface:message.includeInterface!==false,engine:message.engine||'codex',model:message.model,label:String(message.engineLabel||'').slice(0,40)};
    document.documentElement.setAttribute('data-local-translate-active','');
    roots=new Set();started=performance.now();Object.assign(state,{phase:'translating',total:0,completed:0,cached:0,error:null,active:0,firstMs:null,viewportMs:null,firstScreensMs:null,effort:null});
    root=document.querySelector('main,[role="main"]')||document.querySelector('article,[role="article"],[itemprop="articleBody"]')||document.body;
    headings=[...root.querySelectorAll('h1,h2,h3')].map(sourceText).join(' · ').slice(0,1000);
    observe();scan();
  }
  function parent(el){return el.parentElement||el.getRootNode()?.host||null;}
  function sourceText(el){const clone=el.cloneNode(true);clone.querySelectorAll(IGNORE).forEach(child=>child.remove());return normalize(clone.textContent);}
  function closest(el,selector){while(el){const match=el.closest?.(selector);if(match)return match;el=el.getRootNode()?.host||null;}return null;}
  function inside(el,container){while(el){if(container.contains(el))return true;el=el.getRootNode()?.host||null;}return false;}
  function style(el){if(!styles.has(el))styles.set(el,getComputedStyle(el));return styles.get(el);}
  function weight(el){return parseInt(style(el).fontWeight,10)||400;}
  function geometry(el){
    let value=el.getBoundingClientRect();
    if(!value.width&&!value.height&&getComputedStyle(el).display==='contents'){const range=document.createRange();range.selectNodeContents(el.shadowRoot||el);value=range.getBoundingClientRect();}
    return value;
  }
  function rect(el){
    if(!rects.has(el)){
      rects.set(el,geometry(el));
    }
    return rects.get(el);
  }
  function eligible(el){
    if(!el||closest(el,IGNORE))return false;
    const css=style(el),r=rect(el);
    if(css.display==='none'||css.visibility==='hidden'||css.visibility==='collapse')return false;
    if(r.width<=1&&r.height<=1)return false;
    if(css.display!=='contents'&&!el.getClientRects().length)return false;
    for(let ancestor=parent(el);ancestor&&ancestor!==document.body;ancestor=parent(ancestor)){
      const a=style(ancestor);
      if(a.display==='contents')continue;
      if(a.clipPath?.includes('inset(50%'))return false;
      if(a.overflowY==='hidden'||a.overflowY==='clip'){
        const clip=rect(ancestor);
        if(clip.height<=1||r.top>=clip.bottom||r.bottom<=clip.top)return false;
      }
      if(a.overflowX==='hidden'||a.overflowX==='clip'){
        const clip=rect(ancestor);
        if(clip.width<=1||r.left>=clip.right||r.right<=clip.left)return false;
      }
    }
    return true;
  }
  function scan(){
    if(!state.watching)return;
    styles=new WeakMap();rects=new WeakMap();
    const groups=new Map(),surfaces=[document.body];
    for(let index=0;index<surfaces.length;index++){
      const surface=surfaces[index];
      for(const el of surface.querySelectorAll(FOREIGN))hideForeign(el);
      for(const el of surface.querySelectorAll('*'))if(el.shadowRoot&&!closest(el,IGNORE)&&(eligible(el)||style(el).display==='contents'))surfaces.push(el.shadowRoot);
      if(!roots.has(surface)){
        roots.add(surface);observer.observe(surface,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','aria-hidden','class','style']});
        surface.addEventListener('scroll',onScroll,{passive:true,capture:true});
      }
      const walker=document.createTreeWalker(surface,NodeFilter.SHOW_TEXT);
      let node;
      while((node=walker.nextNode())){
        if(!normalize(node.textContent)||!eligible(node.parentElement))continue;
        const semantic=node.parentElement.closest(SEMANTIC);
        const control=node.parentElement.closest('button,[role="button"],[role="tab"]');
        const owner=control||semantic||node.parentElement;
        if(!eligible(owner))continue;
        const scope=inside(owner,root)&&!closest(owner,UI)?'article':'interface';
        if(scope==='interface'&&!options.includeInterface)continue;
        const entry=groups.get(owner)||{segments:[],scope,plainLength:0,boldLength:0};
        // Bold here means heavier than its paragraph: <strong>, <b> or a styled span.
        const bold=weight(node.parentElement)>=600&&weight(owner)<600;
        entry.segments.push({text:node.textContent,bold});
        // The translation takes the look of the paragraph's longest regular
        // text, so a long bold phrase does not make the whole translation bold.
        const length=normalize(node.textContent).length;
        if(bold){entry.boldWeight??=style(node.parentElement).fontWeight;if(length>entry.boldLength){entry.boldElement=node.parentElement;entry.boldLength=length;}}
        else if(length>entry.plainLength){entry.plainElement=node.parentElement;entry.plainLength=length;}
        groups.set(owner,entry);
      }
    }
    for(const [element,record]of records)if(!element.isConnected){forget(record);records.delete(element);}
    const initialScan=state.total===0;
    for(const [element,group]of groups){
      const {text,plain,marked}=markSegments(group.segments);
      group.styleElement=group.plainElement||group.boldElement;
      if(plain.length<2||!/\p{L}/u.test(plain))continue;
      const existing=records.get(element);
      if(existing?.text===text){existing.styleElement=group.styleElement;existing.boldWeight=group.boldWeight;if(existing.output){if(!existing.node?.isConnected)render(existing);else{syncTextStyle(existing);if(wordMarks?.stale(existing))refreshWords(existing);}}continue;}
      if(existing){existing.node?.remove();forget(existing);}
      const position=geometry(element);
      const record={element,text,marked,boldWeight:group.boldWeight,styleElement:group.styleElement,scope:group.scope,post:closest(element,'shreddit-post,shreddit-ad-post,article,[role="article"]'),parts:[],results:new Map(),output:'',node:null,initialAhead:(initialScan||existing?.initialAhead)&&position.right>0&&position.left<innerWidth&&position.bottom>=0&&position.top<innerHeight*2,
        initialVisible:(initialScan||existing?.initialVisible)&&position.right>0&&position.left<innerWidth&&position.bottom>=0&&position.top<innerHeight};
      const parts=(marked?splitMarked(text,400):splitText(text,400)).map(text=>({id:`b${nextId++}`,text,record,attempts:0}));
      record.parts=parts;records.set(element,record);
      const nonBrandText=plain.replace(/\b(?:Reddit|Chrome|Claude|Codex|TikTok|YouTube|Amazon|Google|Apple|Microsoft)\b/gi,'');
      const unchanged = /^(?:r|u)\/[A-Za-z0-9_-]+$/.test(plain)||/^(?:https?:\/\/|www\.)\S+$/.test(plain)||/^(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?:[/:?#]\S*)?$/.test(plain)||/^(?:[A-Za-z]\s+)+[A-Za-z]$/.test(plain)||
        (options.targetLanguage.startsWith('zh')&&/\p{Script=Han}/u.test(plain)&&!/[A-Za-z]{2,}/.test(nonBrandText));
      for(const part of parts){
        byId.set(part.id,part);
        if(unchanged){record.results.set(part.id,part.text);part.words=[];state.completed++;}
        else pending.set(part.id,part);
      }
      state.total+=parts.length;
    }
    if(!state.total){state.error='当前页面没有可翻译文字。';state.phase='error';progress();return;}
    const first=[...records.values()].filter(record=>record.initialAhead);
    if(!first.length||first.every(record=>record.results.size===record.parts.length)){state.firstScreensMs??=Math.round(performance.now()-started);}
    markViewport();
    if(pending.size)state.phase='translating';else if(!state.active)state.phase='translated';
    progress();pump();
  }
  // "Current screen" = blocks visible when translation started. Its time is
  // the headline number; two screens remain the foreground priority set.
  function markViewport(){
    if(state.viewportMs!==null)return;
    const visible=[...records.values()].filter(record=>record.initialVisible);
    if(visible.every(record=>record.results.size===record.parts.length))state.viewportMs=Math.round(performance.now()-started);
  }
  function forget(record){
    state.total-=record.parts.length;state.completed-=record.results.size;wordMarks?.remove(record);
    for(const part of record.parts){if(part.cached)state.cached--;pending.delete(part.id);wordsPending.delete(part.id);byId.delete(part.id);}
  }
  function rank(part){
    const rect=geometry(part.record.element),h=innerHeight||800;
    if(rect.right<=0||rect.left>=innerWidth)return h*20+Math.abs(rect.left);
    if(rect.bottom>=0&&rect.top<h*2)return Math.max(0,rect.top);
    if(rect.top>=h*2)return h*2+(rect.top-h*2)*1.1;
    return h*10+Math.abs(rect.bottom);
  }
  function takeBatch(source=pending){
    const protectFirst=source===pending&&state.firstScreensMs===null&&!state.error;
    const sorted=[...source.values()].filter(part=>part.record.element.isConnected&&(!protectFirst||part.record.initialAhead)).map(part=>({part,score:rank(part)})).sort((a,b)=>a.score-b.score).map(entry=>entry.part);
    if(!sorted.length)return [];
    if(protectFirst){
      // Exactly one foreground request per available channel. Balance source
      // length so short labels don't consume a whole round of CLI calls.
      const lanes=Array.from({length:Math.max(1,freeSlots.length)},()=>({parts:[],length:0}));
      const order=new Map(sorted.map((part,index)=>[part,index]));
      for(const part of [...sorted].sort((a,b)=>(b.record.initialVisible?1:0)-(a.record.initialVisible?1:0)||b.text.length-a.text.length)){const lane=lanes.reduce((best,next)=>next.length<best.length?next:best);lane.parts.push(part);lane.length+=part.text.length+24;}
      const batch=lanes[0].parts.sort((a,b)=>order.get(a)-order.get(b)).slice(0,240);for(const part of batch)source.delete(part.id);return batch;
    }
    const batch=[];let chars=0;
    for(const part of sorted){
      if(batch.length&&chars+part.text.length>1800)break;
      batch.push(part);chars+=part.text.length;source.delete(part.id);
      if(batch.length>=24)break;
    }
    return batch;
  }
  function pump(){
    if(!state.watching)return;
    while(freeSlots.length){
      let batch=pending.size?takeBatch():[];
      // Rare words for paragraphs translated without them, once the first screens are done.
      if(!batch.length&&needWords()&&wordsPending.size&&state.firstScreensMs!==null){batch=takeBatch(wordsPending);batch.words=true;}
      if(!batch.length)break;
      const slot=freeSlots.shift(),token=state.runToken;state.active++;if(batch.words)state.wordsLoading++;
      runBatch(batch,slot,token).finally(()=>{
        if(token!==state.runToken)return;
        state.active--;freeSlots.push(slot);if(batch.words){state.wordsLoading--;progress();}
        if(!pending.size&&!state.active){state.phase=state.error?'error':'translated';progress();}
        pump();
      });
    }
  }
  async function runBatch(batch,slot,token){
    const first=batch[0],index=first.record.parts.indexOf(first);
    const previous=first.record.element.previousElementSibling;
    const previousSource=index>0?stripMarks(first.record.parts[index-1].text):previous?sourceText(previous).slice(-700):'';
    const post=closest(first.record.element,'shreddit-post,shreddit-ad-post,article,[role="article"]');
    const heading=post?.querySelector('h1,h2,h3');
    const postTitle=post?.getAttribute('post-title')||(heading?sourceText(heading):'');
    const contextTitle=normalize(postTitle?`${document.title} · ${postTitle}`:document.title).slice(0,500);
    for(const record of new Set(batch.map(part=>part.record)))if(!record.output)render(record,true);
    const words=batch.words||needWords();
    if(words)for(const part of batch)if(part.record.scope==='article')part.askedWords=true;
    try{
      const response=await chrome.runtime.sendMessage({type:'translateStream',runId:runId(token),slot,engine:options.engine,model:options.model,targetLanguage:options.targetLanguage,foreground:state.firstScreensMs===null&&!batch.words,...(words?{words:true}:{}),
        items:batch.map(part=>{const {id,text,record}=part;const position=record.parts.indexOf(part);const title=record.post?.getAttribute('post-title')||record.post?.querySelector('h1,h2,h3');return {id,text,kind:record.scope,contextTitle:normalize(typeof title==='string'?title:title?sourceText(title):document.title).slice(0,240),contextBefore:position?stripMarks(record.parts[position-1].text).slice(-240):'',contextAfter:stripMarks(record.parts[position+1]?.text||'').slice(0,240)};}),context:{scope:batch[0].record.scope,title:contextTitle,headings:postTitle?normalize(postTitle).slice(0,1000):headings,
          previous:previousSource?[{source:previousSource,translation:''}]:[],glossary:[]}});
      if(token!==state.runToken)return;
      if(!response?.ok)throw new Error(response?.error||'翻译服务返回失败。');
      for(const item of response.translations||[])apply(item,response);
      for(const part of batch)if(byId.has(part.id)&&!part.record.results.has(part.id))throw new Error('部分文字缺少译文。');
      // Asked for rare words and none came: the paragraph has none (or the connector picks none).
      if(words)for(const part of batch)if(part.words===undefined&&part.record.scope==='article')part.words=[];
    }catch(error){
      if(token!==state.runToken)return;
      for(const part of batch){
        if(batch.words&&part.words===undefined){part.words=[];continue;}
        if(!byId.has(part.id)||part.record.results.has(part.id))continue;
        if(++part.attempts<2)pending.set(part.id,part);
        else{state.error=String(error?.message||error).slice(0,500);dropPlaceholder(part.record);}
      }
      progress();
    }
  }
  function apply(item,meta={}){
    if(meta.quality==='local')return;
    const part=byId.get(item?.id);
    if(!part||typeof item.text!=='string'||!item.text.trim())return;
    // Rare words arrive with the translation; for a paragraph translated
    // before, the words alone are taken (its translation stays as shown).
    const words=Array.isArray(item.words)?item.words.filter(pair=>Array.isArray(pair)&&typeof pair[0]==='string'&&typeof pair[1]==='string'):undefined;
    if(part.record.results.has(part.id)){if(part.words===undefined&&words){part.words=words;refreshWords(part.record);progress();}return;}
    if(words)part.words=words;
    // Asked before the display wanted rare words: ask again for them.
    else if(needWords()&&part.record.scope==='article'&&!part.askedWords)wordsPending.set(part.id,part);
    const record=part.record;
    record.results.set(part.id,item.text);state.completed++;
    if(meta.cached){part.cached=true;state.cached++;}
    state.firstMs??=Math.round(performance.now()-started);
    if(meta.model)state.model=meta.model;if(meta.effort)state.effort=meta.effort;
    // Render complete leading pieces immediately for exceptionally long blocks.
    const leading=[];for(const piece of record.parts){const text=record.results.get(piece.id);if(!text)break;leading.push(text);}
    if(leading.length){record.output=leading.join(' ');render(record);}
    const initial=[...records.values()].filter(record=>record.initialAhead);
    if(initial.length&&initial.every(record=>record.results.size===record.parts.length))state.firstScreensMs??=Math.round(performance.now()-started);
    markViewport();
    progress();if(state.firstScreensMs!==null)pump();
  }
  // Loading look from the design (demo/brand/translocal-ui.html, section 2): a
  // block waiting for its translation shows shimmering bars, then the text
  // fades in. The design's rule on the left was left out on purpose (user's
  // call). Styles are inline and important because the page's own CSS must not
  // reach the node; transitions still run over important values, CSS
  // animations would not.
  const MOTION=matchMedia('(prefers-reduced-motion: reduce)');
  const entering=new Set();let settleFrame=0;
  function setStyles(node,values){for(const [name,value]of Object.entries(values))node.style.setProperty(name,value,'important');}
  function applyLook(node){
    const inline=node.classList.contains(`${CLASS}--interface`),motion=!MOTION.matches,hidden=state.display==='words'||state.display==='off';
    setStyles(node,{display:hidden?'none':inline?'inline':'block','box-sizing':'border-box','max-inline-size':'100%','overflow-wrap':'anywhere',margin:inline?'0':'.3em 0 0','margin-inline-start':inline?'.5em':'0',
      transition:motion?'opacity .45s ease, transform .45s ease':'none',opacity:'1',transform:'none'});
    if(node.dataset.entering)setStyles(node,{transition:'none',opacity:'0',transform:inline?'none':'translateY(3px)'});
  }
  // Release the entering look two frames later, so the browser has drawn the
  // starting state at least once and the change animates.
  function scheduleSettle(){
    if(settleFrame)return;
    settleFrame=requestAnimationFrame(()=>{const ready=[...entering];settleFrame=requestAnimationFrame(()=>{
      settleFrame=0;for(const node of ready){entering.delete(node);delete node.dataset.entering;applyLook(node);}
      if(entering.size)scheduleSettle();
    });});
  }
  // One bar per expected line: two for a paragraph, one short bar for a label.
  function placeholder(record){
    const size=parseFloat(style(record.styleElement?.isConnected?record.styleElement:record.element).fontSize)||16;
    const estimate=record.text.length*.55*size,width=geometry(record.element).width||estimate;
    const widths=estimate<=width?[`min(100%, ${Math.max(2,estimate/size).toFixed(1)}em)`]:['100%','72%'];
    return widths.map(value=>{
      const bar=document.createElement('span');
      setStyles(bar,{display:'block','box-sizing':'border-box',width:value,'max-inline-size':'100%','min-inline-size':'0',height:'min(.62em, 12px)','line-height':'inherit','margin-block':'calc((1lh - min(.62em, 12px)) / 2)','margin-inline':'0',padding:'0',border:'0','border-radius':'999px',float:'none',position:'static',opacity:'1',
        'background-color':'transparent','background-image':'linear-gradient(90deg, rgba(169,181,240,.16) 0%, rgba(169,181,240,.45) 50%, rgba(169,181,240,.16) 100%)','background-size':'200% 100%','background-repeat':'repeat-x'});
      if(!MOTION.matches)bar.animate?.([{backgroundPosition:'0% 0'},{backgroundPosition:'-200% 0'}],{duration:1100,iterations:Infinity});
      return bar;
    });
  }
  function dropPlaceholder(record){if(record.node?.dataset.loading){entering.delete(record.node);record.node.remove();record.node=null;}}
  function render(record,loading=false){
    if(!record.element.isConnected)return;
    const inline=record.element.matches('a,button,label,span,strong,em,[role="button"],[role="tab"]');
    if(loading&&(inline||record.node))return;
    const node=record.node||document.createElement('span');
    const appearing=!loading&&(!record.node||!!node.dataset.loading);
    if(!record.node)node.style.setProperty('all','unset','important');
    node.className=CLASS+' notranslate'+(inline?` ${CLASS}--interface`:'');node.lang=options.targetLanguage;node.setAttribute('translate','no');node.dataset.codexBlockId=record.parts[0].id;
    if(loading){node.dataset.loading='1';node.setAttribute('aria-hidden','true');node.replaceChildren(...placeholder(record));}
    else{
      if(node.dataset.loading){delete node.dataset.loading;node.removeAttribute('aria-hidden');}
      if(shown.get(node)!==record.output){shown.set(node,record.output);fill(node,record);}
      node.dataset.translationQuality='agent';
      node.title=globalThis.TranslocalI18n?.T('{0} 译文',options.label||'Agent')??`${options.label||'Agent'} 译文`;
    }
    if(appearing&&!MOTION.matches){node.dataset.entering='1';entering.add(node);scheduleSettle();}
    applyLook(node);
    if(!node.isConnected){
      let clip=null;
      if(!inline)for(let ancestor=record.element;ancestor&&ancestor!==document.body;ancestor=parent(ancestor)){
        if(parseInt(getComputedStyle(ancestor).webkitLineClamp,10)>0){clip=ancestor;break;}
      }
      if(clip){
        let group=clipGroups.get(clip);
        if(!group?.node.isConnected){const wrapper=document.createElement('div');wrapper.className=CLASS;wrapper.style.cssText='all:unset!important;display:block!important;margin:0!important;padding:0!important;';clip.insertAdjacentElement('afterend',wrapper);group={node:wrapper,records:[]};clipGroups.set(clip,group);}
        group.records=group.records.filter(item=>item.node?.isConnected);group.records.push({...record,node});
        group.records.sort((a,b)=>a.element.compareDocumentPosition(b.element)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
        for(const item of group.records)group.node.append(item.node);
      }
      else if(record.element.matches('li'))record.element.insertBefore(node,[...record.element.children].find(el=>el.matches('ul,ol'))||null);
      else record.element.append(node);
    }
    record.node=node;
    syncTextStyle(record);
    if(!loading)refreshWords(record);
  }
  // The record's rare words, marked on the page when the display wants them;
  // the translation's matching words only next to the translation (both).
  function refreshWords(record){
    if(!wordMarks)return;
    const words=needWords()&&record.scope==='article'?record.parts.flatMap(part=>part.words||[]):[];
    if(!words.length){wordMarks.remove(record);return;}
    wordMarks.set(record,{element:record.element,translation:state.display==='both'?record.node:null,words,skip:el=>Boolean(closest(el,IGNORE))});
  }
  function queueWords(){
    for(const record of records.values()){
      if(record.scope!=='article')continue;
      for(const part of record.parts)if(part.words===undefined&&record.results.has(part.id))wordsPending.set(part.id,part);
    }
  }
  function setDisplay(mode){
    if(!DISPLAYS.includes(mode)||mode===state.display)return;
    state.display=mode;
    for(const record of records.values()){if(record.node)applyLook(record.node);refreshWords(record);}
    if(needWords()){queueWords();pump();}else wordsPending.clear();
    progress();
  }
  // Bold words come back between <b> and </b>. Tags that don't pair up mean
  // the AI lost track of them: the translation is then shown as plain text.
  function fill(node,record){
    const pieces=record.marked?parseMarked(record.output):null;
    if(!pieces){node.textContent=record.marked?stripMarks(record.output):record.output;return;}
    node.replaceChildren(...pieces.map(piece=>{
      if(!piece.bold)return document.createTextNode(piece.text);
      const bold=document.createElement('span');
      bold.className=`${CLASS}-bold`;bold.style.setProperty('all','unset','important');bold.style.setProperty('font-weight',record.boldWeight||'700','important');
      bold.textContent=piece.text;return bold;
    }));
  }
  function syncTextStyle(record){
    if(!record.node?.isConnected||!record.element.isConnected)return;
    const owner=style(record.element),source=style(record.styleElement?.isConnected?record.styleElement:record.element);
    const contained=record.element.contains(record.node);
    for(const name of TYPOGRAPHY){
      const css=/^(text-align|text-indent|direction|writing-mode|text-orientation)/.test(name)?owner:source;
      const value=css.getPropertyValue(name);
      if(!value){record.node.style.removeProperty(name);continue;}
      const applied=contained&&value===owner.getPropertyValue(name)?'inherit':value;
      if(record.node.style.getPropertyValue(name)!==applied)record.node.style.setProperty(name,applied,'important');
    }
  }
  function scheduleStyleRefresh(){
    clearTimeout(styleTimer);
    styleTimer=setTimeout(()=>{styles=new WeakMap();for(const record of records.values())syncTextStyle(record);},80);
  }
  function observe(){
    observer=new MutationObserver(mutations=>{
      const changed=mutations.some(m=>{
        const el=m.target.nodeType===1?m.target:m.target.parentElement;
        if(m.type==='attributes'&&m.attributeName==='style'){if(el?.matches(FOREIGN))hideForeign(el);else if(el&&!closest(el,IGNORE))scheduleStyleRefresh();return false;}
        if(el&&closest(el,IGNORE))return false;
        return m.type==='characterData'||m.type==='attributes'||[...m.addedNodes,...m.removedNodes].some(n=>!(n.nodeType===1&&closest(n,IGNORE)));
      });
      if(changed){clearTimeout(debounce);debounce=setTimeout(scan,120);}
    });
    observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','aria-hidden']});
    state.watching=true;addEventListener('scroll',onScroll,{passive:true,capture:true});
    addEventListener('resize',scheduleStyleRefresh,{passive:true});
    document.fonts?.addEventListener('loadingdone',scheduleStyleRefresh);
  }
  function onScroll(){pump();}
  function stop(){
    const cancelledRun=state.runToken;
    state.runToken++;observer?.disconnect();clearTimeout(debounce);clearTimeout(progressTimer);clearTimeout(styleTimer);state.watching=false;
    removeEventListener('resize',scheduleStyleRefresh);document.fonts?.removeEventListener('loadingdone',scheduleStyleRefresh);
    removeEventListener('scroll',onScroll,true);for(const surface of roots)surface.removeEventListener('scroll',onScroll,true);pending.clear();wordsPending.clear();state.wordsLoading=0;
    for(const record of records.values())dropPlaceholder(record);
    chrome.runtime.sendMessage({type:'cancelTranslation',runId:runId(cancelledRun)}).catch(()=>{});
    if(state.phase==='translating'||state.phase==='translated')state.phase='stopped';state.active=0;progress();
  }
  function restore(){stop();clearNodes();document.documentElement.removeAttribute('data-local-translate-active');restoreForeign();records.clear();byId.clear();Object.assign(state,{phase:'idle',total:0,completed:0,cached:0,error:null,firstMs:null,viewportMs:null,firstScreensMs:null});progress();}
  function clearNodes(){wordMarks?.clear();for(const record of records.values())record.node?.remove();for(const surface of [document,...roots])surface.querySelectorAll(`.${CLASS}`).forEach(node=>node.remove());}
  function status(){
    const visible=[...records.values()].filter(record=>{const r=geometry(record.element);return (r.width>1||r.height>1)&&r.right>0&&r.left<innerWidth&&r.bottom>=0&&r.top<innerHeight;});
    return {...state,protocol:7,words:wordMarks?.count()||0,wordsLoading:state.wordsLoading>0||(needWords()&&wordsPending.size>0),engine:options.engine||null,ok:!state.error,translatedCount:[...records.values()].filter(record=>record.output&&record.node?.isConnected).length,elapsedMs:started?Math.round(performance.now()-started):0,viewportTotal:visible.length,viewportCompleted:visible.filter(record=>record.results.size===record.parts.length).length};
  }
  function progress(){
    clearTimeout(progressTimer);
    progressTimer=setTimeout(()=>{const value=status();chrome.runtime.sendMessage({type:'translationProgress',...value}).catch(()=>{});},35);
  }
})();
