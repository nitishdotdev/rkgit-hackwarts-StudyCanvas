// ============================================================
//  StudyCanvas – notes-script.js  v2.0
//  IndexedDB storage · Lazy loading · Backup/Restore
// ============================================================

/* ── SUBJECTS ── */
const SUBJECTS = [
  {id:'math',   label:'Mathematics', color:'#ef4444'},
  {id:'physics',label:'Physics',     color:'#f97316'},
  {id:'chem',   label:'Chemistry',   color:'#eab308'},
  {id:'bio',    label:'Biology',     color:'#22c55e'},
  {id:'english',label:'English',     color:'#3b82f6'},
  {id:'history',label:'History',     color:'#8b5cf6'},
  {id:'cs',     label:'Comp. Sci',   color:'#06b6d4'},
  {id:'other',  label:'Other',       color:'#64748b'},
];
const getSub = id => SUBJECTS.find(s=>s.id===id) || SUBJECTS[SUBJECTS.length-1];

/* ── STATE ── */
let allNotes     = [];
let shownCount   = 0;
const PAGE_SIZE  = 12;
let currentTheme = localStorage.getItem('sc_theme') || 'light';
let penWidth     = parseInt(localStorage.getItem('sc_pen') || '3');
let textSize     = parseInt(localStorage.getItem('sc_text_size') || '15');
let activeFilter = 'all';
let currentSearch= '';
let selectedSub  = 'other';
let pendingDeleteId = null;

/* ── IndexedDB ── */
let db = null;
const DB_NAME    = 'studycanvas_db';
const DB_VERSION = 1;
const NOTES_STORE  = 'notes';
const CANVAS_STORE = 'canvases';

function openDB(){
  return new Promise((res,rej)=>{
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if(!db.objectStoreNames.contains(NOTES_STORE))
        db.createObjectStore(NOTES_STORE, {keyPath:'id'});
      if(!db.objectStoreNames.contains(CANVAS_STORE))
        db.createObjectStore(CANVAS_STORE, {keyPath:'id'});
    };
    req.onsuccess = e => { db = e.target.result; res(db); };
    req.onerror   = () => rej(req.error);
  });
}

function dbGet(store, key){
  return new Promise((res,rej)=>{
    const tx = db.transaction(store,'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => res(req.result);
    req.onerror   = () => rej(req.error);
  });
}

function dbPut(store, value){
  return new Promise((res,rej)=>{
    const tx = db.transaction(store,'readwrite');
    const req = tx.objectStore(store).put(value);
    req.onsuccess = () => res();
    req.onerror   = () => rej(req.error);
  });
}

function dbDelete(store, key){
  return new Promise((res,rej)=>{
    const tx = db.transaction(store,'readwrite');
    const req = tx.objectStore(store).delete(key);
    req.onsuccess = () => res();
    req.onerror   = () => rej(req.error);
  });
}

function dbGetAll(store){
  return new Promise((res,rej)=>{
    const tx = db.transaction(store,'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => res(req.result);
    req.onerror   = () => rej(req.error);
  });
}

async function loadAllNotes(){
  const stored = await dbGetAll(NOTES_STORE);
  allNotes = stored.map(coerceNote).filter(Boolean);
  allNotes.sort((a,b) => new Date(b.modified||b.date) - new Date(a.modified||a.date));
}

async function saveNote(note){
  await dbPut(NOTES_STORE, note);
}

async function deleteNoteData(id){
  await dbDelete(NOTES_STORE, id);
  await dbDelete(CANVAS_STORE, id);
}

/* ── MIGRATE from old localStorage ── */
async function migrateFromLocalStorage(){
  let legacy;
  try{ legacy=JSON.parse(localStorage.getItem('sc_notes')||'[]'); }catch(e){ return; }
  if(!Array.isArray(legacy) || !legacy.length) return;
  const copied=new Set();
  for(const raw of legacy){
    const note=coerceNote(raw);
    if(!note) continue;
    try{
      let ok=true;
      const canvasRaw=localStorage.getItem('sc_canvas_'+note.id);
      if(canvasRaw){
        const canvas=validateCanvasForImport({id:note.id, data:JSON.parse(canvasRaw)});
        if(canvas) await dbPut(CANVAS_STORE, canvas); else ok=false;   // keep the original if it cannot be validated
      }
      if(ok){ await dbPut(NOTES_STORE, note); copied.add(String(note.id)); }
    }catch(e){ console.warn('Legacy note not migrated', e); }
  }
  for(const raw of legacy){
    if(copied.has(String(raw && raw.id))) localStorage.removeItem('sc_canvas_'+raw.id);
  }
  if(copied.size===legacy.length) localStorage.removeItem('sc_notes');
}

/* ── DOM REFS ── */
const body         = document.body;
const pages        = document.querySelectorAll('.page');
const navItems     = document.querySelectorAll('.nav-item');
const themeToggle  = document.getElementById('theme-toggle');
const emptyState   = document.getElementById('empty-state');
const notesGrid    = document.getElementById('notes-grid');
const fabBtn       = document.getElementById('fab-btn');
const searchInput  = document.getElementById('search-input');
const searchClear  = document.getElementById('search-clear');
const loadMoreBtn  = document.getElementById('load-more');
const settingsBack = document.getElementById('settings-back');
const themeRadios  = document.querySelectorAll('input[name="theme"]');
const penSlider    = document.getElementById('pen-slider');
const penLabelEl   = document.getElementById('pen-label');
const clearBtn     = document.getElementById('clear-btn');

/* ── ROUTING ── */
function showPage(name){
  pages.forEach(p=>p.classList.remove('active'));
  document.getElementById('page-'+name).classList.add('active');
  if(name==='settings') updateStorageInfo();
}
navItems.forEach(item=>item.addEventListener('click',()=>{
  const t=item.dataset.page; showPage(t);
  navItems.forEach(n=>n.classList.toggle('active',n.dataset.page===t));
}));
settingsBack.addEventListener('click',()=>showPage('home'));

/* ── THEME ── */
function applyTheme(theme){
  currentTheme=theme;
  if(theme==='system') theme=window.matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light';
  body.className=theme==='dark'?'dark-theme':'light-theme';
  localStorage.setItem('sc_theme',currentTheme);
  themeRadios.forEach(r=>{r.checked=r.value===currentTheme;});
  updateAllSliderFills();
}
themeToggle.addEventListener('click',()=>{
  const next=currentTheme==='dark'?'light':'dark';
  applyTheme(next);
});
themeRadios.forEach(r=>r.addEventListener('change',()=>{
  if(r.checked) applyTheme(r.value);
}));

/* ── TEXT SIZE ── */
const textSizeSlider = document.getElementById('text-size-slider');
const textSizeVal    = document.getElementById('text-size-val');
function applyTextSize(sz){
  textSize=sz;
  document.documentElement.style.setProperty('--app-text-size', sz+'px');
  localStorage.setItem('sc_text_size', sz);
  textSizeSlider.value=sz;
  textSizeVal.textContent=sz+'px';
  updateSliderFill(textSizeSlider);
}
textSizeSlider.addEventListener('input',()=>applyTextSize(+textSizeSlider.value));

/* ── PEN SLIDER ── */
function updateSliderFill(slider){
  const min=+slider.min,max=+slider.max,val=+slider.value;
  const pct=((val-min)/(max-min))*100;
  const a=body.classList.contains('dark-theme')?'#38bdf8':'#0ea5e9';
  const t=body.classList.contains('dark-theme')?'#334155':'#e2e8f0';
  slider.style.background=`linear-gradient(to right,${a} 0%,${a} ${pct}%,${t} ${pct}%)`;
}
function updateAllSliderFills(){
  document.querySelectorAll('.settings-slider').forEach(updateSliderFill);
}

penSlider.value=penWidth; penLabelEl.textContent=penWidth;
penSlider.addEventListener('input',()=>{
  penWidth=+penSlider.value;
  penLabelEl.textContent=penWidth;
  localStorage.setItem('sc_pen',penWidth);
  updateSliderFill(penSlider);
});
document.getElementById('pen-reset').addEventListener('click',()=>{
  penWidth=3; penSlider.value=3; penLabelEl.textContent=3;
  localStorage.setItem('sc_pen',3); updateSliderFill(penSlider);
  toast('Pen width reset to 3px');
});

/* ── STORAGE INFO ── */
async function updateStorageInfo(){
  const el=document.getElementById('storage-detail');
  const count=`${allNotes.length} note${allNotes.length!==1?'s':''}`;
  try{
    const est=await navigator.storage?.estimate?.();
    if(est && typeof est.usage==='number'){
      el.textContent=`${count} · about ${(est.usage/1048576).toFixed(1)} MB used by StudyCanvas in this browser`;
      return;
    }
  }catch(e){}
  el.textContent=`${count} · stored in this browser on this device`;
}

/* ── UTILS ── */
function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
const isSafeId = v => typeof v==='string' && /^[\w.-]{1,64}$/.test(v);

/* ── RECORD HANDLING ──
   coerceNote: lenient. Used for notes already on this device so nothing is hidden or dropped
   (unknown fields are kept).
   validate*ForImport: strict. Used for backup files; malformed records are skipped and counted. */
const MAX_TITLE=60, MAX_PAGES=200, MAX_PAGE_CHARS=12*1024*1024, MAX_IMPORT_BYTES=25*1024*1024, MAX_IMPORT_NOTES=1000;
const IMAGE_URL=/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const SUBJECT_IDS=new Set(SUBJECTS.map(s=>s.id));
const isPlainObject=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const idString=v=>(typeof v==='number' && Number.isFinite(v))?String(v):v;
const isoOr=(v,fallback)=>(typeof v==='string' && !Number.isNaN(Date.parse(v)))?v:fallback;
function cleanTitle(t){
  const s=(typeof t==='string'?t:'').replace(/[\u0000-\u001F\u007F]/g,'').trim().slice(0,MAX_TITLE);
  return s||'Untitled Note';
}
function coerceNote(raw){
  if(!isPlainObject(raw)) return null;
  const id=idString(raw.id);
  if(typeof id!=='string' || !id) return null;
  const date=isoOr(raw.date,new Date().toISOString());
  return {...raw, id, title:cleanTitle(raw.title),
          subject:SUBJECT_IDS.has(raw.subject)?raw.subject:'other',
          date, modified:isoOr(raw.modified,date),
          pages:(Number.isInteger(raw.pages)&&raw.pages>0)?raw.pages:1};
}
function validateNoteForImport(raw){
  if(!isPlainObject(raw) || !isSafeId(idString(raw.id))) return null;
  if(typeof raw.title!=='string' || !raw.title.trim()) return null;
  if(raw.pages!==undefined && !(Number.isInteger(raw.pages) && raw.pages>0 && raw.pages<=MAX_PAGES)) return null;
  const note=coerceNote(raw);
  return {id:note.id, title:note.title, subject:note.subject, date:note.date, modified:note.modified, pages:note.pages};
}
function validateCanvasForImport(raw){
  if(!isPlainObject(raw) || !isSafeId(idString(raw.id))) return null;
  const d=raw.data;
  if(!isPlainObject(d) || !Array.isArray(d.pages) || d.pages.length<1 || d.pages.length>MAX_PAGES) return null;
  for(const p of d.pages){
    if(p!==null && (typeof p!=='string' || p.length>MAX_PAGE_CHARS || !IMAGE_URL.test(p))) return null;
  }
  const curPage=(Number.isInteger(d.curPage) && d.curPage>=0 && d.curPage<d.pages.length)?d.curPage:0;
  return {id:idString(raw.id), data:{pages:d.pages.slice(), curPage}};
}
function fmtDate(iso){
  const d=new Date(iso),now=new Date(),diff=now-d;
  if(diff<60000)return'Just now';
  if(diff<3600000)return Math.floor(diff/60000)+'m ago';
  if(diff<86400000)return Math.floor(diff/3600000)+'h ago';
  if(diff<604800000)return Math.floor(diff/86400000)+'d ago';
  return d.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});
}

/* ── FILTER & SEARCH ── */
function getFiltered(){
  let list=[...allNotes];
  if(activeFilter!=='all') list=list.filter(n=>n.subject===activeFilter);
  if(currentSearch) list=list.filter(n=>
    n.title.toLowerCase().includes(currentSearch)||
    getSub(n.subject).label.toLowerCase().includes(currentSearch)
  );
  return list;
}

/* ── RENDER ── */
function renderNotes(reset=true){
  const filtered=getFiltered();
  if(reset){ shownCount=0; notesGrid.replaceChildren(); }
  if(!filtered.length){
    emptyState.style.display='flex';
    loadMoreBtn.style.display='none';
    return;
  }
  emptyState.style.display='none';
  const slice=filtered.slice(shownCount, shownCount+PAGE_SIZE);
  slice.forEach(n=>notesGrid.appendChild(buildNoteCard(n)));
  shownCount+=slice.length;
  loadMoreBtn.style.display=shownCount<filtered.length?'block':'none';
}

function openNote(id){ window.location.href='canvas.html?id='+encodeURIComponent(id); }

function iconButton(className,label,glyph){
  const b=document.createElement('button');
  b.type='button'; b.className=className; b.title=label;
  b.setAttribute('aria-label',label);
  b.textContent=glyph;
  return b;
}

function buildNoteCard(n){
  const sub=getSub(n.subject);
  const card=document.createElement('div');
  card.className='note-card';
  card.tabIndex=0;
  card.setAttribute('role','button');
  card.setAttribute('aria-label',`Open note: ${n.title}`);

  const thumb=document.createElement('div');
  thumb.className='note-card__thumb';
  thumb.style.borderTop=`3px solid ${sub.color}`;
  const placeholder=document.createElement('div');
  placeholder.className='note-card__thumb-empty';
  const actions=document.createElement('div');
  actions.className='note-card__actions';
  const renameBtn=iconButton('nca-btn nca-rename','Rename note','✏️');
  const deleteBtn=iconButton('nca-btn nca-delete','Delete note','🗑️');
  actions.append(renameBtn,deleteBtn);
  thumb.append(placeholder,actions);

  const body=document.createElement('div');
  body.className='note-card__body';
  const badge=document.createElement('span');
  badge.className='note-card__sub';
  badge.textContent=sub.label;
  badge.style.background=sub.color+'1a';
  const title=document.createElement('p');
  title.className='note-card__title';
  title.textContent=n.title;
  const meta=document.createElement('p');
  meta.className='note-card__meta';
  const pages=n.pages||1;
  meta.textContent=`${fmtDate(n.modified||n.date)} · ${pages} page${pages!==1?'s':''}`;
  body.append(badge,title,meta);
  card.append(thumb,body);

  // First-page preview is read only for cards that are actually rendered.
  dbGet(CANVAS_STORE,n.id).then(rec=>{
    const url=rec&&rec.data&&Array.isArray(rec.data.pages)?rec.data.pages[0]:null;
    if(typeof url==='string' && IMAGE_URL.test(url)){
      const img=document.createElement('img');
      img.alt=''; img.loading='lazy'; img.src=url;
      placeholder.replaceWith(img);
    }
  }).catch(()=>{});

  card.addEventListener('click',e=>{
    if(!e.target.closest('.note-card__actions')) openNote(n.id);
  });
  card.addEventListener('keydown',e=>{
    if(e.target!==card) return;
    if(e.key==='Enter'||e.key===' '){ e.preventDefault(); openNote(n.id); }
  });
  renameBtn.addEventListener('click',e=>{
    e.stopPropagation();
    const next=prompt('Rename note:', n.title);
    if(next && next.trim()){
      n.title=cleanTitle(next); n.modified=new Date().toISOString();
      saveNote(n).then(()=>{ renderNotes(); toast('Note renamed'); })
                 .catch(()=>toast('Could not rename this note'));
    }
  });
  deleteBtn.addEventListener('click',e=>{
    e.stopPropagation();
    openDeleteConfirm(n.id,n.title);
  });
  return card;
}

loadMoreBtn.addEventListener('click',()=>renderNotes(false));

/* ── DELETE CONFIRM ── */
function openDeleteConfirm(id,title){
  pendingDeleteId=id;
  document.getElementById('del-note-name').textContent=title;
  document.getElementById('delete-modal').classList.add('show');
}
document.getElementById('del-cancel').addEventListener('click',()=>{
  document.getElementById('delete-modal').classList.remove('show');
  pendingDeleteId=null;
});
document.getElementById('del-confirm').addEventListener('click',async()=>{
  if(!pendingDeleteId)return;
  await deleteNoteData(pendingDeleteId);
  allNotes=allNotes.filter(n=>n.id!==pendingDeleteId);
  pendingDeleteId=null;
  document.getElementById('delete-modal').classList.remove('show');
  renderNotes();
  toast('Note deleted permanently');
});

/* ── NEW NOTE MODAL ── */
function selSubject(sid){
  selectedSub=sid;
  document.querySelectorAll('.subject-chip').forEach(c=>c.classList.toggle('active',c.dataset.sid===sid));
}
document.querySelectorAll('.subject-chip').forEach(c=>c.addEventListener('click',()=>selSubject(c.dataset.sid)));
selSubject('other');

fabBtn.addEventListener('click',()=>{
  document.getElementById('nn-title').value='';
  selSubject('other');
  document.getElementById('new-note-modal').classList.add('show');
  setTimeout(()=>document.getElementById('nn-title').focus(),120);
});
document.getElementById('nn-cancel').addEventListener('click',()=>
  document.getElementById('new-note-modal').classList.remove('show')
);
document.getElementById('nn-create').addEventListener('click',createNote);
document.getElementById('nn-title').addEventListener('keydown',e=>{
  if(e.key==='Enter')createNote();
  if(e.key==='Escape')document.getElementById('new-note-modal').classList.remove('show');
});

async function createNote(){
  const title=cleanTitle(document.getElementById('nn-title').value);
  const now=new Date().toISOString();
  const note={id:Date.now().toString(),title,subject:selectedSub,date:now,modified:now,pages:1};
  await saveNote(note);
  allNotes.unshift(note);
  document.getElementById('new-note-modal').classList.remove('show');

  openNote(note.id);
}

/* ── SEARCH ── */
searchInput.addEventListener('input',()=>{
  currentSearch=searchInput.value.toLowerCase().trim();
  searchClear.style.display=currentSearch?'block':'none';
  renderNotes();
});
searchClear.addEventListener('click',()=>{
  searchInput.value=''; currentSearch='';
  searchClear.style.display='none';
  renderNotes();
});

/* ── FILTER CHIPS ── */
document.getElementById('filter-chips').addEventListener('click',e=>{
  const chip=e.target.closest('.chip'); if(!chip)return;
  document.querySelectorAll('.chip').forEach(c=>c.classList.remove('active'));
  chip.classList.add('active');
  activeFilter=chip.dataset.sub;
  renderNotes();
});

/* ── BACKUP & EXPORT ── */
document.getElementById('backup-btn').addEventListener('click',()=>
  document.getElementById('backup-modal').classList.add('show')
);
document.getElementById('bk-close').addEventListener('click',()=>
  document.getElementById('backup-modal').classList.remove('show')
);

// Export JSON
async function exportJSON(){
  const canvases=await dbGetAll(CANVAS_STORE);
  const backup={version:'2.0',exported:new Date().toISOString(),notes:allNotes,canvases};
  const blob=new Blob([JSON.stringify(backup)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download=`studycanvas_backup_${Date.now()}.json`;
  a.click(); URL.revokeObjectURL(url);
  toast('✅ Backup exported successfully');
}

document.getElementById('bk-json').addEventListener('click',exportJSON);
document.getElementById('export-json-btn').addEventListener('click',exportJSON);

// Import JSON — strict validation. A note that exists here with the same or a newer
// timestamp is kept as it is; nothing on this device is deleted by an import.
async function importJSON(file){
  try{
    if(!file) return;
    if(file.size>MAX_IMPORT_BYTES) throw new Error('The file is larger than 25 MB.');
    let data;
    try{ data=JSON.parse(await file.text()); }
    catch(e){ throw new Error('The file is not valid JSON.'); }
    if(!isPlainObject(data) || !Array.isArray(data.notes)) throw new Error('This is not a StudyCanvas backup.');
    if(data.notes.length>MAX_IMPORT_NOTES) throw new Error(`A backup can hold at most ${MAX_IMPORT_NOTES} notes.`);

    const incoming=new Map();
    let invalid=0;
    for(const raw of data.notes){
      const note=validateNoteForImport(raw);
      if(note) incoming.set(note.id,note); else invalid++;
    }
    const canvases=new Map();
    for(const raw of (Array.isArray(data.canvases)?data.canvases:[])){
      const canvas=validateCanvasForImport(raw);
      if(canvas && incoming.has(canvas.id)) canvases.set(canvas.id,canvas); else invalid++;
    }

    const existing=new Map((await dbGetAll(NOTES_STORE)).map(n=>[String(n.id),n]));
    let added=0, updated=0, keptLocal=0;
    for(const [id,note] of incoming){
      const local=existing.get(id);
      if(local && Date.parse(local.modified||local.date||0) >= Date.parse(note.modified)){ keptLocal++; continue; }
      await dbPut(NOTES_STORE,note);
      if(canvases.has(id)) await dbPut(CANVAS_STORE,canvases.get(id));
      if(local) updated++; else added++;
    }

    await loadAllNotes();
    renderNotes();
    document.getElementById('backup-modal').classList.remove('show');
    const parts=[`${added} added`];
    if(updated)   parts.push(`${updated} updated`);
    if(keptLocal) parts.push(`${keptLocal} kept (this device has a newer copy)`);
    if(invalid)   parts.push(`${invalid} invalid item${invalid>1?'s':''} skipped`);
    toast('Backup restored: '+parts.join(', '));
  }catch(e){
    toast('Backup not restored. '+(e.message||'The file could not be read.'));
  }
}

document.getElementById('bk-import-input').addEventListener('change',function(){
  if(this.files[0]) importJSON(this.files[0]);
  this.value='';
});
document.getElementById('import-json-input').addEventListener('change',function(){
  if(this.files[0]) importJSON(this.files[0]);
  this.value='';
});

/* ── CLEAR ALL ── */
clearBtn.addEventListener('click',()=>document.getElementById('clear-modal').classList.add('show'));
document.getElementById('modal-cancel').addEventListener('click',()=>
  document.getElementById('clear-modal').classList.remove('show')
);
document.getElementById('modal-confirm').addEventListener('click',async()=>{
  for(const n of allNotes){
    await dbDelete(NOTES_STORE,n.id);
    await dbDelete(CANVAS_STORE,n.id);
  }
  allNotes=[];
  renderNotes();  updateStorageInfo();
  document.getElementById('clear-modal').classList.remove('show');
  toast('All data cleared');
});

/* ── TOAST ── */
const toastEl=document.getElementById('sc-toast');
let toastT;
function toast(msg,dur=2500){
  toastEl.textContent=msg;
  toastEl.classList.add('show');
  clearTimeout(toastT);
  toastT=setTimeout(()=>toastEl.classList.remove('show'),dur);
}

/* ── REFRESH ON RETURN ── */
document.addEventListener('visibilitychange',async()=>{
  if(document.visibilityState==='visible'){
    await loadAllNotes();
    renderNotes();
  }
});

/* ── INIT ── */
async function init(){
  await openDB();
  await migrateFromLocalStorage();
  await loadAllNotes();
  applyTheme(currentTheme);
  applyTextSize(textSize);
  penSlider.value=penWidth; penLabelEl.textContent=penWidth;
  updateAllSliderFills();
  renderNotes();

}

init().catch(console.error);
