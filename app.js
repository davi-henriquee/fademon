(function(){
'use strict';
const E=window.FMX,D=E.D,$=s=>document.querySelector(s),KEY='fade-mon-x-save-v1',BACKUP_DB='fade-mon-x-backup-v1',BACKUP_LAST='fade-mon-x-backup-last',BACKUP_WEEK=7*24*60*60*1000;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString('pt-BR'), money=n=>'¥ '+fmt(n), mon=id=>E.byId[id];
const typeIcon={Fogo:'◆',Água:'◕',Planta:'✦',Elétrico:'ϟ',Angelical:'✧',Escuridão:'☾',Dragão:'◈',Psíquico:'◎',Normal:'●'};
const colors={Fogo:'#df7856',Água:'#559bbb',Planta:'#75a765',Elétrico:'#c9ad3c',Angelical:'#b390c1',Escuridão:'#706b91',Dragão:'#6985ba',Psíquico:'#c96fba',Normal:'#939990'};
let S,loadError=false,originalSave=null,backupDirectory=null,backupDirectoryLoaded=false,backupInProgress=false,backupAutoDeferred=false;try{originalSave=localStorage.getItem(KEY);S=JSON.parse(originalSave)||E.newSave();const converted=E.migrateCatalog(S);E.migrateBossTeams(S);E.migrateRules(S);validate(S);if(converted&&originalSave&&!localStorage.getItem(KEY+'-before-v3'))localStorage.setItem(KEY+'-before-v3',originalSave);}catch(error){console.error('Save preservado; conversão interrompida:',error);S=E.newSave();loadError=true;}
// Retain already owned Mons, but retire undelivered prizes from the old rules.
migrate(S);
function migrate(s){E.migrateCatalog(s);E.migrateRules(s);E.normalizeOwnership(s);E.migrateAdventure(s);E.migrateRuins(s);E.refreshActivities(s);delete s.finalChallengeAvailable;delete s.pendingRewards;if(s.battle)E.upgradeBattle(s.battle);s.catalogRevision=3;}
let view='home',tab='map',search='',filter='Todos',box=0,selectedSlot=null,battlePanel='main',month=new Date(),selectedDay=E.today(),soundCtx;
let animating=false,presentedBattle=null;
function validate(s){if(s.version!==1||!Array.isArray(s.owned)||s.owned.length>506||!Array.isArray(s.boxes)||(s.boxes.length<500||s.boxes.length>506)||!Array.isArray(s.team)||s.team.length>6||!Number.isSafeInteger(s.coins*2)||!Number.isSafeInteger(s.xp))throw Error('Save inválido');const ids=new Set;for(const m of s.owned){if(!mon(m.species)||typeof m.uid!=='string'||ids.has(m.uid)||!Number.isInteger(m.level)||m.level<1||m.level>100||!Number.isInteger(m.xp)||m.xp<0||!Array.isArray(m.moves)||m.moves.length>E.moveSlots(m)||m.moves.some(id=>!E.byMove[id])||!Number.isInteger(m.pending)||m.pending<0)throw Error('Mon inválido');ids.add(m.uid);}const placed=[...s.team,...s.boxes.filter(Boolean)];if(new Set(placed).size!==placed.length||placed.length!==ids.size||placed.some(id=>!ids.has(id)))throw Error('Box inválida');if(!Array.isArray(s.career)||s.career.length!==11||s.career.some(x=>!Number.isInteger(x.wins)||x.wins<0||x.wins>10)||!s.calendar||!Array.isArray(s.discovered))throw Error('Progresso inválido');if(s.battle){const b=s.battle;if(!['career','boss','wild','training','suburb','tournament','rematch','ruins'].includes(b.mode)||!Array.isArray(b.player)||!Array.isArray(b.enemy)||b.player.length>6||b.enemy.length>6||!b.player.length||!b.enemy.length||!Number.isInteger(b.pi)||!Number.isInteger(b.ei)||!b.player[b.pi]||!b.enemy[b.ei]||!Array.isArray(b.logs))throw Error('Batalha inválida');for(const m of [...b.player,...b.enemy])if(!mon(m.species)||!Number.isFinite(m.hp)||m.hp<0||!m.stats||!Number.isFinite(m.stats.hp)||!m.status||!Array.isArray(m.moves)||m.moves.some(id=>!E.byMove[id])||!m.pp||!Array.isArray(m.blocked))throw Error('Batalha inválida');}E.validateAdventure(s);}
function save(){if(loadError)return;try{localStorage.setItem(KEY,JSON.stringify(S));void attemptWeeklyBackup();}catch{toast('Não foi possível salvar. Exporte um backup antes de fechar.');}}
function toast(t){$('#toast').textContent=t;$('#toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('show'),4500);}
function backupPayload(){return loadError?originalSave||'{}':JSON.stringify(S,null,2);}
function downloadBackup(){const blob=new Blob([backupPayload()],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='fade.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function backupStore(value){return new Promise((resolve,reject)=>{if(!window.indexedDB)return reject(Error('IndexedDB indisponível'));const request=indexedDB.open(BACKUP_DB,1);request.onupgradeneeded=()=>request.result.createObjectStore('settings');request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,tx=db.transaction('settings',value===undefined?'readonly':'readwrite'),store=tx.objectStore('settings'),operation=value===undefined?store.get('directory'):store.put(value,'directory');operation.onsuccess=()=>resolve(operation.result);operation.onerror=()=>reject(operation.error);tx.oncomplete=()=>db.close();tx.onerror=()=>{db.close();reject(tx.error);};};});}
async function writeBackup(handle,askPermission=false){if(!handle)return false;let permission=await handle.queryPermission({mode:'readwrite'});if(permission!=='granted'&&askPermission)permission=await handle.requestPermission({mode:'readwrite'});if(permission!=='granted')return false;const file=await handle.getFileHandle('fade.json',{create:true}),writable=await file.createWritable();await writable.write(backupPayload());await writable.close();localStorage.setItem(BACKUP_LAST,new Date().toISOString());backupAutoDeferred=false;return true;}
async function loadBackupDirectory(){try{backupDirectory=await backupStore();}catch(error){console.warn('Pasta de backup indisponível:',error);}finally{backupDirectoryLoaded=true;void attemptWeeklyBackup();}}
async function configureBackupDirectory(){if(!window.showDirectoryPicker){downloadBackup();toast('Este navegador não permite escolher uma pasta. O backup fade.json foi baixado.');return false;}try{const handle=await window.showDirectoryPicker({id:'fade-mon-x-backup',mode:'readwrite'});await backupStore(handle);backupDirectory=handle;backupDirectoryLoaded=true;backupAutoDeferred=false;const written=await writeBackup(handle,true);if(written){toast(`Backup configurado em ${handle.name}\\fade.json.`);settings();}return written;}catch(error){if(error?.name!=='AbortError'){console.error(error);toast('Não foi possível configurar a pasta de backup.');}return false;}}
async function manualBackup(){if(!window.showDirectoryPicker){downloadBackup();toast('Backup fade.json baixado.');return;}if(!backupDirectoryLoaded){try{backupDirectory=await backupStore();}catch{}backupDirectoryLoaded=true;}if(!backupDirectory){await configureBackupDirectory();return;}backupInProgress=true;try{if(await writeBackup(backupDirectory,true)){toast(`Backup salvo em ${backupDirectory.name}\\fade.json.`);settings();}else toast('Autorize novamente a pasta de backup nas configurações.');}catch(error){console.error(error);toast('Não foi possível gravar fade.json na pasta configurada.');}finally{backupInProgress=false;}}
async function attemptWeeklyBackup(){if(loadError||!backupDirectoryLoaded||!backupDirectory||backupInProgress||backupAutoDeferred)return;const last=Date.parse(localStorage.getItem(BACKUP_LAST)||'');if(Number.isFinite(last)&&Date.now()-last<BACKUP_WEEK)return;backupInProgress=true;try{if(await writeBackup(backupDirectory,false))toast('Backup semanal atualizado em fade.json.');else {backupAutoDeferred=true;toast('Backup semanal pendente: abra as configurações e autorize a pasta novamente.');}}catch(error){console.warn('Backup semanal adiado:',error);backupAutoDeferred=true;toast('Backup semanal pendente: confira a pasta nas configurações.');}finally{backupInProgress=false;}}
function backupStatus(){const last=Date.parse(localStorage.getItem(BACKUP_LAST)||''),when=Number.isFinite(last)?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(last)):'ainda não realizado';if(!window.showDirectoryPicker)return 'Backup direto em pasta não suportado neste navegador; o arquivo será baixado.';if(!backupDirectoryLoaded)return 'Verificando a pasta configurada…';return backupDirectory?`Pasta selecionada: ${esc(backupDirectory.name)} · último backup: ${when}.`:`Pasta ainda não configurada · último backup: ${when}.`;}
function beep(){if(!S.settings?.sound)return;try{soundCtx??=new (window.AudioContext||window.webkitAudioContext)();const o=soundCtx.createOscillator(),g=soundCtx.createGain();o.type='square';o.frequency.value=420;g.gain.setValueAtTime(.025,soundCtx.currentTime);g.gain.exponentialRampToValueAtTime(.001,soundCtx.currentTime+.08);o.connect(g);g.connect(soundCtx.destination);o.start();o.stop(soundCtx.currentTime+.09);}catch{}}
function faintChime(){if(!S.settings?.sound)return;try{soundCtx??=new (window.AudioContext||window.webkitAudioContext)();[494,392,294,196].forEach((hz,i)=>{const o=soundCtx.createOscillator(),g=soundCtx.createGain(),t=soundCtx.currentTime+i*.11;o.type='square';o.frequency.setValueAtTime(hz,t);o.frequency.exponentialRampToValueAtTime(hz*.82,t+.1);g.gain.setValueAtTime(.045,t);g.gain.exponentialRampToValueAtTime(.001,t+.13);o.connect(g);g.connect(soundCtx.destination);o.start(t);o.stop(t+.14);});}catch{}}
const own=id=>S.owned.find(m=>m.uid===id);
const button=(text,action,attrs='',cls='')=>`<button class="btn ${cls}" data-action="${action}" ${attrs}>${text}</button>`;
const badge=t=>`<span class="type" style="--type:${colors[t]||colors.Normal}">${typeIcon[t]||'●'} ${esc(t)}</span>`;
function sprite(id,cls=''){const m=mon(id);return `<canvas width="96" height="96" class="sprite ${cls}" role="img" aria-label="${esc(m.name)}" data-sprite="${esc(m.image)}"></canvas>`;}
const spriteCache=new Map();
function paint(){document.querySelectorAll('canvas[data-sprite]').forEach(c=>{let src=c.dataset.sprite;function draw(img){if(!c.isConnected)return;const ctx=c.getContext('2d');ctx.imageSmoothingEnabled=false;const r=Math.min(92/img.width,92/img.height);ctx.clearRect(0,0,96,96);ctx.drawImage(img,(96-img.width*r)/2,(96-img.height*r)/2,img.width*r,img.height*r);}if(spriteCache.has(src)){const img=spriteCache.get(src);if(img.complete&&img.naturalWidth)draw(img);else img.addEventListener('load',()=>draw(img),{once:true});}else {const img=new Image();spriteCache.set(src,img);img.onload=()=>draw(img);img.onerror=()=>{img.onerror=null;img.src='assets/unknown.svg';};img.src=src;}});}
function xpbar(m){return mon(m.species).rarity==='Lendário'?'<div class="legend">✦ LENDÁRIO ✦</div>':`<div class="xp-caption"><span>EXP</span><span>${m.level===100?'MÁXIMO':`${m.xp} / ${m.level+4}`}</span></div><div class="bar xp"><i style="width:${m.level===100?100:m.xp/(m.level+4)*100}%"></i></div>`;}
function heading(k,title,desc,side=''){return `<div class="section-head"><div><div class="eyebrow">${k}</div><h1>${title}</h1><p>${desc}</p></div>${side}</div>`;}
function modal(html,cls=''){$('#modal').className=cls;$('#modal').innerHTML=`<div class="modal-top"><span class="eyebrow">FADE MON X</span><button class="icon-btn" data-action="close" aria-label="Fechar janela">×</button></div>${html}`;if(!$('#modal').open)$('#modal').showModal();paint();}
function close(){if($('#modal').classList.contains('welcome-dialog')&&!S.welcomeSeen){S.welcomeSeen=true;save();}$('#modal').close();}
function render(){
 if(loadError){$('#app').innerHTML='<section class="panel save-recovery"><h1>Seu save foi preservado.</h1><p>Não foi possível abrir este progresso com segurança. Importe um backup válido para continuar.</p>'+button('Abrir configurações e backup','settings')+'</section>';return;}
 if(E.refreshActivities(S))save();
 if(S.battle)view='battle';
 const body=S.battle?battleHTML():view==='home'?P.home():view==='shop'?P.shop():view==='battle'?P.explore():view==='mons'?P.collection():view==='dex'?P.dex():view==='inventory'?P.inventory():P.journal();
 $('#app').innerHTML=P.shell(body);
 paint();
}
function shopHTML(){return P.shop();}
function battleHome(){return P.explore();}
function monsHTML(){return P.collection();}
function boxHTML(){return P.collection();}
function dexHTML(){return P.dex();}
function inventoryHTML(){return P.inventory();}
const tasks=[['devotional','Devocional','#d66565'],['study','Estudos','#dbb74e'],['sleep','Sono','#9c79be'],['water','Hidratação','#6aa4d4'],['diet','Dieta','#74a56c'],['workout','Treino','#343b3e']];
function taskHelp(key){
 const entry=window.FMX_DAILY_HELP?.[key];if(!entry)return '';
 return `<button type="button" class="task-info-button" popovertarget="task-info-${key}" aria-label="Informações sobre ${esc(entry.label)}" title="Informações sobre ${esc(entry.label)}">i</button><section id="task-info-${key}" class="task-info-popover" popover="auto" role="dialog" aria-labelledby="task-info-title-${key}" aria-describedby="task-info-copy-${key}"><div class="task-info-heading"><span class="eyebrow">META DIÁRIA</span><button type="button" class="icon-btn" popovertarget="task-info-${key}" popovertargetaction="hide" aria-label="Fechar informação">×</button></div><h3 id="task-info-title-${key}">${esc(entry.label)}</h3><p id="task-info-copy-${key}">${esc(entry.text)}</p></section>`;
}
function dateState(d){return S.calendar[d]||{tasks:{},claimed:[],star:false};}
const weekLabels=['SEG','TER','QUA','QUI','SEX','SÁB','DOM'];
function calendarOffset(date){return (date.getDay()+6)%7;}
function calendarHTML(){return P.journal();}
function growthInfo(m){const g=E.growthNext(m);return `<section class="growth-panel"><h3>Ganho por nível</h3><p class="hint">${m.level>=100?'Nível máximo: não há mais crescimento.':mon(m.species).rarity==='Lendário'?'Lendário: atributos fixos.':`Próximo nível (${m.level} → ${m.level+1}), sem bônus de pedra.`}</p><div class="stat-grid"><div>ATAQUE<b>+${fmt(g.atk)}</b></div><div>HP<b>+${fmt(g.hp)}</b></div><div>VELOCIDADE<b>+${fmt(g.speed)}</b></div></div></section>`;}
function conditionBadges(m,b){return E.conditions(m,b.round,b).map(s=>`<span class="condition condition-${s.code==='+'?'healing':s.code.toLowerCase()}" title="${esc(s.label)}" aria-label="${esc(s.label)}">${s.code}</span>`).join('');}

function matchupBadge(actor,target,move=null){
 const x=E.effectiveness(actor,target,move);if(x<=1)return '';
 return `<span class="matchup favorable ${x===3?'triple':''}" title="Vantagem elemental: ${x}× de dano, antes de crítico, proteção e outros efeitos." aria-label="Vantagem elemental: ${x} vezes">${x}×</span>`;
}
function movePreview(b,actor,move){
 if(!move.all)return matchupBadge(actor,E.active(b,'enemy'),move);
 const targets=E.alive(b,'enemy').filter(({m})=>E.effectiveness(actor,m,move)>1);
 return targets.length?`<span class="area-preview">${targets.map(({m})=>`<span class="area-target">${esc(mon(m.species).name)} ${matchupBadge(actor,m,move)}</span>`).join('')}</span>`:'';
}
function profileHTML(m){return P.profile(m);}
function detail(uid){const m=own(uid);if(!m||S.battle)return;const d=mon(m.species),isActive=S.team.includes(uid),locked=E.lockReason(S,uid);modal(`${profileHTML(m)}${A.equipment(m)}<div class="detail-actions">${isActive&&m.level<100&&d.rarity!=='Lendário'?`<label>XP disponível: ${S.xp}<input id="apply-amount" type="number" min="1" max="${Math.max(1,S.xp)}" value="1"></label>${button('Aplicar XP','apply-xp',`data-uid="${uid}" ${S.xp<=0?'disabled':''}`,'primary')}`:''}${(isActive||S.tournament?.status==='active'&&S.tournament.members.some(x=>x.uid===uid))&&E.canEvolve(m)?button('✦ Evoluir','evolve',`data-uid="${uid}"`,'primary'):''}${m.pending?button(`Aprender movimento (${m.pending})`,'learn',`data-uid="${uid}" ${locked?'disabled':''}`):''}${!isActive?button(E.saleValue(m)===null?'Venda sem preço definido':'Vender por '+money(E.saleValue(m)),'sell',`data-uid="${uid}" ${E.saleValue(m)===null||locked?'disabled':''}`):''}${button(isActive?'Armazenar':locked?'Indisponível':'Ativar na equipe',isActive?'store':'activate',`data-uid="${uid}" ${locked?'disabled':''}`)}</div>`,'mon-profile-dialog');}
function learn(uid){const m=own(uid);if(!m?.pending)return;modal(`<h2>Uma nova possibilidade.</h2><p>Escolha um movimento para ${esc(mon(m.species).name)}. Você pode guardar a escolha para depois. ${E.learningQueue(m).includes('any')?'Escolha especial de Dragão: qualquer elemento.':''}</p><div class="learn-grid">${E.learnOptions(m).filter(a=>!m.moves.includes(a.id)).map(a=>`<button class="move-option" data-action="learn-pick" data-uid="${uid}" data-move="${a.id}">${badge(a.type)}<b>${esc(a.name)}</b><small>${esc(a.desc)}</small><span>${a.pp} usos</span></button>`).join('')||'<p>Todos os movimentos disponíveis já foram aprendidos.</p>'}</div>`);}
function settings(){modal(`<h2>Seu jogo. Seu progresso.</h2><p>O jogo funciona sem conta e sem conexão. Configure uma pasta local para manter uma cópia semanal do progresso.</p><div class="backup-settings panel"><span class="eyebrow">BACKUP SEMANAL</span><p>${backupStatus()}</p><small>Selecione uma vez <b>D:\\BACKUP</b>. O jogo atualizará o mesmo arquivo <b>fade.json</b> no primeiro acesso após sete dias; a versão anterior será substituída.</small></div><div class="settings-list">${button(S.settings?.sound?'Desligar sons':'Ligar sons','sound')}${button(backupDirectory?'Alterar pasta de backup':'Selecionar D:\\BACKUP','configure-backup')}${button('Salvar backup agora · fade.json','export-save')}${button('Baixar uma cópia · fade.json','download-save')}${button('Importar backup','import-save')}<input id="import-file" type="file" accept=".json" hidden></div><p class="hint">Por segurança, o navegador exige que você escolha a pasta uma vez. O backup automático ocorre quando o jogo estiver aberto ou for acessado após completar sete dias.</p><p class="hint">Horário e limite diário usam a data local do dispositivo. Uma versão somente em arquivos não pode impedir alterações no relógio ou no save.</p>${D.missingImages.length?`<p class="hint">${D.missingImages.length} espécies não têm imagem local disponível e usam um retrato provisório.</p>`:''}`);}
function trainerProfile(){const r=E.migrateRecovery(S);modal(`<section class="trainer-recovery"><span class="eyebrow">PERFIL DO TREINADOR</span><h2>Você</h2><p>Recuperações sem limite anual.</p>${r.critical?(()=>{const p=E.recoveryProgress(S);return `<div class="trainer-critical"><b>${esc(r.critical.name)} em Estado Crítico</b><span>${p.clean}/10 dias limpos · ${p.perfect}/5 dias perfeitos</span></div>`;})():''}<button class="profile-collection-card memorial-link" data-action="memorial"><span class="profile-collection-icon">✦</span><div><small>MEMORIAL</small><b>${r.memorial.length} ${r.memorial.length===1?'Mon perdido':'Mons perdidos'}</b></div><span>Ver →</span></button></section>`);}
function memorialCard(entry,progress){const m=entry.mon,d=mon(m.species),st=E.equippedStats(m),h=m.history||E.newMonHistory('unknown',true),moves=m.moves.map(id=>E.byMove[id]?.name).filter(Boolean),stone=E.items.find(x=>x.id===m.stone)?.name||'Nenhuma',lost=entry.lostOn.split('-').reverse().join('/'),canRestore=progress.eligible&&S.owned.length<506&&(S.team.length<6||S.boxes.includes(null));return `<article class="memorial-mon" tabindex="0">${sprite(m.species,'memorial-sprite')}<div class="memorial-mon-heading"><strong>${esc(d.name)}</strong><span>${E.serial(m)} · Nv. ${m.level}</span></div><div class="memorial-tooltip"><b>${esc(d.name)} · ${esc(d.rarity)} · ${esc(d.type)}</b><span>Perdido em ${lost}</span><dl><div><dt>Vida</dt><dd>${fmt(st.hp)}</dd></div><div><dt>Ataque</dt><dd>${fmt(st.atk)}</dd></div><div><dt>Velocidade</dt><dd>${fmt(st.speed)}</dd></div><div><dt>Overall</dt><dd>${E.overall(m)}</dd></div><div><dt>XP vitalício</dt><dd>${fmt(E.lifetimeXP(m))}</dd></div><div><dt>Pedra</dt><dd>${esc(stone)}</dd></div><div><dt>Vitórias</dt><dd>${fmt(h.victories||0)}</dd></div><div><dt>Nocautes</dt><dd>${fmt(h.knockouts||0)}</dd></div><div><dt>Expedições</dt><dd>${fmt(h.expeditions||0)}</dd></div></dl><p><b>Movimentos:</b> ${moves.length?moves.map(esc).join(', '):'Nenhum'}</p></div>${button(canRestore?'Ressuscitar':progress.usedThisYear?'Limite anual utilizado':progress.clean<progress.goal?`Aguardando ${progress.goal} dias`:'Sem espaço','restore-memorial',`data-uid="${m.uid}" ${canRestore?'':'disabled'}`,'memorial-restore')}</article>`;}
function memorial(){const r=E.migrateRecovery(S),progress=E.memorialProgress(S),percent=Math.min(100,progress.clean/progress.goal*100);modal(`<section class="memorial-view"><div class="memorial-title"><div><span class="eyebrow">PERFIL DO TREINADOR</span><h2>Memorial dos Mons</h2><p>As histórias perdidas permanecem vivas.</p></div><button class="memorial-info" data-action="memorial-info" aria-label="Como funciona o Memorial">i</button></div><div class="memorial-progress"><div><span>DIAS CONSECUTIVOS DE VITÓRIA</span><b>${progress.clean} / ${progress.goal}</b></div><div class="memorial-progress-bar"><i style="width:${percent}%"></i></div><small>${progress.usedThisYear?'Ressurreição anual já utilizada em '+progress.year:progress.clean>=progress.goal?'Uma ressurreição está disponível.':'Uma nova queda reinicia este contador.'}</small></div><div class="memorial-grid">${r.memorial.length?r.memorial.map(entry=>memorialCard(entry,progress)).join(''):'<div class="memorial-empty"><span>✦</span><h3>O Memorial está vazio</h3><p>Nenhum companheiro foi perdido por uma queda.</p></div>'}</div></section>`,'memorial-dialog');}
function enemyBench(b){const count=E.benchCount(b);return `<div class="enemy-bench" role="img" aria-label="Banco adversário: ${count} de 5 espaços com Mons disponíveis; o ativo não está incluído." title="Vermelho: Mon disponível no banco. Preto: espaço vazio ou Mon derrotado."><span class="bench-label">BANCO ADVERSÁRIO</span><div class="enemy-dots">${Array.from({length:5},(_,i)=>`<span class="bench-dot ${i<count?'occupied':'empty'}" aria-hidden="true"></span>`).join('')}</div></div>`;}
function defenseStatus(m,b){const counters=E.defenseCounters(m,b);return counters.length?`<span class="defense-icons">${counters.map(c=>{const label=`${c.label}: ${c.remaining} ${c.unit} restantes${c.prepared?' · preparada':''}`;return `<span class="defense-icon defense-${c.key}${c.prepared?' prepared':''}" tabindex="0" role="img" aria-label="${esc(label)}" title="${esc(label)}"><svg viewBox="0 0 32 36" aria-hidden="true"><path d="M16 2 29 7v11c0 8-9 14-13 16C12 32 3 26 3 18V7Z"/></svg><b>${c.remaining}</b><span class="defense-tooltip">${esc(label)}</span></span>`;}).join('')}</span>`:'';}
function battleStoneBadge(m,side){const stone=E.items.find(i=>i.kind==='stone'&&i.id===m.stone);if(!stone)return '';const level=stone.tier||1,label=`Pedra ${side==='enemy'?'adversária':'aliada'}: ${stone.name}. Nível ${level}.`;return `<span class="battle-stone-badge ${side}" role="img" tabindex="0" aria-label="${esc(label)}" title="${esc(label)}"><img src="${esc(stone.image)}" alt="" aria-hidden="true"><span class="battle-stone-tooltip" aria-hidden="true"><b>${esc(stone.name)}</b><small>NÍVEL ${level}</small></span></span>`;}
function battleLogHTML(b){
 const rounds=Array.isArray(b.logRounds)&&b.logRounds.length===b.logs.length?b.logRounds:b.logs.map(()=>-1),groups=new Map;
 b.logs.forEach((text,i)=>{const round=Number.isInteger(rounds[i])?rounds[i]:-1;if(!groups.has(round))groups.set(round,[]);groups.get(round).push(text);});
 return [...groups.entries()].sort((a,b)=>b[0]-a[0]).map(([round,items])=>`<section class="battle-log-round"><h4>${round>0?`RODADA ${round}`:round===0?'INÍCIO DA BATALHA':'HISTÓRICO ANTERIOR'}</h4>${[...items].reverse().map(text=>`<p>${esc(text)}</p>`).join('')}</section>`).join('');
}
function battleHTML(){const b=presentedBattle||S.battle,p=E.active(b,'player'),e=E.active(b,'enemy');const hpCard=(m,side)=>`<div class="battle-hp ${side}"><div class="combat-heading"><strong class="combat-name">${esc(mon(m.species).name)}${matchupBadge(m,side==='player'?e:p)}</strong>${defenseStatus(m,b)}<span class="combat-level">${mon(m.species).rarity==='Lendário'?'LENDÁRIO':`Nv. ${m.level}`}</span></div>${battleStoneBadge(m,side)}<div class="hp-row"><b>HP</b>${hpTrack(m.hp,m.stats.hp,m.uid)}</div><small>${fmt(m.hp)} / ${fmt(m.stats.hp)} HP</small><span class="condition-list">${conditionBadges(m,b)}</span>${side==='player'?xpbar(own(m.uid)||m):''}</div>`;
 let commands='';if(animating)commands='<div class="battle-question" role="status"><span class="eyebrow">JOGADA EM ANDAMENTO</span><h2>Acompanhe o resultado…</h2><p>Os comandos voltam ao terminar as animações.</p></div>';else if(b.done)commands=`<div class="result"><span class="eyebrow">ENCONTRO ENCERRADO</span><h2>${b.result==='win'?'Vitória!':b.result==='capture'?'Novo companheiro!':b.result==='draw'?'Empate.':b.result==='retired'?'Ruína encerrada.':'Cada derrota ensina.'}</h2><p>${esc(b.rewardText||'Treino concluído. Nenhum recurso foi alterado.')}</p>${button('Continuar →','finish-battle','','primary')}</div>`;
 else if(!b.forcePlayer&&p.status.rest)commands=`<div class="battle-question"><span class="eyebrow">RECUPERAÇÃO</span><h2>${esc(mon(p.species).name)} precisa descansar.</h2><p>${Number(p.status.rest)} rodada(s) restante(s). ${E.canSwitch(p)?'Você também pode trocar de Mon.':'A troca está bloqueada até terminar o descanso.'}</p></div><div class="main-commands">${button('Descansar esta rodada','pass-turn','','primary')}${button('Trocar','battle-panel',`data-panel="switch" ${!E.canSwitch(p)?'disabled':''}`)}</div>${battlePanel==='switch'&&E.canSwitch(p)?`<div class="switch-grid">${b.player.map((m,i)=>`<button data-action="switch" data-index="${i}" ${i===b.pi||m.hp<=0?'disabled':''}>${esc(mon(m.species).name)}</button>`).join('')}</div>`:''}`;
 else if(b.forcePlayer||battlePanel==='switch')commands=`<div class="command-heading"><h3>${b.forcePlayer?'Escolha quem entra em campo':'Trocar consome sua jogada'}</h3>${!b.forcePlayer?button('← Voltar','battle-panel','data-panel="main"'):''}</div><div class="switch-grid">${b.player.map((m,i)=>`<button data-action="switch" data-index="${i}" class="switch-option" ${i===b.pi||m.hp<=0?'disabled':''}>${sprite(m.species)}<span>${esc(mon(m.species).name)}<small>${m.hp<=0?'Derrotado':`${fmt(m.hp)} / ${fmt(m.stats.hp)} HP`}</small><span class="condition-list">${conditionBadges(m,b)}</span>${m.hp>0?matchupBadge(m,e):''}</span></button>`).join('')}</div>`;
 else if(battlePanel==='attack'){let usable=E.usable(b,'player');commands=`<div class="command-heading"><h3>Escolha um movimento</h3>${button('← Voltar','battle-panel','data-panel="main"')}</div><div class="attack-grid">${Array.from({length:E.moveSlots(p)},(_,i)=>{const id=p.moves[i],a=E.byMove[id];return a?`<button class="attack-option" data-action="attack" data-move="${id}" ${!usable.includes(id)?'disabled':''} style="--type:${colors[a.type]}"><b>${esc(a.name)}</b><span>${a.kind==='attack'?'ATAQUE':'HABILIDADE'} · ${a.type}</span><small>${esc(a.desc)}</small>${movePreview(b,p,a)}<strong>${p.blocked.includes(id)?'BLOQUEADO':`${p.pp[id]} / ${a.pp} usos`}</strong></button>`:'<div class="attack-empty">—<small>ESPAÇO VAZIO</small></div>';}).join('')}</div>${!usable.length?`<p class="hint">Os movimentos estão bloqueados ou indisponíveis, mas ainda há usos de movimentos. Troque de Mon ou aguarde a rodada. Se nenhuma das equipes tiver movimentos possíveis, será empate.</p>${button('Aguardar rodada','pass-turn')}`:''}`;}
 else commands=`<div class="battle-question"><span class="eyebrow">RODADA ${b.round+1}</span><h2>O que ${esc(mon(p.species).name)} vai fazer?</h2><p>Velocidade decide a ordem. Uma ação para cada lado.</p></div><div class="main-commands">${button('<span>⚔</span> Atacar','battle-panel','data-panel="attack"','attack-main')}${button('<span>⇄</span> Trocar','battle-panel','data-panel="switch"','switch-main')}</div>${b.mode==='wild'&&e.hp>0&&e.hp<e.stats.hp*.1?button('◉ Capturar Mon','capture','','primary capture'):''}`;
 if(b.mode==='ruins'&&b.done&&!animating&&S.ruins?.status==='active'&&b.result==='win')commands=`<div class="result"><span class="eyebrow">DESAFIO CONCLUÍDO</span><h2>Nível ${S.ruins.floor} vencido!</h2><p>Seu Mon recuperará toda a vida e os usos dos movimentos no próximo desafio.</p><div class="detail-actions">${button('Parar · '+S.ruins.floor+' XP','ruins-stop')}${button('Continuar · Nível '+E.nextRuinsLevel(S.ruins),'ruins-proceed','','primary')}</div></div>`;
 return P.battleFrame(b,commands,hpCard,p,e,animating,enemyBench(b),battleLogHTML(b));}
function syncAwards(){const b=S.battle;E.syncMonHistory(S,b);if(b.mode==='wild')for(const id of b.xpAwards||[]){const m=own(id);if(m){const before=m.level;E.grantXP(m,1);const fighter=b.player.find(x=>x.uid===id);if(fighter&&m.level!==before){const updated=E.equippedStats(m),delta=updated.hp-fighter.stats.hp;fighter.level=m.level;fighter.stats=updated;if(fighter.hp>0)fighter.hp+=delta;b.logs.push(`${mon(m.species).name} subiu para o nível ${m.level}!`);b.logRounds??=b.logs.slice(0,-1).map(()=>-1);b.logRounds.push(b.round||0);}}}b.xpAwards=[];if(!b.done||b.settled)return;b.settled=true;
 if(E.settleAdventure(S,b))return;
 if(b.mode==='training'){b.rewardText='Treino concluído. Sem ganhos nem perdas.';return;}
 if(b.result==='win'&&['career','boss'].includes(b.mode)){
  const p=S.career[b.bossIndex],reward=E.careerReward(b.bossIndex,b.mode);S.coins+=reward.coins;E.grantTeamXP(S,b,reward.xp,true,b.mode==='career'?b.lastPlayerDamageUid:null);
  const payment=`+ ${money(reward.coins)} e ${reward.xp} XP no total, divididos entre os Mons da equipe que entrou na batalha (inclusive nocauteados). No nível 100, o XP soma ao histórico vitalício.`;
  if(b.mode==='career'){p.wins=Math.min(E.requiredGrunts(b.bossIndex),p.wins+1);b.rewardText=`${payment} ${p.wins}/${E.requiredGrunts(b.bossIndex)} capangas derrotados.`;}
  else {p.cleared=true;b.rewardText=`Insígnia conquistada! ${payment}`;if(b.bossIndex===E.D.bosses.length-2){b.rewardText+=' Boss final liberado, sem capangas! Respeite o limite de uma batalha de carreira por dia: volte amanhã para desafiá-lo.';}}
 }
 else if(b.result!=='capture')b.rewardText=b.result==='win'?'O Mon ativo ganhou XP por cada adversário derrotado.':'Nenhum Mon ou item foi perdido. Sua equipe foi recuperada.';
}
function begin(mode,enemies,options={},players){if(S.battle)return;const team=players||E.readyTeam(S);if(!team.length||team.some(m=>E.lockReason(S,m.uid))){toast('Ative pelo menos um Mon primeiro.');return;}S.battle=E.createBattle(mode,team,enemies,options);battlePanel='main';view='battle';save();render();}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function hpTrack(hp,max,uid){const pct=Math.max(0,Math.min(100,hp/max*100));return `<div class="bar hp-track" data-hp-uid="${esc(uid)}" role="progressbar" aria-label="Vida" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${hp}"><i class="hp-damage" style="width:${pct}%"></i><i class="hp-current" style="width:${pct}%;background:${E.healthColor(hp,max)}"></i></div>`;}
function actionCaption(title,description=''){const titleEl=$('.battle-question h2'),desc=$('.battle-question p');if(titleEl)titleEl.textContent=title;if(desc)desc.textContent=description;}
async function animateAttack(arena,ev){
 actionCaption(`${ev.actor} usou ${ev.move}!`,ev.critical?'Acerto crítico!':'Aguarde o ataque e a atualização da vida.');
 const actor=arena.querySelector('.'+ev.side+'-sprite'),target=arena.querySelector('.'+(ev.side==='player'?'enemy':'player')+'-sprite');
 if(!actor||!target)return;
 let criticalFx=null;if(ev.critical){criticalFx=document.createElement('div');criticalFx.className='battle-fx critical-hit-fx';criticalFx.innerHTML='<strong>CRÍTICO!</strong><span>IMPACTO MÁXIMO</span>';arena.append(criticalFx);arena.classList.add('critical-impact');}
 actor.style.setProperty('--lunge-x',ev.side==='player'?'26px':'-26px');actor.classList.add('attack-windup');await pause(650);actor.classList.remove('attack-windup');
 const r=arena.getBoundingClientRect(),a=actor.getBoundingClientRect(),t=target.getBoundingClientRect(),bolt=document.createElement('div');
 bolt.className='attack-bolt'+(ev.critical?' critical-bolt':'');bolt.style.setProperty('--attack-color',ev.critical?'#df3349':colors[ev.type]||colors.Normal);
 bolt.style.setProperty('--from-x',(a.left+a.width/2-r.left-18)+'px');bolt.style.setProperty('--from-y',(a.top+a.height/2-r.top-18)+'px');
 bolt.style.setProperty('--to-x',(t.left+t.width/2-r.left-18)+'px');bolt.style.setProperty('--to-y',(t.top+t.height/2-r.top-18)+'px');
 bolt.textContent=typeIcon[ev.type]||'◆';arena.append(bolt);await pause(650);bolt.remove();if(ev.critical)await pause(350);criticalFx?.remove();arena.classList.remove('critical-impact');
}
async function animateDefense(arena,ev){
 actionCaption(`${ev.defense} protegeu ${ev.actor}!`,ev.detail);
 const target=arena.querySelector('.'+ev.side+'-sprite'),fx=document.createElement('div');fx.className=`battle-fx defense-hit-fx ${ev.side} defense-mode-${ev.mode}`;fx.innerHTML=`<div class="defense-fx-shield" aria-hidden="true"><svg viewBox="0 0 64 72"><path d="M32 4 58 14v22c0 16-18 28-26 32C24 64 6 52 6 36V14Z"/></svg><span>✦</span></div><div class="defense-fx-copy"><strong>${esc(ev.defense)}</strong><small>${esc(ev.detail)}</small></div>`;arena.append(fx);target?.classList.add('shield-impact');await pause(1050);target?.classList.remove('shield-impact');fx.remove();
}
async function animateDamage(arena,ev){
 actionCaption(`${ev.actor} perdeu ${fmt(ev.amount)} HP.`,`${ev.reason} · o trecho vermelho mostra o dano recebido.`);
 let track=Array.from(arena.querySelectorAll('[data-hp-uid]')).find(el=>el.dataset.hpUid===ev.targetUid),reserve=null;
 if(!track){reserve=document.createElement('div');reserve.className='reserve-damage';reserve.innerHTML=`<b>${esc(ev.actor)} · reserva</b>${hpTrack(ev.before,ev.maxHP,ev.targetUid)}<small>${fmt(ev.before)} / ${fmt(ev.maxHP)} HP</small>`;arena.append(reserve);track=reserve.querySelector('.hp-track');}
 const sprite=reserve?null:arena.querySelector('.'+ev.side+'-sprite');
 sprite?.classList.add('damage-impact');await pause(350);sprite?.classList.remove('damage-impact');
 const current=track.querySelector('.hp-current'),trail=track.querySelector('.hp-damage'),pct=ev.after/ev.maxHP*100;
 current.style.width=pct+'%';current.style.background=E.healthColor(ev.after,ev.maxHP);track.setAttribute('aria-valuenow',ev.after);
 track.dataset.phase='damage-shown';await pause(550);
 track.dataset.phase='damage-draining';trail.style.transition='width 1.1s linear';trail.style.width=pct+'%';await pause(1150);
 const label=reserve?.querySelector('small')||arena.querySelector('.battle-hp.'+ev.side+'>small');if(label)label.textContent=`${fmt(ev.after)} / ${fmt(ev.maxHP)} HP`;
 track.dataset.phase='complete';await pause(200);reserve?.remove();
}
async function animateFaint(arena,ev){actionCaption(`${ev.actor} foi nocauteado!`,'O Mon não pode mais continuar nesta batalha.');faintChime();const sprite=arena.querySelector('.'+ev.side+'-sprite');sprite?.classList.add('faint-drop');await pause(900);sprite?.classList.remove('faint-drop');}
async function playTurn(action){
 const b=S.battle;if(!b||b.done||animating)return;
 animating=true;presentedBattle=E.frame(b);close();
 try{
  E.turn(b,action);const events=b.events||[];delete b.events;
  syncAwards();save();battlePanel='main';render();$('.battle-arena')?.scrollIntoView({block:'center',behavior:'smooth'});
  for(const ev of events){
   if(S.battle!==b)break;
   presentedBattle=ev.frame;render();
   if(ev.kind==='step'){await pause(450);continue;}
   const arena=$('.battle-arena');if(!arena)break;
   if(ev.kind==='order'){actionCaption(ev.switching?'Troca de Mon: ação prioritária.':`${ev.actor} age primeiro.`,`Velocidade nesta rodada: você ${fmt(ev.speeds.player)} · adversário ${fmt(ev.speeds.enemy)}${ev.speeds.player===ev.speeds.enemy?' · empate favorece você.':''}`);await pause(900);continue;}
   if(ev.kind==='attack'){await animateAttack(arena,ev);continue;}
   if(ev.kind==='defense'){await animateDefense(arena,ev);continue;}
   if(ev.kind==='damage'){await animateDamage(arena,ev);continue;}
   if(ev.kind==='faint'){await animateFaint(arena,ev);continue;}
   if(ev.kind==='skill'){actionCaption(`${ev.actor} usou ${ev.move}!`,'Habilidade em andamento.');const actor=arena.querySelector('.'+ev.side+'-sprite');actor?.classList.add('skill-pulse');await pause(650);actor?.classList.remove('skill-pulse');continue;}
   const fx=document.createElement('div');fx.className='battle-fx '+ev.kind+'-fx';fx.setAttribute('role','status');fx.setAttribute('aria-live','polite');
   if(ev.kind==='coin'){
    fx.innerHTML=`<div class="coin-caption"><b>${esc(ev.actor)}</b><span>${esc(ev.label)}</span></div><div class="coin flipping"><span>?</span></div><strong class="coin-result">Girando a moeda…</strong>`;
    arena.append(fx);await pause(2200);
    const coinEl=fx.querySelector('.coin');coinEl.classList.remove('flipping');coinEl.classList.add(ev.heads?'heads':'tails');coinEl.querySelector('span').textContent=ev.heads?'★':'☾';
    fx.querySelector('.coin-result').textContent=ev.heads?'CARA':'COROA';await pause(1100);
   }else if(ev.kind==='heal'){
    fx.classList.add(ev.side);fx.innerHTML=`<div class="heal-cross" aria-hidden="true"></div><div class="heal-caption"><b>${esc(ev.actor)}</b><span>+${fmt(ev.amount)} HP</span></div>`;
    arena.append(fx);await pause(1700);
   }
   fx.remove();
  }
 }finally{presentedBattle=null;animating=false;render();}
 // Rewards are granted while the battle animation lock is active. Play the XP
 // presentation after unlocking so boss and grunt rewards are never skipped.
 await animateMonXP();
 if(b.mode==='tournament'&&b.done&&!b.ceremonyShown){b.ceremonyShown=true;save();await A.ceremony(b.result==='win'?(S.tournament?.status==='champion'?'Campeão!':'Fase conquistada!'):'Fim da participação',b.rewardText,S.tournament.league,b.result==='win');}
}

async function applyDaily(key,value){
 const before={xp:S.xp,coins:S.coins,bonus:!!dateState(selectedDay).bonusClaimed,bonusAmount:dateState(selectedDay).bonusAmount??9};if(E.task(S,selectedDay,key,value)){const after=dateState(selectedDay),bonus=(after.bonusClaimed?after.bonusAmount||12:0)-(before.bonus?before.bonusAmount:0);close();changed();if(S.xp!==before.xp||S.coins!==before.coins)await animateXP(S.xp-before.xp,S.coins-before.coins,bonus);}
}
function confirmSale(uid){
 const m=own(uid);if(!m||S.battle||!S.boxes.includes(uid)||E.saleValue(m)===null)return;
 modal(`<h2>Vender ${esc(mon(m.species).name)}?</h2><p>Este Mon será removido permanentemente da coleção.</p>${m.stone?'<p>A pedra aplicada também será perdida, sem devolução ou reembolso.</p>':''}<div class="sale-breakdown"><p>Metade do preço da família: <b>${money(E.saleBase(m)/2)}</b></p><p>XP acumulado: <b>+ ${money(E.lifetimeXP(m))}</b></p><strong>Total: ${money(E.saleValue(m))}</strong></div><div class="detail-actions">${button('Cancelar','close')}${button('Confirmar venda','confirm-sell',`data-uid="${uid}"`,'danger')}</div>`);
}
function confirmFall(){
 if(!E.editableDate(selectedDay)||dateState(selectedDay).fall||S.battle)return;
 if(S.recovery?.critical&&selectedDay<=S.recovery.critical.startedDate){toast('Essa data é anterior ao início do Estado Crítico.');return;}
 const m=E.strongest(S);if(!m)return;
 const critical=S.recovery?.critical;
 if(critical){const c=own(critical.uid);modal(`<h2>Confirmar nova Queda?</h2><p>Uma nova queda durante a recuperação envia imediatamente <b>${esc(c?mon(c.species).name:critical.name)}</b> ao Memorial. Nenhum outro Mon entrará em Estado Crítico.</p><div class="detail-actions">${button('Cancelar','close')}${button('Confirmar queda','commit-fall',`data-uid="${m.uid}" data-date="${selectedDay}"`,'danger')}</div>`);return;}
 modal(`<h2>Registrar Queda?</h2><div class="detail-hero">${sprite(m.species)}<div><h3>${esc(mon(m.species).name)}</h3><p>Registro de ${new Date(selectedDay+'T12:00:00').toLocaleDateString('pt-BR')}</p></div></div><p>A vitória sobre o vício ficará desmarcada neste dia, junto das recompensas correspondentes.</p><div class="detail-actions">${button('Cancelar','close')}${button('Confirmar queda','explain-fall',`data-uid="${m.uid}" data-date="${selectedDay}"`,'danger')}</div>`);
}
async function animateXP(delta,coins,bonus=0){
 animating=true;const fx=document.createElement('div');fx.className='account-fx '+(delta<0?'xp-loss':'xp-gain');fx.setAttribute('role','status');
 fx.innerHTML=`<div class="account-fx-card"><span class="xp-spark">✦</span><strong>${delta-bonus>0?'+':''}${delta-bonus} XP <span>· ${coins-bonus>0?'+':'−'} ${money(Math.abs(coins-bonus))}</span></strong>${bonus?`<p class="daily-bonus">✦ ${bonus>0?'Dia perfeito':'Bônus retirado'}: ${bonus>0?'+':'−'}${Math.abs(bonus)} XP · ${bonus>0?'+':'−'} ${money(Math.abs(bonus))}</p>`:''}<p>${delta<0?'Recompensa descontada da conta':'Recompensa recebida na conta'}</p><small>Saldo: ${fmt(S.xp)} XP · ${money(S.coins)}</small></div>`;document.body.append(fx);
 try{await pause(bonus?2400:1800);}finally{fx.remove();animating=false;render();}
}
async function animateFall(m,delta=0,coins=0){
 animating=true;const fx=document.createElement('div');fx.className='account-fx fall-fx';fx.setAttribute('role','status');
 fx.innerHTML=`<div class="account-fx-card"><span class="eyebrow">QUEDA</span>${sprite(m.species,'vanishing-mon')}<strong>${esc(mon(m.species).name)}</strong><p>Enviado ao Memorial.</p>${delta||coins?`<p>Recompensas descontadas: ${delta} XP · − ${money(Math.abs(coins))}</p>`:''}</div>`;document.body.append(fx);paint();
 try{await pause(2600);}finally{fx.remove();animating=false;render();}
}
async function animateRecoveryStones(result){
 animating=true;const fx=document.createElement('div');fx.className='account-fx recovery-fx';fx.setAttribute('role','status');
 fx.innerHTML=`<div class="account-fx-card recovery-card"><span class="eyebrow">RECUPERAÇÃO</span>${sprite(result.mon.species)}<strong>${esc(mon(result.mon.species).name)}</strong><p>Entrou em Estado Crítico.</p><small>10 dias limpos e 5 dias perfeitos para se recuperar.</small></div>`;document.body.append(fx);paint();
 try{await pause(3400);}finally{fx.remove();animating=false;render();}
}
async function animateHatch(m){
 animating=true;const fx=document.createElement('div');fx.className='account-fx hatch-fx';fx.setAttribute('role','status');fx.innerHTML=`<div class="account-fx-card hatch-card"><span class="eyebrow">OVO ÉPICO</span><div class="hatching-egg"><i></i></div><div class="hatch-reveal">${sprite(m.species)}<strong>${esc(mon(m.species).name)}</strong><p>Mon épico · Nível 1</p></div></div>`;document.body.append(fx);paint();try{await pause(3800);}finally{fx.remove();animating=false;render();}
}
async function animateRecoveryReturn(m,kind='recovered'){
 if(!m)return;animating=true;const title=kind==='restored'?'RESTAURAÇÃO CONCLUÍDA':kind==='resurrected'?'RESSURREIÇÃO CONCLUÍDA':'RECUPERAÇÃO CONCLUÍDA',destination=S.team.includes(m.uid)?'Voltou para a equipe ativa!':'Voltou para os Mons armazenados!';const fx=document.createElement('div');fx.className='account-fx return-fx';fx.setAttribute('role','status');fx.innerHTML=`<div class="account-fx-card return-card"><span class="eyebrow">${title}</span><div class="return-light">✦</div>${sprite(m.species,'returning-mon')}<strong>${esc(mon(m.species).name)}</strong><p>${destination}</p></div>`;document.body.append(fx);paint();try{await pause(3600);}finally{fx.remove();animating=false;render();}
}
async function playRecoveryNotice(){const notice=S.recovery?.notice;if(!notice||animating)return false;delete S.recovery.notice;save();if(['recovered','restored','resurrected'].includes(notice.type)){await animateRecoveryReturn(own(notice.uid)||S.owned.find(m=>m.species===notice.species),notice.type);return true;}if(notice.type==='lost')toast(`${notice.name} foi perdido e agora está no Memorial.`);return true;}

function handleAttack(id,extra={}){return playTurn({move:id,...extra});}
function attack(id){const b=S.battle,a=E.byMove[id];if(!a||!E.usable(b,'player').includes(id))return;if(E.ineffectiveReason(b,'player',id))return handleAttack(id);if(['block','copy'].includes(a.effect)){const foe=E.active(b,'enemy');modal(`<h2>${a.effect==='copy'?'Copiar qual movimento?':'Bloquear qual '+(a.targetKind==='attack'?'ataque':'habilidade')+'?'}</h2><div class="settings-list">${E.targetMoves(b,'player',a).map(x=>button(esc(E.byMove[x].name)+(a.effect==='copy'?` · ${foe.pp[x]} usos restantes`:''),'attack-target',`data-move="${id}" data-target-move="${x}"`)).join('')}</div>`);return;}
 if(a.effect==='portal'||a.effect==='force'&&a.choose){const side=a.effect==='portal'?'player':'enemy',current=side==='player'?b.pi:b.ei;modal(`<h2>Escolha o Mon que vai entrar</h2><div class="switch-grid">${E.alive(b,side).filter(x=>x.i!==current).map(({m,i})=>`<button class="switch-option" data-action="attack-target" data-move="${id}" data-target="${i}">${sprite(m.species)}${esc(mon(m.species).name)}</button>`).join('')}</div>`);return;}return handleAttack(id);}
function welcome(){
 const [title,...paragraphs]=window.FMX_WELCOME;
 modal(`<section class="welcome-tile"><img class="welcome-logo" src="assets/logo.png?v=5d3e9401" alt="Logo Fade Mon X" width="120" height="120"><span class="eyebrow">SUA PRÓXIMA EVOLUÇÃO COMEÇA AQUI</span><h1>${esc(title)}</h1><div class="welcome-copy">${paragraphs.map(p=>`<p>${esc(p)}</p>`).join('')}</div><div class="welcome-bottom">${button('Começar minha jornada →','welcome-start','','primary')}</div></section>`,'welcome-dialog');
}
$('#modal').addEventListener('cancel',ev=>{if($('#modal').classList.contains('welcome-dialog')){ev.preventDefault();close();}});
function wildCalendarHTML(now=new Date()){
 const year=now.getFullYear(),mo=now.getMonth(),count=new Date(year,mo+1,0).getDate(),offset=calendarOffset(new Date(year,mo,1));
 const key=day=>`${year}-${String(mo+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
 const cls={'Comum':'common','Raro':'rare','Épico':'epic','Lendário':'legendary'};
 const icon=rarity=>`<svg class="rarity-pixel ${cls[rarity]}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path d="M2 1h3v3h6V1h3v5h1v7h-3v2H4v-2H1V6h1Z"/><path class="pixel-eyes" d="M4 7h2v3H4zm6 0h2v3h-2Z"/></svg>`;
 return `<section class="wild-calendar" aria-label="Calendário de Mons selvagens"><header><span>AGENDA DE ENCONTROS</span><h2>${esc(now.toLocaleDateString('pt-BR',{month:'long',year:'numeric'}))}</h2></header><div class="wild-week">${weekLabels.map(d=>`<span>${d}</span>`).join('')}</div><div class="wild-days">${'<span class="wild-blank" aria-hidden="true"></span>'.repeat(offset)}${Array.from({length:count},(_,i)=>{const date=key(i+1),rarity=E.wildRarity(date);return `<div class="wild-day ${date===E.today()?'today':''}" tabindex="0" title="${i+1}: Mon ${rarity}" aria-label="Dia ${i+1}: ${rarity}${date===E.today()?', hoje':''}" ${date===E.today()?'aria-current="date"':''}><b>${i+1}</b>${icon(rarity)}</div>`;}).join('')}</div><div class="wild-legend">${Object.keys(cls).map(r=>`<span>${icon(r)}${r}</span>`).join('')}</div><p>A raridade segue o calendário. A espécie é sorteada no encontro.</p></section>`;
}
let slotTimer,lastWildCalendarDate=E.today();
function selectStoredSlot(slot){
 if(S.battle||animating||view!=='mons'||tab!=='stored')return;
 if(selectedSlot===null){if(S.boxes[slot])selectedSlot=slot;}
 else if(selectedSlot===slot){selectedSlot=null;}
 else if([S.boxes[slot],S.boxes[selectedSlot]].some(id=>id&&E.lockReason(S,id))){toast('Mon indisponível: abra os detalhes com dois cliques.');return;}
 else {[S.boxes[selectedSlot],S.boxes[slot]]=[S.boxes[slot],S.boxes[selectedSlot]];selectedSlot=null;save();}
 render();
}
document.addEventListener('dblclick',ev=>{const el=ev.target.closest('[data-stored-uid]');if(!el||S.battle||animating)return;clearTimeout(slotTimer);selectedSlot=null;detail(el.dataset.storedUid);});
const monXPQueue=new Map();let xpPlaying=false;
E.onMonXP=(m,before,amount)=>{if(!S.owned.some(x=>x.uid===m.uid))return;const old=monXPQueue.get(m.uid);monXPQueue.set(m.uid,{uid:m.uid,species:m.species,before:old?.before||before,after:{level:m.level,xp:m.xp},amount:(old?.amount||0)+amount});};
function offerPendingLearning(preferred=[]){if(loadError||S.battle||animating||xpPlaying)return false;const order=[...new Set([...preferred,...S.owned.map(m=>m.uid)])],learner=order.map(own).find(m=>m?.pending>0&&!E.lockReason(S,m.uid));if(!learner)return false;learn(learner.uid);return true;}
function levelChime(){if(!S.settings?.sound)return;try{soundCtx??=new (window.AudioContext||window.webkitAudioContext)();[523,659,784].forEach((hz,i)=>{const o=soundCtx.createOscillator(),g=soundCtx.createGain(),t=soundCtx.currentTime+i*.08;o.type='triangle';o.frequency.value=hz;g.gain.setValueAtTime(.035,t);g.gain.exponentialRampToValueAtTime(.001,t+.18);o.connect(g);g.connect(soundCtx.destination);o.start(t);o.stop(t+.2);});}catch{}}
async function animateMonXP(recipients=[]){
 if(animating||xpPlaying||!monXPQueue.size)return recipients;xpPlaying=true;
 const awards=[...monXPQueue.values()];monXPQueue.clear();const fx=document.createElement('dialog');fx.className='mon-xp-overlay';
 recipients=[...new Set([...recipients,...awards.map(x=>x.uid)])];
 const percent=m=>m.level===100?100:Math.min(100,m.xp/(m.level+4)*100);
 fx.innerHTML=`<h2>Seus Mons evoluem com você</h2><div class="mon-xp-cards">${awards.map(x=>`<article class="mon-xp-card" data-xp-uid="${x.uid}">${sprite(x.species)}<b>${esc(mon(x.species).name)}</b><strong class="xp-gain">+${x.amount} XP</strong><span class="xp-level">Nv. ${x.before.level}</span><div class="bar xp"><i style="width:${percent(x.before)}%"></i></div></article>`).join('')}</div>`;
 fx.addEventListener('cancel',ev=>ev.preventDefault());document.body.append(fx);fx.showModal();paint();
 const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
 try{await pause(reduce?30:200);for(const x of awards){const card=fx.querySelector(`[data-xp-uid="${x.uid}"]`);card.querySelector('.bar i').style.width=(x.after.level>x.before.level?100:percent(x.after))+'%';}
  await pause(reduce?60:1250);let ding=false;
  for(const x of awards)if(x.after.level>x.before.level){const card=fx.querySelector(`[data-xp-uid="${x.uid}"]`);card.classList.add('leveled');card.querySelector('.xp-level').textContent=`Nv. ${x.before.level} → ${x.after.level}`;const bar=card.querySelector('.bar i');bar.style.transition='none';bar.style.width='0%';ding=true;}
  if(ding)levelChime();await pause(reduce?30:300);
  for(const x of awards)if(x.after.level>x.before.level){const bar=fx.querySelector(`[data-xp-uid="${x.uid}"] .bar i`);bar.style.transition='';bar.style.width=percent(x.after)+'%';}
  await pause(reduce?100:1400);
 }finally{fx.close();fx.remove();xpPlaying=false;}
 if(monXPQueue.size)return animateMonXP(recipients);offerPendingLearning(recipients);return recipients;
}
function changed(){E.storeUnavailable(S);save();render();}
document.addEventListener('click',async ev=>{const el=ev.target.closest('[data-action]');if(!el||el.disabled||animating)return;beep();const a=el.dataset.action,id=el.dataset.id,uid=el.dataset.uid;
 try{
 if(loadError&&!['settings','import-save','export-save','download-save','configure-backup','close'].includes(a))return;
 if(E.refreshActivities(S)){close();changed();if(!await playRecoveryNotice())toast('Disponibilidade dos Mons atualizada.');return;}
 if(S.battle&&!(S.battle.mode==='ruins'&&S.battle.done&&['ruins-proceed','ruins-stop'].includes(a))&&!['settings','sound','export-save','download-save','configure-backup','close','battle-panel','attack','pass-turn','attack-target','switch','capture','finish-battle'].includes(a))return;
 if(uid&&['store','activate','apply-xp','evolve','learn','learn-pick','replace-move','sell','confirm-sell'].includes(a)&&E.lockReason(S,uid,a==='evolve'?'evolve':'')){toast(E.lockReason(S,uid));return;}
 if(P.action(a,el))return;
 if(await A.action(a,el))return;
 switch(a){
 case 'nav':if(S.battle)return;view=el.dataset.view;tab=view==='battle'?'map':view==='mons'?'stored':'mons';search='';filter='Todos';close();render();$('#content')?.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});break;
 case 'destination':if(S.battle)return;view='battle';tab=el.dataset.destination;search='';filter='Todos';render();$('#content')?.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});break;
 case 'close':close();break;
 case 'settings':settings();break;
 case 'trainer-profile':trainerProfile();break;
 case 'memorial':memorial();break;
 case 'memorial-info':modal(`<section class="memorial-explanation"><span class="eyebrow">COMO FUNCIONA</span><h2>Uma história pode recomeçar.</h2><p>Alcance 30 dias consecutivos de vitória no seu vício e restaure um Mon perdido.</p><p>Uma nova queda reinicia o contador. É possível ressuscitar somente um Mon por ano e cada ressurreição inicia um novo ciclo de 30 dias.</p></section>`);break;
 case 'restore-memorial':{const entry=E.migrateRecovery(S).memorial.find(x=>x.mon.uid===uid);if(!entry)return;modal(`<h2>Ressuscitar ${esc(mon(entry.mon.species).name)}?</h2><div class="detail-hero">${sprite(entry.mon.species)}<div><h3>${esc(mon(entry.mon.species).name)}</h3><p>${E.serial(entry.mon)} · Nível ${entry.mon.level}</p></div></div><p>Esta é a única ressurreição disponível neste ano. Depois dela, um novo ciclo de 30 dias será iniciado.</p><div class="detail-actions">${button('Cancelar','memorial')}${button('Confirmar ressurreição','confirm-restore-memorial',`data-uid="${uid}"`,'primary')}</div>`);break;}
 case 'confirm-restore-memorial':{const restored=E.restoreMemorialMon(S,uid);if(!restored){toast('A ressurreição não está disponível ou não há espaço na coleção.');return;}close();changed();await playRecoveryNotice();break;}
 case 'welcome-start':close();offerPendingLearning();break;
 case 'sound':S.settings??={};S.settings.sound=!S.settings.sound;save();settings();break;
 case 'configure-backup':await configureBackupDirectory();break;
 case 'export-save':await manualBackup();break;
 case 'download-save':downloadBackup();toast('Cópia fade.json baixada.');break;
 case 'import-save':$('#import-file').click();break;
 case 'shop-tab':tab=el.dataset.tab;render();break;
 case 'buy':{const d=mon(id);if(!d?.price||S.coins<d.price)return;if(!E.addOwned(S,E.createMon(id),'purchase')){toast('Equipe e boxes cheias.');return;}S.coins-=d.price;changed();toast(`${d.name} juntou-se à sua equipe!`);break;}
 case 'buy-xp':{let n=Number($('#xp-buy-count').value);if(!Number.isSafeInteger(n)||n<1||n>999||n*20>S.coins){toast('Confira a quantidade e seu saldo.');return;}S.coins-=n*20;S.xp+=n;changed();toast(`${n} XP guardados na mochila.`);break;}
 case 'battle-tab':tab=el.dataset.tab;render();break;
 case 'detail':detail(uid);break;
 case 'dex-detail':{const d=mon(id);if(!S.discovered.includes(id)){toast('Descubra este Mon comprando, capturando ou evoluindo.');return;}modal(`<div class="detail-hero">${sprite(id)}<div><span class="eyebrow">${d.rarity}</span><h2>${esc(d.name)}</h2>${badge(d.type)}<p>${d.stage?'Evolução '+d.stage:'Básico'}${d.copyright?' · ©':''}</p></div></div><p>${d.price?'Disponível na loja por '+money(d.price):d.stage?'Obtido por evolução.':'Forma de obtenção ainda não definida.'}</p>${d.next?`<p>Próxima forma: ${esc(mon(d.next).name)}</p>`:''}`);break;}
 case 'store':{if(S.battle)return;const slot=S.boxes.indexOf(null);if(slot<0){toast('As boxes estão cheias.');return;}S.team=S.team.filter(x=>x!==uid);S.boxes[slot]=uid;close();changed();break;}
 case 'activate':if(S.battle)return;if(S.team.length>=6){toast('Sua equipe já tem seis Mons. Armazene um primeiro.');return;}S.boxes=S.boxes.map(x=>x===uid?null:x);S.team.push(uid);selectedSlot=null;close();changed();break;
 case 'box':box=Number(el.dataset.box);render();break;
 case 'slot':{clearTimeout(slotTimer);const slot=Number(el.dataset.slot);if(ev.detail<2)slotTimer=setTimeout(()=>selectStoredSlot(slot),300);break;}
 case 'cancel-slot':selectedSlot=null;render();break;
 case 'apply-xp':{const m=own(uid),n=Number($('#apply-amount').value);if(!m||!S.team.includes(uid)||!Number.isSafeInteger(n)||n<1||n>S.xp){toast('Quantidade de XP inválida.');return;}const pending=m.pending;S.xp-=E.grantXP(m,n);changed();if(m.pending>pending)close();else detail(uid);break;}
 case 'evolve':{const m=own(uid);if(!m||!E.canEvolve(m)||(!S.team.includes(uid)&&!S.tournament?.members.some(x=>x.uid===uid)))return;const old=m.species;m.species=mon(old).next;E.syncTournamentMember(S,uid);if(!S.discovered.includes(m.species))S.discovered.push(m.species);save();modal(`<div class="evolution"><span class="eyebrow">UMA NOVA ETAPA</span><h2>${esc(mon(old).name)} está evoluindo!</h2><div class="evolution-sprites">${sprite(old,'evo-old')}${sprite(m.species,'evo-new')}</div><h3 class="evo-name">${esc(mon(m.species).name)}!</h3><p>Seu parceiro ficou ainda mais forte.</p>${button('Continuar','evolution-end')}</div>`);render();break;}
 case 'evolution-end':close();render();break;
 case 'learn':learn(uid);break;
 case 'learn-pick':{const m=own(uid),move=el.dataset.move;if(!m?.pending||m.moves.includes(move)||!E.learnOptions(m).some(x=>x.id===move))return;if(m.moves.length<E.moveSlots(m)){E.learnMove(m,move);save();if(!offerPendingLearning([uid]))detail(uid);render();}else modal(`<h2>Substituir qual movimento?</h2><p>Novo movimento: ${esc(E.byMove[move].name)}</p><div class="settings-list">${m.moves.map((v,i)=>button(esc(E.byMove[v].name),'replace-move',`data-uid="${uid}" data-move="${move}" data-index="${i}"`)).join('')}</div>`);break;}
 case 'replace-move':{const m=own(uid);if(!m?.pending||!E.learnMove(m,el.dataset.move,Number(el.dataset.index)))return;save();if(!offerPendingLearning([uid]))detail(uid);render();break;}
 case 'month':month=new Date(month.getFullYear(),month.getMonth()+Number(el.dataset.delta),1);render();break;
 case 'day':selectedDay=el.dataset.date;render();break;
 case 'task':{const key=el.dataset.task,d=dateState(selectedDay),value=key==='star'?!d.star:!d.tasks[key];if(!E.editableDate(selectedDay))return;if(!value){const baseCost=key==='star'?(d.starPaid?2:0):1,bonusCost=d.bonusClaimed?(d.bonusAmount??9):0,cost=baseCost+bonusCost;modal(`<h2>Desmarcar ${key==='star'?'vitória':'tarefa'}?</h2><p>Serão descontados <b>${cost} XP e ${money(cost)}</b> da conta.</p>${bonusCost?`<p>Isso inclui ${bonusCost} XP e ${money(bonusCost)} do bônus de dia perfeito.</p>`:''}<p>Saldo após confirmar: ${fmt(S.xp-cost)} XP · ${money(S.coins-cost)}. Saldos negativos serão compensados pelos próximos ganhos.</p><div class="detail-actions">${button('Não, manter marcada','close')}${button('Sim, descontar recompensa','confirm-uncheck',`data-task="${key}"`,'danger')}</div>`);}else await applyDaily(key,value);break;}
 case 'confirm-uncheck':await applyDaily(el.dataset.task,false);break;
 case 'workout-rest':{const before={xp:S.xp,coins:S.coins,bonus:!!dateState(selectedDay).bonusClaimed};if(E.restWorkout(S,selectedDay)){const bonus=!before.bonus&&dateState(selectedDay).bonusClaimed?(dateState(selectedDay).bonusAmount||12):0;changed();await animateXP(S.xp-before.xp,S.coins-before.coins,bonus);}else toast('Descanso indisponível: máximo de 2 por semana, em um dia sem treino marcado.');break;}
 case 'sell':confirmSale(uid);break;
 case 'confirm-sell':{const price=E.sell(S,uid);if(price===null)return;selectedSlot=null;close();changed();toast('Mon vendido por '+money(price)+'.');break;}
 case 'fall':confirmFall();break;
 case 'explain-fall':modal(`<h2>Um salvamento para recomeçar</h2><p>Querido jogador, sabemos que quedas acontecem, é algo normal da carne humana. As recuperações não têm limite anual: seu Mon mais forte ficará bloqueado por no mínimo 10 dias e você precisa se manter limpo e conquistar 5 dias perfeitos. Se as metas ainda não estiverem completas, ele continuará em Estado Crítico até você alcançá-las. Uma nova queda durante a recuperação envia o Mon ao Memorial.</p><div class="detail-actions">${button('Ok','commit-fall',`data-uid="${uid}" data-date="${el.dataset.date}"`,'primary')}</div>`);break;
 case 'commit-fall':{const result=E.recordFall(S,el.dataset.date,uid);if(!result){close();render();return;}selectedSlot=null;close();changed();if(result.kind==='critical')await animateRecoveryStones(result);else await animateFall(result.mon,result.deltaXP,result.deltaCoins);break;}
 case 'hatch-epic':{const hatched=E.hatchEpicEgg(S);if(!hatched){toast('Não foi possível chocar o ovo. Confira o espaço da coleção.');return;}changed();await animateHatch(hatched);break;}
 case 'start-training':{const p=own($('#training-player').value),e=own($('#training-enemy').value);if(!p||!e||p.uid===e.uid||E.lockReason(S,p.uid)||E.lockReason(S,e.uid)){toast('Escolha dois Mons diferentes.');return;}begin('training',[e],{title:'Campo de treinamento'},[p]);break;}
 case 'start-wild':{const date=E.today();if(S.lastWild===date||!E.readyTeam(S).length){toast('Confira a equipe e a disponibilidade diária.');return;}const encounter=E.wildEncounter(date);S.lastWild=date;begin('wild',[encounter],{title:'Um encontro inesperado'});break;}
 case 'start-career':{const i=Number(el.dataset.index);if(S.battle||!E.careerAvailable(S,i)){toast('Batalha indisponível ou equipe vazia.');return;}const boss=D.bosses[i],isBoss=S.career[i].wins>=E.requiredGrunts(i);S.lastCareer=E.today();let ids=boss.team;if(!isBoss){const eligible=E.enemyPool(boss.level);ids=E.shuffle(eligible).slice(0,3).map(m=>m.id);}begin(isBoss?'boss':'career',isBoss?E.bossOpponents(S,i):ids.map(id=>E.enemyMon(id,boss.level)),{title:isBoss?boss.trainer:`Capanga de ${boss.trainer.split(',')[0]}`,bossIndex:i});break;}
 case 'battle-panel':battlePanel=el.dataset.panel;render();break;
 case 'attack':await attack(el.dataset.move);break;
 case 'pass-turn':if(S.battle&&(!E.usable(S.battle,'player').length||E.active(S.battle,'player').status.rest))await playTurn({pass:true});break;
 case 'attack-target':await handleAttack(el.dataset.move,{target:el.dataset.target===undefined?undefined:Number(el.dataset.target),targetMove:el.dataset.targetMove});break;
 case 'switch':{const b=S.battle;if(b.forcePlayer){E.forceSwitch(b,Number(el.dataset.index));syncAwards();battlePanel='main';changed();}else await playTurn({switch:Number(el.dataset.index)});break;}
 case 'capture':{if(S.owned.length>=506||S.team.length>=6&&S.boxes.every(Boolean)){toast('Sua coleção está cheia.');return;}const m=E.capture(S.battle);if(m){E.addOwned(S,m);S.battle.rewardText=`${mon(m.species).name} foi adicionado à coleção!`;syncAwards();changed();}break;}
 case 'finish-battle':if(S.battle?.done){const mode=S.battle.mode;S.battle=null;tab=mode==='ruins'?'ruins':mode==='tournament'?'tournament':mode==='suburb'?'suburb':'career';changed();const learner=S.owned.find(m=>m.pending>0&&!E.lockReason(S,m.uid));if(learner)learn(learner.uid);}break;
 }}catch(error){console.error(error);toast('Não foi possível concluir esta ação. Seu progresso anterior foi preservado.');}finally{await animateMonXP();}
});
document.addEventListener('input',ev=>{if(ev.target.id==='search'){const pos=ev.target.selectionStart;search=ev.target.value;render();const input=$('#search');input?.focus();try{input?.setSelectionRange(pos,pos);}catch{}}});
document.addEventListener('change',async ev=>{if(ev.target.id==='destination-select'){tab=ev.target.value;render();return;}if(ev.target.name==='exp-members')A.updateExpeditionSelection(ev.target);if(ev.target.id==='filter'){filter=ev.target.value;render();}if(ev.target.id==='import-file'&&ev.target.files[0]){try{const file=ev.target.files[0];if(file.size>5000000)throw Error('Arquivo grande');const data=JSON.parse(await file.text());E.migrateCatalog(data);E.migrateBossTeams(data);E.migrateRules(data);validate(data);migrate(data);if(!confirm('Substituir o progresso deste navegador pelo backup selecionado?'))return;const previous=localStorage.getItem(KEY);if(previous)localStorage.setItem(KEY+'-before-import',previous);S=data;loadError=false;close();changed();toast('Backup importado. Mons e progresso preservados.');await playRecoveryNotice();}catch{toast('Backup inválido. Seu progresso não foi alterado.');}}});
window.addEventListener('storage',ev=>{if(ev.key===KEY&&ev.newValue){try{const next=JSON.parse(ev.newValue);E.migrateCatalog(next);E.migrateBossTeams(next);E.migrateRules(next);validate(next);migrate(next);S=next;close();render();}catch{}}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!animating){render();void attemptWeeklyBackup();}});
const A=window.createAdventureUI({platformChooser:(group,max)=>P.chooser(group,max),state:()=>S,esc,money,fmt,sprite,button,modal,close,changed,detail,toast,render,busy:value=>{animating=value;},ruinsFinished:()=>{battlePanel='main';view='battle';tab='ruins';changed();},battleStarted:()=>{battlePanel='main';view='battle';changed();}});
const P=window.createPlatformUI({state:()=>S,ui:()=>({view,tab,search,filter,box,selectedSlot,month,selectedDay}),esc,fmt,money,sprite,button,badge,colors,tasks,taskHelp,hpTrack,xpbar,wildCalendar:wildCalendarHTML,adventure:A,modal,render});
setInterval(async()=>{if(animating)return;if(E.refreshActivities(S)){close();changed();await playRecoveryNotice();}document.querySelectorAll('[data-until]').forEach(el=>el.textContent=A.remaining(Number(el.dataset.until)));document.querySelectorAll('[data-ready-at]').forEach(el=>el.disabled=Date.now()<Number(el.dataset.readyAt));let expired=false;document.querySelectorAll('[data-stored-uid]').forEach(el=>{const status=E.availability(S,el.dataset.storedUid);if(status)el.title=status.label;else if(el.classList.contains('unavailable'))expired=true;});if(E.today()!==lastWildCalendarDate){lastWildCalendarDate=E.today();if(view==='battle'&&tab==='wild')expired=true;}if(expired)render();},1000);
setInterval(()=>void attemptWeeklyBackup(),60*60*1000);
if(!loadError)save();render();void loadBackupDirectory();if(!loadError&&!S.welcomeSeen)welcome();else if(!loadError)void playRecoveryNotice().then(()=>offerPendingLearning());if(loadError)toast('O save não pôde ser lido. Importe um backup pelas configurações.');
})();
