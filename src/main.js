import { getAppVersion, getAppVersionTag } from './appVersion.js';
import './styles.css';
import { enhanceSelect } from './select-popover.js';
import { createBubbleStage } from './bubble-canvas.js';
import outfitCatalog from '../assets/characters/outfits.json';
import { apiFetch, journalScope, cloudMode } from './session.js';

function syncAppHeight(){
 const root=document.documentElement;
 const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 root.classList.toggle('installed-web-app',standalone);
 if(standalone&&typeof screen!=='undefined'){
  const portrait=window.innerHeight>=window.innerWidth;
  const screenW=portrait?Math.min(screen.width,screen.height):Math.max(screen.width,screen.height);
  const screenH=portrait?Math.max(screen.width,screen.height):Math.min(screen.width,screen.height);
  const gap=screenH-window.innerHeight;
  if(portrait&&Math.abs(window.innerWidth-screenW)<=4&&gap>=0&&gap<=96){
   root.style.setProperty('--app-height',`${screenH}px`);
   return;
  }
 }
 root.style.removeProperty('--app-height');
}
syncAppHeight();
window.addEventListener('resize',syncAppHeight);
window.addEventListener('orientationchange',()=>{syncAppHeight();setTimeout(syncAppHeight,200)});
window.addEventListener('pageshow',syncAppHeight);
window.visualViewport?.addEventListener('resize',syncAppHeight);
const $=id=>document.getElementById(id), order=[2,5,3,6,4,8,7,9], key='gugudan-expedition-v1';let data,run=null,timer,lastSaved='',diskReady=false,revision='',conflict=false;
// Native confirmations block UI and cannot follow the app's visual theme.
const confirmationDialog=document.createElement('dialog');
confirmationDialog.id='confirmationDialog';confirmationDialog.setAttribute('aria-labelledby','confirmationTitle');confirmationDialog.setAttribute('aria-describedby','confirmationMessage');
confirmationDialog.innerHTML='<form method="dialog"><div class="confirmation-heading"><h2 id="confirmationTitle">확인</h2><button type="button" class="window-close" aria-label="확인 창 닫기" title="닫기">×</button></div><p id="confirmationMessage"></p><div class="confirmation-actions"><button value="cancel" autofocus>취소</button><button value="confirm" class="primary" id="confirmationAccept">확인</button></div></form>';
document.body.append(confirmationDialog);
confirmationDialog.querySelector('.window-close').onclick=()=>confirmationDialog.close('cancel');
function fullAdventureView(){return document.body.dataset.learningView==='map'&&!dashboardGameOrigin}
function confirmAction(message,{title='확인',confirmLabel='확인'}={}){
 if(confirmationDialog.open)return Promise.resolve(false);
 confirmationDialog.dataset.game=String(fullAdventureView());confirmationDialog.returnValue='';
 $('confirmationTitle').textContent=title;$('confirmationMessage').textContent=message;$('confirmationAccept').textContent=confirmLabel;
 return new Promise(resolve=>{
  confirmationDialog.addEventListener('close',()=>resolve(confirmationDialog.returnValue==='confirm'),{once:true});
  confirmationDialog.showModal();confirmationDialog.querySelector('[value="cancel"]').focus({preventScroll:true});
 });
}
function validData(v){return v&&typeof v==='object'&&v.students&&typeof v.students==='object'&&!Array.isArray(v.students)&&Object.keys(v.students).length>0&&Object.hasOwn(v.students,v.active)&&Object.values(v.students).every(s=>s&&Array.isArray(s.passed)&&s.passed.every(d=>Number.isInteger(d)&&d>=1&&d<=23)&&new Set(s.passed).size===s.passed.length&&validCounts(s.wrong)&&(!s.finalWrong||validCounts(s.finalWrong))&&typeof s.crown==='boolean'&&(s.character===undefined||s.character==='boy'||s.character==='girl')&&(s.outfitId===undefined||outfitCatalog.some(outfit=>outfit.id===s.outfitId))&&validPractice(s.practice))}
function validPractice(p){if(p===undefined)return true;const obj=v=>v&&typeof v==='object'&&!Array.isArray(v),n=v=>Number.isSafeInteger(v)&&v>=0;return obj(p)&&obj(p.days)&&obj(p.items)&&Object.entries(p.days).every(([k,v])=>/^(9|1[0-9]|2[0-5])$/.test(k)&&obj(v)&&n(v.attempts)&&n(v.best)&&v.best<=100)&&Object.entries(p.items).every(([k,v])=>/^[2-9],[1-9]$/.test(k)&&obj(v)&&n(v.wrong)&&n(v.streak)&&n(v.correct))}function validCounts(v){return v&&typeof v==='object'&&!Array.isArray(v)&&Object.entries(v).every(([k,n])=>/^[2-9],[1-9]$/.test(k)&&Number.isSafeInteger(n)&&n>0)}
const recordSnapshotKey='gugudan-v37-snapshot:'+journalScope();
function readSnapshot(){try{const raw=localStorage.getItem(recordSnapshotKey);if(!raw)return null;const parsed=JSON.parse(raw);return parsed&&validData(parsed.data)?parsed:null}catch{return null}}
function writeSnapshot(v,rev){try{localStorage.setItem(recordSnapshotKey,JSON.stringify({revision:rev||'',data:v}))}catch{}}
const pendingPrefix='gugudan-v27-pending:'+journalScope(), copy=v=>JSON.parse(JSON.stringify(v));
let queue=[],lastQueued='',localOK=true,pendingPassResult=null,lastSaveTime='';
let saveNoticeTimer;
function status(message,error=false,showSaveNotice=false){
 const headerStatus=$('diskStatus');
 let label=message.startsWith('저장 중')?'저장 중':message.startsWith('재시도 중')?'재시도 중':message.startsWith('✓')?'서버 저장 완료':'연결 완료';
 if(error){
  if(message.startsWith('연결 끊김'))label='연결 끊김';
  else if(message.startsWith('저장 대기'))label='저장 대기';
  else if(message.startsWith('기록 충돌'))label='기록 충돌';
  else if(message.startsWith('기기 등록 필요'))label='등록 필요';
  else label='저장 오류';
 }
 headerStatus.textContent=error?label:message.startsWith('✓')?'✓ '+label:'● '+label;
 headerStatus.dataset.shortLabel=label;headerStatus.title=message;headerStatus.setAttribute('aria-label',message);
 headerStatus.dataset.error=String(error);headerStatus.dataset.state=error?'error':message.startsWith('저장 중')||message.startsWith('재시도 중')?'saving':'connected';
 if(error||showSaveNotice){
  clearTimeout(saveNoticeTimer);delete headerStatus.dataset.recentSave;
  if(!error){headerStatus.dataset.recentSave='true';saveNoticeTimer=setTimeout(()=>delete headerStatus.dataset.recentSave,2500)}
 }
 const notice=$('connectionNotice');
 notice.hidden=!error;
 $('connectionMessage').textContent=message;
 $('retryConnection').hidden=conflict;
 $('settingsSaveStatus').textContent=message;$('settingsSaveStatus').dataset.error=String(error);$('testSaveStatus').hidden=!error;$('testSaveStatus').textContent=error?message:''
}
function readJournal(){try{const found=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(pendingPrefix)){const v=JSON.parse(localStorage.getItem(k));if(v&&validData(v.base)&&validData(v.data)&&/^[a-f0-9]{32}$/.test(v.id))found.push(v)}}return found.sort((a,b)=>a.time-b.time||a.id.localeCompare(b.id))}catch{localOK=false;return []}}
function journal(entry){try{localStorage.setItem(pendingPrefix+entry.id,JSON.stringify(entry))}catch{localOK=false}}
function forget(entry){try{localStorage.removeItem(pendingPrefix+entry.id)}catch{localOK=false}}
function newID(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')}
function applyRemote(v){
 const active=data?.active;
 if(active&&Object.hasOwn(v.students,active))v.active=active;
 // Keep references held by the open mission and list buttons during polling.
 for(const [name,record] of Object.entries(v.students)){
  const previous=data?.students[name];
  if(previous&&JSON.stringify(previous)===JSON.stringify(record))v.students[name]=previous;
 }
 data=v;lastSaved=lastQueued=JSON.stringify(data);writeSnapshot(data,revision);
}
let flushingQueue=null;
function enqueueLocalChanges(){
 const body=JSON.stringify(data);
 if(body===lastQueued)return;
 const entry={id:newID(),time:Date.now(),base:JSON.parse(lastQueued),data:JSON.parse(body)};
 journal(entry);queue.push(entry);lastQueued=body;
}
async function requestRecord(path,options={}){
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),5000);
 try{
  const response=await apiFetch(path,{...options,cache:'no-store',signal:controller.signal});
  if(!response.ok){const error=Error('저장 서버 오류 '+response.status);error.status=response.status;throw error}
  const remote=await response.json();
  if(!validData(remote.data))throw Error('저장파일 형식 오류');
  return remote;
 }finally{clearTimeout(timeout)}
}
function flushQueue(){
 if(flushingQueue)return flushingQueue;
 if(!queue.length)return Promise.resolve(diskReady);
 flushingQueue=(async()=>{
  let latest=null;
  status(`저장 중 · ${queue.length}건 서버 확인 대기`);
  try{
   while(queue.length){
    const entry=queue[0];
    const remote=await requestRecord('/api/changes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(entry)});
    if(!remote.ok)throw Error('저장 확인 오류');
    revision=remote.revision;latest=remote.data;queue.shift();forget(entry);lastSaveTime=new Date().toLocaleTimeString('ko-KR');
    enqueueLocalChanges();
   }
   if(latest){const before=JSON.stringify(data);applyRemote(latest);if(!run&&before!==JSON.stringify(data))setTimeout(()=>{if(!run&&diskReady)render()},0)}
   diskReady=true;conflict=false;status('✓ 파일 저장 완료 · '+lastSaveTime,false,true);
   if(pendingPassResult){if(pendingPassResult.element.isConnected)pendingPassResult.element.textContent=pendingPassResult.connectedText;pendingPassResult=null}
   return true;
  }catch(e){
   diskReady=false;conflict=e.status===409;
   status(conflict?'기록 충돌 — 미저장 기록을 백업하고 관리자에게 확인하세요.':e.status===401&&!cloudMode?'저장 대기 · 맥에서 QR코드를 다시 스캔하세요.':localOK?'저장 대기 · 기기에 보관됨, 연결 후 재시도':'저장 실패 · 이 창을 닫지 마세요.',true);
   return false;
  }finally{flushingQueue=null}
 })();
 return flushingQueue;
}
function fetchRemoteRecord(){return requestRecord('/api/data')}
function connectionError(error){
 return error.status===401&&!cloudMode?'기기 등록 필요 · 맥에서 새 QR코드를 스캔하세요.':'연결 끊김 — 맥 서버와 Wi-Fi를 확인하세요.';
}
function waitForStartupRetry(){
 return new Promise(resolve=>{
  const retry=$('startupRetry');retry.hidden=false;
  const next=()=>{clearTimeout(timer);retry.removeEventListener('click',next);window.removeEventListener('online',next);resolve()};
  const timer=setTimeout(next,3000);
  retry.addEventListener('click',next,{once:true});window.addEventListener('online',next,{once:true});
 });
}
async function initializeRecords(){
 const startup=$('startupConnection');document.body.classList.add('connection-starting');startup.hidden=false;
 try{
  while(true){
   $('startupStatus').textContent='맥 서버 연결 중…';$('startupRetry').hidden=true;
   try{
    const snap=readSnapshot();
    const pendingOnBoot=readJournal();
    const remotePromise=fetchRemoteRecord();
    let remote;
    if(snap&&!pendingOnBoot.length){
     const fast=await Promise.race([
      remotePromise.then(value=>({ok:true,value}),error=>({ok:false,error})),
      new Promise(resolve=>setTimeout(()=>resolve({timeout:true}),700))
     ]);
     if(fast.timeout){
      data=snap.data;revision=snap.revision||'';lastSaved=lastQueued=JSON.stringify(data);diskReady=false;queue=[];
      status('서버 동기화 중…');
      remotePromise.then(r=>{
       if(run||queue.length||JSON.stringify(data)!==lastQueued)return;
       const base=JSON.stringify(data);
       revision=r.revision;diskReady=true;conflict=false;
       writeSnapshot(r.data,r.revision);
       if(r.revision!==snap.revision){applyRemote(r.data);if(base!==JSON.stringify(data))render()}
       status('● 파일 저장 연결 완료');
      }).catch(err=>{
       if(!diskReady)status(connectionError(err),true);
      });
      return;
     }
     if(!fast.ok)throw fast.error;
     remote=fast.value;
    }else{
     remote=await remotePromise;
    }
    data=remote.data;revision=remote.revision;
    writeSnapshot(data,revision);
    lastSaved=lastQueued=JSON.stringify(data);diskReady=true;queue=pendingOnBoot;
    if(queue.length){data=copy(queue[queue.length-1].data);lastQueued=JSON.stringify(data);flushQueue()}
    else status('● 파일 저장 연결 완료');
    return;
   }catch(error){
    queue=readJournal();
    if(queue.length){data=copy(queue[queue.length-1].data);lastSaved=JSON.stringify(queue[0].base);lastQueued=JSON.stringify(data);status('저장 대기 · 서버 연결 후 재시도',true);return}
    const snap=readSnapshot();
    if(snap){data=snap.data;revision=snap.revision||'';lastSaved=lastQueued=JSON.stringify(data);diskReady=false;status('캐시 표시 중 · 서버 연결 확인 필요',true);void refreshRemote();return}
    if(cloudMode)throw error;
    $('startupStatus').textContent=connectionError(error);
    await waitForStartupRetry();
   }
  }
 }finally{startup.hidden=true;document.body.classList.remove('connection-starting')}
}
await initializeRecords();
const save=()=>{enqueueLocalChanges();if(queue.length){void flushQueue();return false}return diskReady};
let refreshingRemote=false;
async function refreshRemote(){
 if(run||refreshingRemote||flushingQueue||queue.length||JSON.stringify(data)!==lastQueued)return false;
 const base=lastQueued,baseRevision=revision;
 const stillCurrent=()=>!run&&!flushingQueue&&!queue.length&&lastQueued===base&&revision===baseRevision&&JSON.stringify(data)===base;
 refreshingRemote=true;
 try{
  const remote=await fetchRemoteRecord();
  if(!stillCurrent()||confirmationDialog.open)return false;
  revision=remote.revision;diskReady=true;conflict=false;
  if(remote.revision!==baseRevision){applyRemote(remote.data);if(base!==JSON.stringify(data))render()}
  const message=lastSaveTime?'✓ 파일 저장 완료 · '+lastSaveTime:'● 파일 저장 연결 완료';
  if($('settingsSaveStatus').textContent!==message)status(message);
  return true;
 }catch(error){
  if(stillCurrent()){diskReady=false;status(connectionError(error),true)}
  return false;
 }finally{refreshingRemote=false}
}
async function pollRemote(){
 if(run||document.hidden||confirmationDialog.open)return;
 if(queue.length||JSON.stringify(data)!==lastQueued){enqueueLocalChanges();await flushQueue();return}
 await refreshRemote();
}
setInterval(pollRemote,4500);
$('retryConnection').onclick=async()=>{const button=$('retryConnection');button.disabled=true;button.textContent='연결 중…';status('재시도 중 · 서버 연결 확인');try{await pollRemote()}finally{button.disabled=false;button.textContent='다시 연결'}};
$('manualSave').onclick=async()=>{enqueueLocalChanges();const confirmed=queue.length?await flushQueue():await refreshRemote();if(confirmed&&!queue.length&&JSON.stringify(data)===lastQueued)status('✓ 파일 저장 확인 · '+new Date().toLocaleTimeString('ko-KR'),false,true)};
let pairingUrl='',pairingTimer,devicePoll,connectionInfo=null,pairAddressUsed='',pairGeneration=0;
const pairAddressMode=$('pairAddressMode');
pairAddressMode.value='ip';
const pairRequest=(path,body={})=>apiFetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function clearPairQR(){
 pairGeneration++;clearTimeout(pairingTimer);
 if(pairingUrl)URL.revokeObjectURL(pairingUrl);
 pairingUrl='';pairAddressUsed='';$('pairQR').hidden=true;$('pairQR').removeAttribute('src');
}
function selectedPairAddress(){
 if(!connectionInfo)return '';
 return (pairAddressMode.value==='hostname'?connectionInfo.hostnameUrl:connectionInfo.ipUrl)||connectionInfo.ipUrl||connectionInfo.hostnameUrl||connectionInfo.url;
}
function showPairAddress(url=selectedPairAddress()){
 $('lanAddress').textContent=url;$('lanAddress').href=url;
}
function applyConnectionInfo(info){
 connectionInfo=info;
 $('pairAddressLabel').hidden=!info.canPair||!info.hostnameUrl;
 if(info.canPair){
  pairAddressMode.value=info.hostnameUrl?(info.ipUrl?readPreference('gugudan-pair-address',['hostname','ip'],'ip'):'hostname'):'ip';
  showPairAddress();
 }else showPairAddress(cloudMode?info.url:location.origin+'/');
 $('deviceCount').textContent=`등록된 기기 ${info.registeredDevices}대`;
 $('revokeDevices').disabled=!info.registeredDevices;
}
async function refreshDeviceCount(regenerate=true){
 const response=await apiFetch('/api/connect',{cache:'no-store'});
 if(!response.ok)throw Error();
 const info=await response.json();
 if(!$('connectPanel').open)return info;
 applyConnectionInfo(info);
 if(regenerate&&pairingUrl&&pairAddressUsed!==selectedPairAddress()&&!$('refreshPair').disabled)void issuePairQR();
 return info;
}
async function issuePairQR(skipRefresh=false){
 clearPairQR();const generation=pairGeneration;
 $('refreshPair').disabled=true;pairAddressMode.disabled=true;$('pairStatus').textContent='QR코드 발급 중…';
 try{
  if(!skipRefresh)await refreshDeviceCount(false);
  if(generation!==pairGeneration||!$('connectPanel').open)return;
  const response=await pairRequest('/api/pairing',{address:pairAddressMode.value});
  if(!response.ok)throw Error();
  const blob=await response.blob();
  if(generation!==pairGeneration||!$('connectPanel').open)return;
  pairAddressUsed=response.headers.get('X-Gugudan-Connect-URL')||selectedPairAddress();showPairAddress(pairAddressUsed);
  pairingUrl=URL.createObjectURL(blob);$('pairQR').src=pairingUrl;$('pairQR').hidden=false;
  $('pairStatus').textContent=pairAddressMode.value==='ip'&&connectionInfo?.hostnameUrl?'2분 동안 한 번만 사용 가능합니다. IP가 바뀌면 새 QR로 등록하세요.':'2분 동안 유효하며 한 번만 사용할 수 있습니다.';
  pairingTimer=setTimeout(()=>{clearPairQR();$('pairStatus').textContent='유효 시간이 지났습니다. 새 QR코드를 발급하세요.'},120000);
 }catch{if(generation===pairGeneration)$('pairStatus').textContent='QR코드 발급 실패. 컴퓨터의 연결 상태를 확인하세요.'}
 finally{if(generation===pairGeneration){$('refreshPair').disabled=false;pairAddressMode.disabled=false}}
}
async function openDeviceConnection(){
 clearInterval(devicePoll);
 try{
  const info=await refreshDeviceCount(false);
  if(!$('connectPanel').open)return;
  $('passwordForm').hidden=!info.canChangePassword;$('legacyConnect').hidden=!info.canChangePassword;
  $('pairControls').hidden=!info.canPair;
  $('installHelp').hidden=cloudMode||info.canPair||matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  $('connectHelp').textContent=info.canPair?'같은 Wi-Fi에서 내부 IP 주소로 연결하세요. 필요한 경우 맥 이름으로 연결할 수 있습니다.':'새 기기 등록은 맥의 기기 연결 메뉴에서 할 수 있습니다.';
  if(info.canPair){
   if(!info.hostnameUrl)$('connectHelp').textContent='컴퓨터와 아이폰을 같은 Wi-Fi에 연결하세요.';
   $('lanQR').hidden=true;
   await issuePairQR(true);
   if($('connectPanel').open)devicePoll=setInterval(()=>refreshDeviceCount().catch(()=>{}),3000);
  }else if(cloudMode){
   const qr=await apiFetch('/connect.svg');
   if(qr.ok){$('lanQR').src=URL.createObjectURL(await qr.blob());$('lanQR').hidden=false}
  }
 }catch{$('connectHelp').textContent='기기 연결 정보를 불러오지 못했습니다.'}
}
$('refreshPair').onclick=()=>issuePairQR(false);
pairAddressMode.onchange=()=>{writePreference('gugudan-pair-address',pairAddressMode.value);showPairAddress();void issuePairQR(true)};
$('revokeDevices').onclick=async()=>{
 if(!await confirmAction('등록된 모든 기기의 자동 로그인을 해제할까요?'))return;
 try{
  const response=await pairRequest('/api/devices/revoke');
  if(!response.ok)throw Error();
  clearPairQR();await refreshDeviceCount();$('pairStatus').textContent='등록 기기를 모두 해제했습니다. 새 QR코드를 발급할 수 있습니다.';
 }catch{$('pairStatus').textContent='등록 해제에 실패했습니다.'}
};
$('connectPanel').addEventListener('close',()=>{clearPairQR();clearInterval(devicePoll);if(cloudMode&&$('lanQR').src.startsWith('blob:'))URL.revokeObjectURL($('lanQR').src)});
$('passwordForm').addEventListener('submit',async e=>{e.preventDefault();const p=$('newPassword').value,c=$('confirmPassword').value,status=$('passwordStatus');if(!/^(?:[0-9]{4}|[!-~]{8,64})$/.test(p)){status.textContent='공백 없이 숫자 4자리 또는 영문·숫자·기호 8~64자를 입력하세요.';return}if(p!==c){status.textContent='비밀번호가 일치하지 않습니다.';return}try{const r=await apiFetch('/api/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:p})});if(!r.ok)throw Error();e.target.reset();status.textContent='비밀번호 변경 완료. 아이폰에서 새 비밀번호로 로그인하세요.'}catch{status.textContent='변경 실패. 컴퓨터에서 접속 중인지 확인하세요.'}});window.addEventListener('online',pollRemote);window.addEventListener('focus',pollRemote);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&(!diskReady||JSON.stringify(data)!==lastSaved))save();else if(document.visibilityState==='visible')pollRemote()});$('exportData').onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='gugudan_backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
$('importData').onclick=()=>{if(!run)$('importFile').click()};$('importFile').onchange=async()=>{const f=$('importFile').files[0];$('importFile').value='';if(!f||run)return;try{const v=JSON.parse(await f.text());delete v._applied;if(!validData(v))throw Error('잘못된 저장파일');if(run||!await confirmAction('현재 모든 학생 기록을 이 백업으로 교체할까요?'))return;data=v;save();$('result').hidden=true;render()}catch(e){alert('백업을 불러올 수 없습니다: '+e.message)}};
window.addEventListener('beforeunload',e=>{if(queue.length||JSON.stringify(data)!==lastQueued){e.preventDefault();e.returnValue=''}});
// The desktop window follows the same unsaved-record rule as the browser.
window.gugudanPrepareClose=()=>{if(queue.length||JSON.stringify(data)!==lastQueued)save();return !run&&!queue.length&&JSON.stringify(data)===lastQueued};
function readPreference(name, allowed, fallback){
 try{const value=localStorage.getItem(name);return allowed.includes(value)?value:fallback}catch{return fallback}
}
function writePreference(name,value){try{localStorage.setItem(name,value)}catch{}}
const modePreference='gugudan-v29-display-testMode';
const randomLimitPreference='gugudan-v29-display-randomLimit';
const practiceLimitPreference='gugudan-v29-display-practiceLimit';
const activeStudentPreference='gugudan-v29-display-activeStudent';
try{const savedStudent=localStorage.getItem(activeStudentPreference);if(savedStudent&&Object.hasOwn(data.students,savedStudent))data.active=savedStudent}catch{}
$('mode').value=readPreference(modePreference,['oral','bubble'],'oral');
writePreference(modePreference,$('mode').value);
const mapModeGroup=document.createElement('div');mapModeGroup.className='settings-group map-exam-settings';mapModeGroup.innerHTML='<h3 id="mapExamTitle">검사 방식</h3><select id="mapExamMode" aria-labelledby="mapExamTitle"><option value="oral">말하기 · 교사 채점</option><option value="bubble">학생 자기주도 · 둥둥 선택지</option></select>';$('settingsPanel').querySelector('.settings-body').prepend(mapModeGroup);const mapMode=mapModeGroup.querySelector('select');mapMode.value=$('mode').value;mapMode.addEventListener('change',()=>{$('mode').value=mapMode.value;$('mode').dispatchEvent(new Event('change',{bubbles:true}))});function syncMapExamMode(){mapMode.value=$('mode').value;mapMode.disabled=$('mode').disabled;mapMode.dispatchEvent(new Event('input',{bubbles:true}))}$('mode').addEventListener('change',syncMapExamMode);$('settingsPanel').addEventListener('toggle',syncMapExamMode);new MutationObserver(syncMapExamMode).observe($('mode'),{attributes:true,attributeFilter:['disabled']});enhanceSelect(mapMode);
enhanceSelect($('student'));enhanceSelect($('mode'));enhanceSelect($('randomLimit'));enhanceSelect($('practiceLimit'));
const saveModePreference=()=>{writePreference(modePreference,$('mode').value);updateLearningControls()};
$('mode').addEventListener('change',saveModePreference);
$('mode').addEventListener('input',saveModePreference);
const randomSeconds=()=>{const local=readPreference(randomLimitPreference,['2','3','4','5'],'');if(local)return Number(local);return [2,3,4,5].includes(Number(data.randomLimit))?Number(data.randomLimit):3};
$('randomLimit').value=String(randomSeconds());
$('randomLimit').onchange=()=>{if(!run){const v=Number($('randomLimit').value);writePreference(randomLimitPreference,String(v));data.randomLimit=v;save();updateLearningControls();$('result').hidden=true}};
const practiceSeconds=()=>{const local=readPreference(practiceLimitPreference,['3','4','5','6'],'');if(local)return Number(local);return [3,4,5,6].includes(Number(data.practiceLimit))?Number(data.practiceLimit):5};
$('practiceLimit').value=String(practiceSeconds());
$('practiceLimit').onchange=()=>{if(!run){const v=Number($('practiceLimit').value);writePreference(practiceLimitPreference,String(v));data.practiceLimit=v;save();updateLearningControls()}};
const state=()=>data.students[data.active];
const practiceRecord=s=>s.practice ||= {days:{},items:{}};
function choices(a,b,n){const correct=a*b,near=[a*(b-1),a*(b+1),(a-1)*b,(a+1)*b,a*(b-2),a*(b+2),(a-2)*b,(a+2)*b];let opts=[correct,...shuffle([...new Set(near.filter(v=>v>0&&v<=81&&v!==correct))]).slice(0,n-1)];for(const v of shuffle(Array.from({length:81},(_,i)=>i+1)))if(opts.length<n&&!opts.includes(v))opts.push(v);return shuffle(opts)}
function adaptiveNine(ds,s){const items=s.practice?.items||{};const weight=q=>{const k=q.join(','),p=items[k]||{};return 1+Math.min(12,Math.max(0,(s.wrong[k]||0)*2+(p.wrong||0)*2-(p.streak||0)*2))};const pick=pool=>{let x=Math.random()*pool.reduce((a,q)=>a+weight(q),0);let i=pool.findIndex(q=>(x-=weight(q))<0);return pool.splice(i<0?pool.length-1:i,1)[0]};let pool=pairs(ds),out=[];for(const a of ds){let g=pool.filter(q=>q[0]===a),q=pick(g);out.push(q);pool=pool.filter(x=>x.join(',')!==q.join(','))}while(out.length<9&&pool.length)out.push(pick(pool));return shuffle(out)}
const practiceKeys=s=>[...new Set([...Object.keys(s.wrong),...Object.entries(s.practice?.items||{}).filter(([,v])=>v.wrong>0).map(([k])=>k)])];
function buildPractice(s){let sec=document.createElement('section');sec.className='practice-panel';let h=document.createElement('h2');h.textContent='자기주도 학습 기록';sec.append(h);const p=s.practice||{days:{},items:{}};const rows=Object.entries(p.days||{});let note=document.createElement('p');note.className='muted';note.textContent='공식 통과와 별도로 저장됩니다. 연습에서 틀린 문제는 다음 혼합 연습에 우선 출제됩니다.';sec.append(note);let stats=document.createElement('p');stats.textContent=`완료한 연습 ${rows.reduce((a,[,v])=>a+v.attempts,0)}회 · 연습 오답 ${Object.values(p.items||{}).reduce((a,v)=>a+v.wrong,0)}회`;sec.append(stats);let table=document.createElement('table');table.innerHTML='<thead><tr><th>연습</th><th>완료 횟수</th><th>최고 정답률</th></tr></thead>';let tb=document.createElement('tbody');for(const [d,v] of rows){let tr=document.createElement('tr');for(const text of [d==='24'?'최종 오답':d==='25'?'오답 복습':d+'일차',v.attempts+'회',v.best+'%']){let td=document.createElement('td');td.textContent=text;tr.append(td)}tb.append(tr)}table.append(tb);sec.append(table);let list=document.createElement('p');list.textContent='연습 오답: '+(Object.entries(p.items||{}).filter(([,v])=>v.wrong).sort((a,b)=>b[1].wrong-a[1].wrong).map(([k,v])=>k.replace(',','×')+' ('+v.wrong+'회)').join(' · ')||'없음');sec.append(list);let b=document.createElement('button');b.className='danger-action';b.textContent='자기주도 기록 초기화';b.disabled=!s.practice;b.onclick=async()=>{if(!run&&await confirmAction('선택 학생의 자기주도 기록만 초기화할까요? 공식 기록은 유지됩니다.')&&!run&&state()===s){delete s.practice;refreshRecords()}};sec.append(b);return sec}
const scope=d=>d<=8?[order[d-1]]:d<=16?[order[d-9]]:order.slice(0,d-15);const shuffle=a=>{for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};const pairs=ds=>ds.flatMap(a=>Array.from({length:9},(_,i)=>[a,i+1]));const mixedNine=ds=>{const groups=shuffle(ds.slice()).map(a=>shuffle(pairs([a])));const out=[];while(out.length<9){for(const group of groups){if(out.length===9)break;out.push(group.pop())}}return shuffle(out)};const blankRecord=(character='boy',outfitId='default')=>({passed:[],wrong:{},finalWrong:{},crown:false,character,outfitId});
let dashboardGameOrigin=null;
function beginDashboardGame(){
 if(dashboardGameOrigin||!document.body.classList.contains('dashboard-home')||document.body.dataset.learningView!=='list')return;
 // Switch the exam presentation temporarily without changing the saved map preference.
 dashboardGameOrigin={learningView:document.body.dataset.learningView,view:document.body.dataset.view};
 document.body.dataset.learningView='map';document.body.dataset.view='days';
}
function endDashboardGame(){
 if(!dashboardGameOrigin)return false;
 Object.assign(document.body.dataset,dashboardGameOrigin);
 dashboardGameOrigin=null;return true;
}
function focusGameCheckpoint(day,fromDashboard=false){
 const root=fromDashboard?'#teacherDashboard':'#home';
 const point=document.querySelector(`${root} .map-point[data-day="${day}"]`);
 if(point?.getClientRects().length)point.focus({preventScroll:true});
 else document.querySelector('.view-tabs button[aria-pressed=true]')?.focus({preventScroll:true});
}
function mapReturnButton(day){
 const button=document.createElement('button');button.type='button';button.textContent=dashboardGameOrigin?'홈 화면으로':'모험 맵으로';
 button.onclick=()=>{$('result').hidden=true;focusGameCheckpoint(day,endDashboardGame());scheduleAdventureAdvance();setTimeout(()=>scheduleAdventureAdvance(),80)};
 return button;
}
function refreshRecords(){save();$('result').hidden=true;render()}
const manualPassDialog=document.createElement('dialog');
manualPassDialog.id='manualPassDialog';manualPassDialog.setAttribute('aria-labelledby','manualPassTitle');manualPassDialog.setAttribute('aria-describedby','manualPassMessage');
manualPassDialog.innerHTML='<form method="dialog"><div class="confirmation-heading"><h2 id="manualPassTitle" role="status"></h2><button type="button" class="window-close" aria-label="통과 완료 창 닫기" title="닫기">×</button></div><p id="manualPassMessage"></p><p class="manual-pass-note">검사를 실시하지 않아 정답 수, 검사 시간, 오답 기록은 생성하지 않았습니다.</p><div class="confirmation-actions"><button class="primary" autofocus>확인</button></div></form>';
document.body.append(manualPassDialog);
manualPassDialog.querySelector('.window-close').onclick=()=>manualPassDialog.close();
function showManualPassResult(name,day,dans,recorded,fromDashboard){
 manualPassDialog.dataset.game=String(fullAdventureView());
 const heading=$('manualPassTitle');heading.textContent=recorded?'통과 처리 및 저장 완료':'통과 처리됨 · 저장 대기';
 $('manualPassMessage').textContent=`${name} 학생 · ${day}일차 · ${dans}단`;
 if(!recorded)pendingPassResult={element:heading,connectedText:'통과 처리 및 저장 완료'};
 manualPassDialog.addEventListener('close',()=>{
  if(fromDashboard||document.body.dataset.learningView==='map'){
   focusGameCheckpoint(day,fromDashboard);
   scheduleAdventureAdvance();
   setTimeout(()=>scheduleAdventureAdvance(),80);
  }
  else document.querySelector(`#home .day-tile[data-day="${day}"]>button`)?.focus({preventScroll:true});
 },{once:true});
 manualPassDialog.showModal();manualPassDialog.querySelector('.primary').focus({preventScroll:true});
}
async function manualPass(s,d,name=data.active,fromDashboard=false){
 if(run||data.active!==name||!data.students[name])return;
 s=data.students[name];if(s.passed.includes(d))return;
 const dans=scope(d).join('·');
 if(!await confirmAction(`${name} 학생의 ${d}일차 (${dans}단)를 검사 없이 통과 처리할까요?`,{title:'통과 처리',confirmLabel:'통과 처리'}))return;
 if(run||data.active!==name||!data.students[name])return;
 s=data.students[name];if(s.passed.includes(d))return;
 const previousRewards=earnedRewards(s).length;
 s.passed.push(d);s.passed.sort((a,b)=>a-b);
 queueAdventureAdvance(s,d);
 const newStageReward=earnedRewards(s).length>previousRewards;
 save();$('result').hidden=true;render();
 if(!newStageReward)playGameSound('pass');
 showManualPassResult(name,d,dans,diskReady&&!queue.length,fromDashboard);
}

const bulkPassDialog=document.createElement('dialog');
bulkPassDialog.id='bulkPassDialog';
bulkPassDialog.setAttribute('aria-labelledby','bulkPassTitle');
bulkPassDialog.innerHTML='<form method="dialog"><div class="confirmation-heading"><h2 id="bulkPassTitle">여러 일차 통과 처리</h2><button type="button" class="window-close" aria-label="닫기">×</button></div><p class="bulk-pass-student"></p><div class="bulk-pass-tools"><button type="button" data-select-all>미통과 전체 선택</button><button type="button" data-clear>선택 해제</button><span role="status" data-count></span></div><div class="bulk-pass-days"></div><div class="confirmation-actions"><button type="button" data-cancel>취소</button><button type="submit" class="primary" disabled>선택 항목 통과 처리</button></div></form>';
document.body.append(bulkPassDialog);
bulkPassDialog.querySelector('.window-close').onclick=bulkPassDialog.querySelector('[data-cancel]').onclick=()=>bulkPassDialog.close();
function openBulkPass(){
 if(run||bulkPassDialog.open)return;
 const name=data.active,record=data.students[name];
 if(!record)return;
 bulkPassDialog.dataset.game='false';
 bulkPassDialog.querySelector('.bulk-pass-student').textContent=`${name} 학생 · 통과 처리할 일차를 선택하세요.`;
 const grid=bulkPassDialog.querySelector('.bulk-pass-days');grid.replaceChildren();
 const submit=bulkPassDialog.querySelector('[type=submit]');
 const update=()=>{const count=grid.querySelectorAll('input:checked').length,badge=bulkPassDialog.querySelector('[data-count]');badge.textContent=`${count}개 선택`;badge.dataset.active=String(count>0);submit.disabled=!count};
 const bulkStages=[
  {title:'1단계 · 순서대로 외우기',from:1,to:8},
  {title:'2단계 · 각 단 랜덤 외우기',from:9,to:16},
  {title:'3단계 · 누적 랜덤 외우기',from:17,to:23}
 ];
 for(const stage of bulkStages){
  const total=stage.to-stage.from+1;
  let doneCount=0;
  const section=document.createElement('section');
  section.className='bulk-pass-group';
  const stageGrid=document.createElement('div');
  stageGrid.className='bulk-pass-group-grid';
  for(let day=stage.from;day<=stage.to;day++){
   const passed=record.passed.includes(day);
   if(passed)doneCount++;
   const label=document.createElement('label'),input=document.createElement('input'),body=document.createElement('span'),top=document.createElement('span'),dayEl=document.createElement('strong'),scopeEl=document.createElement('span');
   input.type='checkbox';input.value=String(day);input.disabled=passed;
   input.onchange=update;
   body.className='bulk-pass-card-body';
   top.className='bulk-pass-card-top';
   dayEl.className='bulk-pass-day';dayEl.textContent=`${day}일차`;
   top.append(dayEl);
   if(passed){const badge=document.createElement('span');badge.className='bulk-pass-badge';badge.textContent='통과';top.append(badge)}
   scopeEl.className='bulk-pass-scope';scopeEl.textContent=`${scope(day).join('·')}단`;
   body.append(top,scopeEl);
   label.append(input,body);
   stageGrid.append(label);
  }
  const head=document.createElement('div');
  head.className='bulk-pass-group-head';
  head.innerHTML=`<span class="bulk-pass-group-title">${stage.title}</span><span class="bulk-pass-group-count">${doneCount} / ${total} 통과</span>`;
  section.append(head,stageGrid);
  grid.append(section);
 }
 bulkPassDialog.querySelector('[data-select-all]').onclick=()=>{grid.querySelectorAll('input:not(:disabled)').forEach(input=>input.checked=true);update()};
 bulkPassDialog.querySelector('[data-clear]').onclick=()=>{grid.querySelectorAll('input').forEach(input=>input.checked=false);update()};
 bulkPassDialog.querySelector('form').onsubmit=async event=>{
  event.preventDefault();
  const selected=[...grid.querySelectorAll('input:checked:not(:disabled)')].map(input=>Number(input.value));
  if(!selected.length)return;
  bulkPassDialog.close();
  if(run||data.active!==name||!data.students[name])return;
  const description=selected.map(day=>`${day}일차 (${scope(day).join('·')}단)`).join(', ');
  if(!await confirmAction(`${name} 학생의 다음 ${selected.length}개 일차를 검사 없이 통과 처리할까요?\n${description}`,{title:'여러 일차 통과 처리',confirmLabel:'선택 항목 통과 처리'}))return;
  if(run||data.active!==name||!data.students[name])return;
  const student=data.students[name],days=selected.filter(day=>!student.passed.includes(day));
  if(!days.length)return;
  student.passed.push(...days);student.passed.sort((a,b)=>a-b);
  save();$('result').hidden=true;render();
  showManualPassResult(name,days[days.length-1],scope(days[days.length-1]).join('·'),diskReady&&!queue.length,false);
  $('manualPassMessage').textContent=`${name} 학생 · ${days.length}개 일차 통과 완료 · ${days.map(day=>day+'일차').join(', ')}`;
 };
 update();bulkPassDialog.showModal();
}

async function deleteDayPass(s,d,name=data.active){
 if(run||data.active!==name||!data.students[name]?.passed.includes(d))return;
 if(!await confirmAction(`${name} 학생의 ${d}일차 (${scope(d).join('·')}단) 통과 기록만 삭제할까요? 다른 일차와 오답 기록은 유지됩니다. 왕관 획득 상태는 해제됩니다.`,{title:"통과 기록 삭제",confirmLabel:"삭제"}))return;
 if(run||data.active!==name||!data.students[name])return;
 s=data.students[name];
 if(!s.passed.includes(d))return;
 s.passed=s.passed.filter(x=>x!==d);s.crown=false;refreshRecords();
}
// Final artwork can replace these URLs without changing progress or checkpoint behavior.
const adventureMapAssets={manifest:'/assets/asset_manifest.json',map:'/assets/maps/school_map_planted_signs_3172x1984.png',portraitMap:'/assets/maps/school_map_portrait_planted_signs.png',checkpoints:{unpassed:'/assets/checkpoints/unpassed.png',active:'/assets/checkpoints/active.png',passed:'/assets/checkpoints/passed.png',locked:'/assets/checkpoints/locked.png',stageFlag:'/assets/checkpoints/stage_flag.png',finalTrophy:'/assets/checkpoints/final_trophy.png'},characters:{boy:{sheet:'/assets/characters/student_sprite_assets/boy_sprites.png',idleSheet:'/assets/characters/student_sprite_assets/boy_idle_sprites.png',image:[1586,1192],visible:{x:270,y:13,width:106,height:187}},girl:{sheet:'/assets/characters/student_sprite_assets/girl_sprites.png',idleSheet:'/assets/characters/student_sprite_assets/girl_idle_sprites.png',image:[1586,1192],visible:{x:263,y:15,width:111,height:181}}},rewards:{flagGreen:'/assets/rewards/flag_green.png',flagBlue:'/assets/rewards/flag_blue.png',flagGold:'/assets/rewards/flag_gold.png',star:'/assets/rewards/star.png',medalGold:'/assets/rewards/medal_gold.png',medalSilver:'/assets/rewards/medal_silver.png',medalBronze:'/assets/rewards/medal_bronze.png',trophy:'/assets/rewards/trophy.png',crown:'/assets/rewards/crown.png',sparkleSingle:'/assets/rewards/sparkle_single.png',sparklePair:'/assets/rewards/sparkle_pair.png',sparkleCluster:'/assets/rewards/sparkle_cluster.png'},ui:{missionPanel:'/assets/ui/mission_panel.png',dialogPanel:'/assets/ui/dialog_panel.png',speechBubble:'/assets/ui/speech_bubble.png',resultPanel:'/assets/ui/result_panel.png',buttonDefault:'/assets/ui/button_default.png',buttonSelected:'/assets/ui/button_selected.png',buttonDisabled:'/assets/ui/button_disabled.png',buttonPressed:'/assets/ui/button_pressed.png',rewardFrame:'/assets/ui/reward_frame.png',progressTrack:'/assets/ui/progress_track.png',progressFill:'/assets/ui/progress_fill.png',completionBadge:'/assets/ui/completion_badge.png'}};
function buildAdventureMap(s){const sec=document.createElement('section');sec.className='adventure-panel';sec.setAttribute('aria-labelledby','adventureTitle');const head=document.createElement('div');head.className='adventure-head';const copy=document.createElement('div');const h=document.createElement('h2');h.id='adventureTitle';h.textContent='구구단 학교 모험 맵';const intro=document.createElement('p');intro.textContent='체크포인트를 눌러 검사하거나 기록을 관리하세요.';copy.append(h,intro);const summary=document.createElement('span');summary.className='adventure-summary';summary.textContent=`${data.active} · ${s.passed.length}/23 통과 · 오답 ${Object.keys(s.wrong).length}개`;head.append(copy,summary);const map=document.createElement('div');map.className='adventure-map';map.dataset.assetSet=adventureMapAssets.backgroundImage||adventureMapAssets.checkpointImage?'custom':'temporary';map.setAttribute('aria-label','23개 학습 체크포인트 경로');if(adventureMapAssets.backgroundImage)map.style.setProperty('--map-background-image',`url("${adventureMapAssets.backgroundImage}")`);if(adventureMapAssets.checkpointImage)map.style.setProperty('--checkpoint-image',`url("${adventureMapAssets.checkpointImage}")`);const coords=[];for(let row=0;row<6;row++){const count=row===5?3:4,xs=count===3?[25,50,75]:[12,37,63,88],ordered=row%2?xs.slice().reverse():xs;for(const x of ordered)coords.push([x,90-row*16])}const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('class','map-route');svg.setAttribute('viewBox','0 0 1000 1400');svg.setAttribute('aria-hidden','true');const route=document.createElementNS('http://www.w3.org/2000/svg','path');route.setAttribute('d',coords.map(([x,y],i)=>`${i?'L':'M'} ${x*10} ${y*14}`).join(' '));svg.append(route);map.append(svg);const detail=document.createElement('div');detail.className='map-detail';detail.tabIndex=-1;const next=Array.from({length:23},(_,i)=>i+1).find(d=>!s.passed.includes(d))||23;function select(d,move=false){map.querySelectorAll('.map-point').forEach(point=>point.setAttribute('aria-pressed',String(Number(point.dataset.day)===d)));detail.replaceChildren();const text=document.createElement('div');text.className='map-detail-copy';const title=document.createElement('h3');title.textContent=`${d}일차 · ${scope(d).join('·')}단`;const stateText=document.createElement('p');stateText.textContent=s.passed.includes(d)?'통과 완료 · 다시 검사하거나 기록을 삭제할 수 있습니다.':'아직 통과하지 않은 지점입니다.';text.append(title,stateText);const actions=document.createElement('div');actions.className='map-detail-actions';const startButton=document.createElement('button');startButton.type='button';startButton.className='primary';startButton.textContent=d>8&&$('mode').value==='bubble'?'자기주도 시작':'검사 시작';startButton.onclick=()=>start(d);actions.append(startButton);if(d>8){const alt=document.createElement('button');alt.type='button';alt.textContent=$('mode').value==='bubble'?'교사 검사':'자기주도';alt.onclick=()=>start(d,$('mode').value==='bubble'?'oral':'bubble');actions.append(alt)}const recordButton=document.createElement('button');recordButton.type='button';if(s.passed.includes(d)){recordButton.className='danger-action';recordButton.textContent='기록 삭제';recordButton.onclick=()=>deleteDayPass(s,d)}else{recordButton.textContent='통과 처리';recordButton.onclick=()=>manualPass(s,d)}actions.append(recordButton);detail.append(text,actions);if(move)detail.scrollIntoView({block:'nearest',behavior:'smooth'})}coords.forEach(([x,y],i)=>{const d=i+1,point=document.createElement('button');point.type='button';point.className='map-point'+(s.passed.includes(d)?' done':'')+(d===next?' next':'');point.dataset.day=String(d);point.style.setProperty('--map-x',x+'%');point.style.setProperty('--map-y',y+'%');point.textContent=String(d);point.setAttribute('aria-label',`${d}일차 ${scope(d).join('·')}단 · ${s.passed.includes(d)?'통과 완료':'미통과'}`);point.onclick=()=>select(d,true);map.append(point)});select(next);sec.append(head,map,detail);return sec}
function characterSprite(kind){const asset=adventureMapAssets.characters[kind],scale=.28,visible=asset.visible,frame=document.createElement('span'),img=document.createElement('img');frame.className='map-character';frame.setAttribute('aria-hidden','true');img.src=asset.sheet;img.alt='';img.style.width=`calc(${(asset.image[0]*scale).toFixed(3)}px * var(--char-scale,2))`;img.style.height=`calc(${(asset.image[1]*scale).toFixed(3)}px * var(--char-scale,2))`;img.style.left=`calc(${(24-(visible.x+visible.width/2)*scale).toFixed(3)}px * var(--char-scale,2))`;img.style.top=`calc(${(62-(visible.y+visible.height)*scale).toFixed(3)}px * var(--char-scale,2))`;frame.append(img);return frame}
function buildAdventureMapV33(s){const sec=document.createElement('section');sec.className='adventure-panel';sec.setAttribute('aria-labelledby','adventureTitle');const head=document.createElement('div');head.className='adventure-head';const copy=document.createElement('div'),h=document.createElement('h2'),intro=document.createElement('p');h.id='adventureTitle';h.textContent='구구단 학교 모험 맵';intro.textContent='가로 맵의 체크포인트를 눌러 검사하거나 기록을 관리하세요.';copy.append(h,intro);const summary=document.createElement('span');summary.className='adventure-summary';summary.textContent=`${data.active} · ${s.passed.length}/23 통과 · 오답 ${Object.keys(s.wrong).length}개`;head.append(copy,summary);const viewport=document.createElement('div');viewport.className='adventure-map-viewport';viewport.setAttribute('role','region');viewport.setAttribute('aria-label','학교 모험 맵');viewport.tabIndex=0;const map=document.createElement('div');map.className='adventure-map';map.dataset.assetSet='v33';map.style.setProperty('--map-background-image',`url("${adventureMapAssets.map}")`);const coords=[[9,88],[17,89],[25,89],[34,89],[43,89],[52,88],[60,86],[58,78],[52,73],[45,70],[38,69],[33,65],[39,61],[48,59],[58,60],[68,62],[75,56],[82,50],[84,42],[78,35],[74,27],[82,22],[90,18]];const next=Array.from({length:23},(_,i)=>i+1).find(d=>!s.passed.includes(d))||23;const detail=document.createElement('div');detail.className='map-detail';detail.tabIndex=-1;function checkpointAsset(d){if(d===23)return adventureMapAssets.checkpoints.finalTrophy;if(s.passed.includes(d)&&(d===8||d===16))return adventureMapAssets.checkpoints.stageFlag;if(s.passed.includes(d))return adventureMapAssets.checkpoints.passed;if(d===next)return adventureMapAssets.checkpoints.active;return adventureMapAssets.checkpoints.unpassed}function select(d,move=false){map.querySelectorAll('.map-point').forEach(point=>point.setAttribute('aria-pressed',String(Number(point.dataset.day)===d)));detail.replaceChildren();const text=document.createElement('div');text.className='map-detail-copy';const title=document.createElement('h3');title.textContent=`${d}일차 · ${scope(d).join('·')}단`;const stateText=document.createElement('p');stateText.textContent=s.passed.includes(d)?'통과 완료 · 다시 검사하거나 기록을 삭제할 수 있습니다.':'아직 통과하지 않은 지점입니다.';text.append(title,stateText);const actions=document.createElement('div');actions.className='map-detail-actions';const startButton=document.createElement('button');startButton.type='button';startButton.className='primary';startButton.textContent=d>8&&$('mode').value==='bubble'?'자기주도 시작':'검사 시작';startButton.onclick=()=>start(d);actions.append(startButton);if(d>8){const alt=document.createElement('button');alt.type='button';alt.textContent=$('mode').value==='bubble'?'교사 검사':'자기주도';alt.onclick=()=>start(d,$('mode').value==='bubble'?'oral':'bubble');actions.append(alt)}const recordButton=document.createElement('button');recordButton.type='button';if(s.passed.includes(d)){recordButton.className='danger-action';recordButton.textContent='기록 삭제';recordButton.onclick=()=>deleteDayPass(s,d)}else{recordButton.textContent='통과 처리';recordButton.onclick=()=>manualPass(s,d)}actions.append(recordButton);detail.append(text,actions);if(move)detail.scrollIntoView({block:'nearest',behavior:'smooth'})}coords.forEach(([x,y],i)=>{const d=i+1,point=document.createElement('button');point.type='button';point.className='map-point'+(s.passed.includes(d)?' done':'')+(d===next?' next':'');point.dataset.day=String(d);point.style.setProperty('--map-x',x+'%');point.style.setProperty('--map-y',y+'%');point.style.setProperty('--checkpoint-image',`url("${checkpointAsset(d)}")`);point.textContent=String(d);point.setAttribute('aria-label',`${d}일차 ${scope(d).join('·')}단 · ${s.passed.includes(d)?'통과 완료':'미통과'}`);point.onclick=()=>select(d,true);map.append(point)});const [nextX,nextY]=coords[next-1],party=document.createElement('div');party.className='map-party';party.style.setProperty('--map-x',nextX+'%');party.style.setProperty('--map-y',nextY+'%');party.append(characterSprite('boy'),characterSprite('girl'));map.append(party);const rewards=document.createElement('div');rewards.className='map-rewards';const earned=[];if(s.passed.includes(8))earned.push(adventureMapAssets.rewards.flagGreen);if(s.passed.includes(16))earned.push(adventureMapAssets.rewards.flagBlue);if(s.passed.includes(23))earned.push(adventureMapAssets.rewards.flagGold);if(s.crown)earned.push(adventureMapAssets.rewards.crown);for(const src of earned){const img=document.createElement('img');img.src=src;img.alt='';rewards.append(img)}if(earned.length)map.append(rewards);viewport.append(map);select(next);sec.append(head,viewport,detail);return sec}
const mobileDisplay=matchMedia('(max-width:1023px), (pointer:coarse) and (hover:none)');
const portraitMap=matchMedia('(max-width:1023px) and (orientation:portrait), (pointer:coarse) and (hover:none) and (orientation:portrait)');
function setMapPosition(element,point){
 element.style.setProperty('--map-x',point.x+'%');element.style.setProperty('--map-y',point.y+'%');
 element.style.setProperty('--portrait-x',point.portrait.x+'%');element.style.setProperty('--portrait-y',point.portrait.y+'%')
}
// Move the scrollable map only far enough to reveal a checkpoint.
function revealMapCheckpoint(point,center=false){
 const viewport=point?.closest('.adventure-map-viewport');
 if(!viewport?.classList.contains('map-accessible-scroll'))return;
 const map=point.closest('.adventure-map');
 const x=point.offsetLeft,y=point.offsetTop,half=point.offsetWidth/2;
 const left=center?x-viewport.clientWidth/2:Math.min(x-half-8,Math.max(viewport.scrollLeft,x+half+8-viewport.clientWidth));
 const top=center?y-viewport.clientHeight/2:Math.min(y-half-8,Math.max(viewport.scrollTop,y+half+8-viewport.clientHeight));
 viewport.scrollTo({left:Math.max(0,Math.min(left,map.clientWidth-viewport.clientWidth)),top:Math.max(0,Math.min(top,map.clientHeight-viewport.clientHeight)),behavior:'auto'});
}
const stageColors=['#159138','#115bc5','#c85d00'];
const adventureMapLayoutPath='/assets/maps/checkpoint_coordinates.json';
let portraitMapRatio=1080/1920;
function loadAdventureMapLayout(){
 try{
  const request=new XMLHttpRequest();request.open('GET',adventureMapLayoutPath,false);request.send();
  if(request.status!==200)throw Error('좌표 파일 응답 오류');
  const layout=JSON.parse(request.responseText),points=layout.checkpoints;
  if(layout.coordinateSystem!=='percent'||!Array.isArray(points)||points.length!==23)throw Error('좌표 파일 형식 오류');
  const days=new Set(points.map(point=>point.day));
  if(days.size!==23||points.some(point=>!Number.isInteger(point.day)||point.day<1||point.day>23||typeof point.x!=='number'||typeof point.y!=='number'||point.x<4||point.x>96||point.y<6||point.y>94))throw Error('체크포인트 좌표 오류');
  const validPair=pair=>Array.isArray(pair)&&pair.length===2&&pair.every(value=>Number.isFinite(value)&&value>=0&&value<=100);
  if(!Array.isArray(layout.portrait)||layout.portrait.length!==23||!layout.portrait.every(validPair))throw Error('세로 맵 좌표 오류');
  if(Number.isFinite(layout.portraitMapWidth)&&layout.portraitMapWidth>0&&Number.isFinite(layout.portraitMapHeight)&&layout.portraitMapHeight>0)
   portraitMapRatio=layout.portraitMapWidth/layout.portraitMapHeight;
  return points.slice().sort((a,b)=>a.day-b.day).map((point,i)=>{
   const [x,y]=layout.portrait[i];
   const via=Array.isArray(layout.portraitLegs?.[i])?layout.portraitLegs[i].filter(validPair).map(([x,y])=>({x,y})):[];
   const landscapeViaNext=(layout.landscapeLegs?.[point.day]||[]).filter(validPair).map(([x,y])=>({x,y}));
   return {...point,portrait:{x,y},portraitViaNext:via,landscapeViaNext}
  })
 }catch(error){console.error('모험 맵 좌표를 불러오지 못했습니다.',error);return []}
}
const adventureMapLayout=loadAdventureMapLayout(),adventureStages=[[1,8],[9,16],[17,23]];
function adventureCheckpointState(s,day){
 if(s.passed.includes(day))return 'passed';
 const currentStage=adventureStages.findIndex(([from,to])=>Array.from({length:to-from+1},(_,i)=>from+i).some(value=>!s.passed.includes(value)));
 if(currentStage<0)return 'passed';
 const stageIndex=adventureStages.findIndex(([from,to])=>day>=from&&day<=to);
 if(stageIndex>currentStage)return 'locked';
 const [from,to]=adventureStages[currentStage],active=Array.from({length:to-from+1},(_,i)=>from+i).find(value=>!s.passed.includes(value));
 return day===active?'active':'locked'
}
function adventureLockKind(s,day){
 const stageStart=adventureStages.find(([from,to])=>day>=from&&day<=to)?.[0]||1;
 return Array.from({length:stageStart-1},(_,i)=>i+1).some(previous=>!s.passed.includes(previous))?'stage':'sequence';
}
function adventureLockLabel(s,day){
 if(adventureLockKind(s,day)==='stage')return '이전 단계 전체 통과 필요';
 const previous=Array.from({length:day-1},(_,i)=>i+1).find(value=>!s.passed.includes(value));
 return `${previous||day-1}일차 통과 필요`;
}
function adventureCheckpointAsset(day,status){
 if(status==='passed'&&day===23)return adventureMapAssets.checkpoints.finalTrophy;
 if(status==='passed'&&(day===8||day===16))return adventureMapAssets.checkpoints.stageFlag;
 return adventureMapAssets.checkpoints[status]
}
function buildAdventureMapV34(s,includeParty=true){
 const sec=document.createElement('section');sec.className='adventure-panel';sec.setAttribute('aria-labelledby','adventureTitle');
 const head=document.createElement('div');head.className='adventure-head';
 const copy=document.createElement('div'),h=document.createElement('h2'),intro=document.createElement('p');h.id='adventureTitle';h.textContent='구구단 학교 모험 맵';intro.textContent='23개 체크포인트를 선택해 학습 내용을 확인하고 검사하세요.';copy.append(h,intro);
 const summary=document.createElement('span');summary.className='adventure-summary';summary.textContent=`${data.active} · ${s.passed.length}/23 통과 · 오답 ${Object.keys(s.wrong).length}개`;head.append(copy,summary);sec.append(head);
 if(adventureMapLayout.length!==23){const error=document.createElement('p');error.className='muted';error.setAttribute('role','alert');error.textContent='체크포인트 좌표를 불러오지 못했습니다. 목록 보기에서 학습을 계속할 수 있습니다.';sec.append(error);return sec}
 const viewport=document.createElement('div');viewport.className='adventure-map-viewport';viewport.setAttribute('role','region');viewport.setAttribute('aria-label','학교 모험 맵');viewport.tabIndex=0;
 const map=document.createElement('div');map.className='adventure-map';map.dataset.assetSet='v34';map.style.setProperty('--map-background-image',`url("${adventureMapAssets.map}")`);
 map.style.setProperty('--portrait-background-image',`url("${adventureMapAssets.portraitMap}")`);
 const detail=document.createElement('div');detail.className='map-detail';detail.tabIndex=-1;
 function select(day,move=false){
  detail.dataset.day=String(day);
  map.querySelectorAll('.map-point').forEach(point=>point.setAttribute('aria-pressed',String(Number(point.dataset.day)===day)));
  detail.replaceChildren();
  const status=adventureCheckpointState(s,day),statusLabel={passed:'통과 완료',active:'도전 가능',unpassed:'미통과',locked:'잠금'}[status];
  const text=document.createElement('div');text.className='map-detail-copy';
  const title=document.createElement('h3');title.textContent=`${day}일차 · ${scope(day).join('·')}단 ${day<=8?'순서대로 외우기':'랜덤 외우기'}`;
  const stateText=document.createElement('p');stateText.textContent=status==='locked'?`${statusLabel} · ${adventureLockLabel(s,day)}`:`${statusLabel} · ${status==='passed'?'다시 검사하거나 기록을 삭제할 수 있습니다.':'체크포인트 검사를 시작할 수 있습니다.'}`;text.append(title,stateText);
  const actions=document.createElement('div');actions.className='map-detail-actions';
  const startButton=document.createElement('button');startButton.type='button';startButton.className='primary';startButton.textContent=status==='locked'?adventureLockLabel(s,day):day>8&&$('mode').value==='bubble'?'자기주도 시작':'검사 시작';startButton.disabled=status==='locked';startButton.onclick=()=>start(day);actions.append(startButton);
  if(day>8&&status!=='locked'){const alt=document.createElement('button');alt.type='button';alt.textContent=$('mode').value==='bubble'?'교사 검사':'자기주도';alt.onclick=()=>start(day,$('mode').value==='bubble'?'oral':'bubble');actions.append(alt)}
  const recordButton=document.createElement('button');recordButton.type='button';
  if(s.passed.includes(day)){recordButton.className='danger-action';recordButton.textContent='기록 삭제';recordButton.onclick=()=>deleteDayPass(s,day)}else{recordButton.textContent='통과 처리';recordButton.onclick=()=>manualPass(s,day)}
  actions.append(recordButton);detail.append(text,actions);if(move)detail.scrollIntoView({block:'nearest',behavior:'smooth'})
 }
 for(const pointData of adventureMapLayout){
  const day=pointData.day,status=adventureCheckpointState(s,day),point=document.createElement('button');point.type='button';point.className=`map-point ${status}${status==='active'?' next':''}`;point.dataset.day=String(day);point.dataset.state=status;setMapPosition(point,pointData);const stage=adventureStages.findIndex(([,end])=>day<=end);point.dataset.stage=String(stage+1);point.style.setProperty('--tone',stageColors[stage]);point.style.setProperty('--light',['#8ee63c','#52caff','#ffcf39'][stage]);point.style.setProperty('--checkpoint-image',`url("${adventureCheckpointAsset(day,status)}")`);point.textContent=String(day);point.setAttribute('aria-label',`${day}일차 ${scope(day).join('·')}단 · ${{passed:'통과 완료',active:'도전 가능',unpassed:'미통과',locked:'잠금'}[status]}`);point.setAttribute('aria-disabled',String(status==='locked'));if(status==='locked')point.tabIndex=-1;if(status==='locked'){
   const kind=adventureLockKind(s,day),label=adventureLockLabel(s,day);point.dataset.lockKind=kind;
   point.title=label;point.setAttribute('aria-label',`${day}일차 ${scope(day).join('·')}단 · ${label}`);
   if(kind==='sequence'){
    point.style.setProperty('--checkpoint-image',`url("${adventureMapAssets.checkpoints.unpassed}")`);
    const lock=document.createElement('span');lock.className='checkpoint-sequence-lock';lock.setAttribute('aria-hidden','true');point.append(lock);
   }
  }
  point.onclick=(move=true)=>select(day,move);map.append(point)
 }
 const activeDay=adventureMapLayout.find(point=>adventureCheckpointState(s,point.day)==='active')?.day||23,activePoint=adventureMapLayout[activeDay-1],party=document.createElement('div');party.className='map-party';party.style.setProperty('--map-x',activePoint.x+'%');party.style.setProperty('--map-y',activePoint.y+'%');if(includeParty){party.append(characterSprite('boy'),characterSprite('girl'));map.append(party)}
 const rewards=document.createElement('div');rewards.className='map-rewards';const earned=[];if(s.passed.includes(8))earned.push(adventureMapAssets.rewards.flagGreen);if(s.passed.includes(16))earned.push(adventureMapAssets.rewards.flagBlue);if(s.passed.includes(23))earned.push(adventureMapAssets.rewards.flagGold);if(s.crown)earned.push(adventureMapAssets.rewards.crown);for(const src of earned){const img=document.createElement('img');img.src=src;img.alt='';rewards.append(img)}if(earned.length)map.append(rewards);
 viewport.append(map);select(activeDay);sec.append(viewport,detail);return sec
}
const studentCharacter=s=>s.character==='girl'?'girl':'boy';
const studentOutfit=s=>outfitCatalog.find(outfit=>outfit.id===s.outfitId)?.id||'default';
const outfitDefinitions=new Map(outfitCatalog.map(outfit=>[outfit.id,outfit]));
const outfitBundles=new Map();
const movementActions=['walk_front','walk_back','walk_left','walk_right','run_front','run_back','run_left','run_right','jump','celebrate','idle_front','idle_back'];
function loadStudentSpriteManifest(path){
 try{
  const request=new XMLHttpRequest();request.open('GET',path,false);request.send();
  if(request.status!==200)throw Error('스프라이트 응답 오류');
  const manifest=JSON.parse(request.responseText);
  for(const kind of ['boy','girl']){
   const character=manifest.characters?.[kind];
   if(!character||!Number.isInteger(character.image_width)||!Number.isInteger(character.image_height))throw Error('스프라이트 규격 오류');
   for(const action of movementActions){
    const frames=character.animations?.[action];
    if(frames?.length!==4||frames.some(frame=>{
     const r=frame.sourceRect,b=frame.visibleBounds;
     return !r||!b||![r.x,r.y,r.width,r.height,b.x,b.y,b.width,b.height].every(Number.isInteger)||
      r.x<0||r.y<0||r.width<=0||r.height<=0||r.x+r.width>character.image_width||r.y+r.height>character.image_height||
      b.x<r.x||b.y<r.y||b.width<=0||b.height<=0||b.x+b.width>r.x+r.width||b.y+b.height>r.y+r.height;
    }))throw Error('스프라이트 프레임 오류');
   }
  }
  return manifest;
 }catch(error){console.error('학생 스프라이트 매니페스트를 불러오지 못했습니다.',error);return null}
}
const adventureCharacterDays=new Map(),adventurePassedSnapshots=new Map();
const adventureAdvances=new Map(),adventureMapControllers=new WeakMap();
let adventureMoveToken=0,advanceScheduled=false;
function queueAdventureAdvance(s,day){
 const next=Math.min(day+1,23);
 const nextState=adventureCheckpointState(s,next);
 const activeDay=adventureMapLayout.find(point=>adventureCheckpointState(s,point.day)==='active')?.day||23;
 const target=(nextState==='locked'||nextState==='passed')?activeDay:next;
 if(target===day)return;
 adventureAdvances.set(data.active,{from:day,to:target});
 adventureCharacterDays.set(data.active,day);
}
function scheduleAdventureAdvance(retry=0){
 const count=typeof retry==='number'?retry:0;
 if(advanceScheduled||!adventureAdvances.has(data.active))return;
 advanceScheduled=true;
 requestAnimationFrame(()=>{
  advanceScheduled=false;
  if(run||document.querySelector('dialog[open]')||(!($('result').hidden)&&document.body.dataset.learningView==='map'))return;
  const map=[...document.querySelectorAll('.adventure-map')].find(element=>element.getClientRects().length&&element.clientWidth>0&&element.clientHeight>0);
  const controller=map&&adventureMapControllers.get(map);
  if(controller){controller.advance();return}
  if(count<6)setTimeout(()=>scheduleAdventureAdvance(count+1),80);
 });
}
document.addEventListener('close',scheduleAdventureAdvance,true);
const idleActions=['walk_in_place','read_book','study_book','look_around','blink_stand','stretch'];
function loadIdleManifest(path){
 try{
  const request=new XMLHttpRequest();
  request.open('GET',path,false);request.send();
  if(request.status!==200)throw Error('대기 스프라이트 응답 오류');
  const manifest=JSON.parse(request.responseText),playlist=manifest.recommendedIdlePlaylist;
  if(!Array.isArray(playlist)||playlist.length!==idleActions.length||
    idleActions.some(action=>!playlist.some(item=>item.animation===action&&Number.isFinite(item.weight)&&item.weight>0&&Number.isInteger(item.repeats)&&item.repeats>0)))throw Error('대기 재생 목록 오류');
  for(const kind of ['boy','girl']){
   const character=manifest.characters?.[kind];
   if(!character)throw Error('대기 캐릭터 정보 오류');
   const {sheetWidth,sheetHeight,frameWidth,frameHeight,footAnchor}=character;
   const hidpiScale=character.hidpiScale??manifest.hidpiScale??1;
   const logicalFrameWidth=character.logicalFrameWidth??manifest.logicalFrameSize?.width??frameWidth/hidpiScale;
   const logicalFrameHeight=character.logicalFrameHeight??manifest.logicalFrameSize?.height??frameHeight/hidpiScale;
   const positiveInteger=value=>Number.isInteger(value)&&value>0;
   if(![sheetWidth,sheetHeight,frameWidth,frameHeight].every(positiveInteger)||
    !Number.isFinite(hidpiScale)||hidpiScale<=0||
    !Number.isFinite(logicalFrameWidth)||logicalFrameWidth<=0||
    !Number.isFinite(logicalFrameHeight)||logicalFrameHeight<=0||
    Math.abs(logicalFrameWidth*hidpiScale-frameWidth)>0.0001||
    Math.abs(logicalFrameHeight*hidpiScale-frameHeight)>0.0001||
    sheetWidth%frameWidth!==0||sheetHeight%frameHeight!==0||
    !Number.isFinite(footAnchor?.x)||footAnchor.x<0||footAnchor.x>frameWidth||
    !Number.isFinite(footAnchor?.y)||footAnchor.y<0||footAnchor.y>frameHeight)throw Error('대기 시트 규격 오류');
   Object.assign(character,{hidpiScale,logicalFrameWidth,logicalFrameHeight});
   for(const action of idleActions){
    const animation=character.animations?.[action];
    if(!animation||!Array.isArray(animation.frames)||!Array.isArray(animation.frameOrder)||!animation.frameOrder.length||
     animation.frameOrder.length!==animation.frameDurationsMs?.length||
     !animation.frameDurationsMs.every(ms=>Number.isFinite(ms)&&ms>0)||
     !animation.frameOrder.every(index=>animation.frames.some(frame=>frame.index===index))||
     !animation.frames.every(frame=>{
      const b=frame.visibleBounds;
      return Number.isInteger(frame.x)&&Number.isInteger(frame.y)&&frame.x>=0&&frame.y>=0&&frame.width===frameWidth&&frame.height===frameHeight&&frame.x%frameWidth===0&&frame.y%frameHeight===0&&frame.x+frameWidth<=sheetWidth&&frame.y+frameHeight<=sheetHeight&&b&&[b.x,b.y,b.width,b.height].every(Number.isInteger)&&b.x>=0&&b.y>=0&&b.width>0&&b.height>0&&b.x+b.width<=frameWidth&&b.y+b.height<=frameHeight;
     }))throw Error('대기 프레임 오류');
   }
  }
  return manifest;
 }catch(error){console.warn('대기 스프라이트를 불러오지 못했습니다.',error);return null}
}
function loadOutfitBundle(id){
 if(outfitBundles.has(id))return outfitBundles.get(id);
 const definition=outfitDefinitions.get(id);
 if(!definition?.available)return null;
 const movement=loadStudentSpriteManifest(definition.movementManifest),idle=loadIdleManifest(definition.idleManifest);
 const bundle=movement&&(idle||id==='default')?{definition,movement,idle}:null;
 outfitBundles.set(id,bundle);return bundle;
}
function outfitBundle(record){return loadOutfitBundle(studentOutfit(record))||loadOutfitBundle('default')}
const defaultBundle=loadOutfitBundle('default');
function createAnimatedStudent(record,enableIdle=false,preview=false){
 const kind=studentCharacter(record),bundle=outfitBundle(record);
 const character=bundle.movement.characters[kind];
 const idleCharacter=enableIdle?bundle.idle?.characters[kind]:null;
 const defaultCharacter=defaultBundle.movement.characters[kind],defaultIdle=defaultBundle.idle?.characters[kind];
 const assets=bundle.definition.characters[kind];
 const frame=document.createElement('span'),img=document.createElement('img');
 frame.className='map-character';frame.setAttribute('aria-hidden','true');
 if(enableIdle)frame.classList.add('has-idle');
 frame.dataset.outfit=bundle.definition.id;
 const defaultIdleHeight=defaultIdle?defaultIdle.animations.blink_stand.frames.find(item=>item.index===0).visibleBounds.height/defaultIdle.hidpiScale:defaultCharacter.animations.walk_front[1].visibleBounds.height*.28;
 const idleStanding=idleCharacter?.animations.blink_stand.frames.find(item=>item.index===0);
 const idleDisplayScale=idleStanding?defaultIdleHeight/idleStanding.visibleBounds.height:1;
 const logicalWidth=defaultIdle?.logicalFrameWidth??48;
 const logicalHeight=enableIdle?(defaultIdle?.logicalFrameHeight??64):56;
 const anchorX=enableIdle&&defaultIdle?defaultIdle.footAnchor.x/defaultIdle.hidpiScale:logicalWidth/2;
 const anchorY=enableIdle?(defaultIdle?defaultIdle.footAnchor.y/defaultIdle.hidpiScale:62):54;
 const standingFrame=character.animations.walk_front[1].visibleBounds;
 const targetHeight=enableIdle?defaultIdleHeight:defaultCharacter.animations.walk_front[1].visibleBounds.height*.28;
 const scale=targetHeight/standingFrame.height;
 const scaled=value=>`calc(${value.toFixed(6)}px * var(--char-scale,2))`;
 if(enableIdle){frame.style.width=scaled(logicalWidth);frame.style.height=scaled(logicalHeight)}
 const sizeImage=(image,width,height,factor)=>{
  image.alt='';image.style.width=scaled(width*factor);image.style.height=scaled(height*factor);
 };
 function clipImage(image,x,y,width,height,sheetWidth,sheetHeight){
  image.style.clipPath=`inset(${100*y/sheetHeight}% ${100*(sheetWidth-x-width)/sheetWidth}% ${100*(sheetHeight-y-height)/sheetHeight}% ${100*x/sheetWidth}%)`;
 }
 // Render the school name as real vector text over the supplied shirt print.
 // The rectangles travel with each visible frame; covered or rear-facing prints have no overlay.
 const wordmarkLines=bundle.definition.wordmark;
 const svgNS='http://www.w3.org/2000/svg';
 const wordmark=wordmarkLines?document.createElementNS(svgNS,'svg'):null;
 const wordmarkParts=[];
 if(wordmark){
  wordmark.classList.add('sprite-wordmark');wordmark.setAttribute('aria-hidden','true');
  for(const line of wordmarkLines){
   const background=document.createElementNS(svgNS,'rect'),text=document.createElementNS(svgNS,'text');
   text.textContent=line;
   text.setAttribute('text-anchor','middle');
   text.setAttribute('lengthAdjust','spacingAndGlyphs');
   wordmarkParts.push({background,text});wordmark.append(background);
  }
  for(const part of wordmarkParts)wordmark.append(part.text);
 }
 function positionWordmark(lines,offsetX,offsetY,factor){
  if(!wordmark)return;
  const visible=Array.isArray(lines)&&lines.length===wordmarkParts.length;
  wordmark.toggleAttribute('hidden',!visible);
  if(!visible)return;
  const x=Math.min(...lines.map(line=>line.x)),y=Math.min(...lines.map(line=>line.y));
  const width=Math.max(...lines.map(line=>line.x+line.width))-x,height=Math.max(...lines.map(line=>line.y+line.height))-y;
  wordmark.setAttribute('viewBox',`${x} ${y} ${width} ${height}`);
  wordmark.style.left=scaled(offsetX+x*factor);wordmark.style.top=scaled(offsetY+y*factor);
  wordmark.style.width=scaled(width*factor);wordmark.style.height=scaled(height*factor);
  lines.forEach((line,index)=>{
   const {background,text}=wordmarkParts[index];
   for(const key of ['x','y','width','height','fill'])background.setAttribute(key,line[key]);
   text.setAttribute('x',line.x+line.width/2);
   text.setAttribute('y',line.y+line.height*.86);
   text.setAttribute('font-size',line.height*1.08);
   text.setAttribute('textLength',Math.max(1,line.width-2));
  });
 }
 sizeImage(img,character.image_width,character.image_height,scale);
 if(wordmark)img.addEventListener('load',()=>{frame.dataset.movementReady='true'});
 img.src=preview?assets.preview.image:assets.movement;frame.append(img);
 if(wordmark&&img.complete&&img.naturalWidth)frame.dataset.movementReady='true';
 let idleImage=null,idleFailed=false,idleTimer=null,idleRequested=false,lastIdleAction=null;
 if(idleCharacter){
  idleImage=document.createElement('img');sizeImage(idleImage,idleCharacter.sheetWidth,idleCharacter.sheetHeight,idleDisplayScale);
  idleImage.style.visibility='hidden';
  idleImage.addEventListener('error',()=>{idleFailed=true;if(idleRequested)setFrame('walk_front',1)});
  if(wordmark)idleImage.addEventListener('load',()=>{frame.dataset.idleReady='true'});
  idleImage.src=assets.idle;
  frame.append(idleImage);
  if(wordmark&&idleImage.complete&&idleImage.naturalWidth)frame.dataset.idleReady='true';
 }
 if(wordmark)frame.append(wordmark);
 function showMovement(action,index=0){
  const frames=character.animations[action],frameIndex=((index%frames.length)+frames.length)%frames.length;
  const bounds=frames[frameIndex].visibleBounds;
  const grounded=enableIdle&&/^(walk|run|idle)_/.test(action);
  const baseline=grounded?bounds.y+bounds.height:Math.max(...frames.map(item=>item.visibleBounds.y+item.visibleBounds.height));
  const offsetX=anchorX-(bounds.x+bounds.width/2)*scale,offsetY=anchorY-baseline*scale;
  img.style.left=scaled(offsetX);
  img.style.top=scaled(offsetY);
  positionWordmark(frames[frameIndex].wordmark,offsetX,offsetY,scale);
  clipImage(img,bounds.x,bounds.y,bounds.width,bounds.height,character.image_width,character.image_height);
  img.style.visibility='visible';if(idleImage)idleImage.style.visibility='hidden';
  frame.dataset.action=action;frame.dataset.frame=String(frameIndex);frame.dataset.sheet='movement';
 }
 function stopIdle(){
  idleRequested=false;
  if(idleTimer!==null){clearTimeout(idleTimer);idleTimer=null}
 }
 function setFrame(action,index=0){stopIdle();showMovement(action,index)}
 function showIdle(action,index){
  const cell=idleCharacter.animations[action].frames.find(item=>item.index===index);
  const offsetX=anchorX-(idleCharacter.footAnchor.x+cell.x)*idleDisplayScale,offsetY=anchorY-(idleCharacter.footAnchor.y+cell.y)*idleDisplayScale;
  idleImage.style.left=scaled(offsetX);
  idleImage.style.top=scaled(offsetY);
  positionWordmark(cell.wordmark,offsetX,offsetY,idleDisplayScale);
  // Keep the frame's supplied visible bounds while retaining its original foot anchor.
  const bounds=cell.visibleBounds;
  clipImage(idleImage,cell.x+bounds.x,cell.y+bounds.y,bounds.width,bounds.height,idleCharacter.sheetWidth,idleCharacter.sheetHeight);
  idleImage.style.visibility='visible';img.style.visibility='hidden';
  frame.dataset.action=action;frame.dataset.frame=String(index);frame.dataset.sheet='idle';
 }
 function nextIdle(){
  const playlist=bundle.idle.recommendedIdlePlaylist.filter(item=>item.animation!==lastIdleAction);
  let choice=Math.random()*playlist.reduce((sum,item)=>sum+item.weight,0);
  for(const item of playlist){choice-=item.weight;if(choice<0)return item}
  return playlist[playlist.length-1];
 }
 function startIdle(){
  stopIdle();showMovement('walk_front',1);
  if(!idleImage||idleFailed)return;
  idleRequested=true;
  let selected=null,sequenceIndex=0,repeatIndex=0;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  function schedule(ms){idleTimer=setTimeout(tick,ms)}
  function tick(){
   idleTimer=null;
   if(!idleRequested||!frame.isConnected||idleFailed){stopIdle();return}
   if(!frame.getClientRects().length||document.hidden){schedule(500);return}
   if(!idleImage.complete||!idleImage.naturalWidth){schedule(80);return}
   if(idleImage.naturalWidth!==idleCharacter.sheetWidth||idleImage.naturalHeight!==idleCharacter.sheetHeight){idleFailed=true;stopIdle();return}
   if(reduce.matches){showIdle('blink_stand',0);return}
   if(!selected){
    selected=nextIdle();lastIdleAction=selected.animation;sequenceIndex=0;repeatIndex=0;
   }
   const animation=idleCharacter.animations[selected.animation];
   showIdle(selected.animation,animation.frameOrder[sequenceIndex]);
   const duration=animation.frameDurationsMs[sequenceIndex];
   sequenceIndex++;
   if(sequenceIndex===animation.frameOrder.length){
    sequenceIndex=0;repeatIndex++;
    if(repeatIndex===selected.repeats)selected=null;
   }
   schedule(duration);
  }
  // The map is attached after it is constructed.
  schedule(0);
 }
 setFrame(preview?assets.preview.action:'walk_front',preview?assets.preview.frame:1);
 return {element:frame,setFrame,startIdle,stopIdle,anchorY,logicalHeight};
}
const characterLabel=document.createElement('label');
characterLabel.textContent='캐릭터 · 의상';
const characterSettings=document.createElement('button');
characterSettings.id='characterSettings';characterSettings.type='button';characterSettings.setAttribute('aria-haspopup','dialog');
characterLabel.append(characterSettings);$('add').after(characterLabel);
const settingsOutfitButton=document.createElement('button');
settingsOutfitButton.id='settingsOutfitButton';settingsOutfitButton.type='button';settingsOutfitButton.setAttribute('aria-haspopup','dialog');
$('settingsStudent').after(settingsOutfitButton);
function updateCharacterSettings(record){
 const label=(studentCharacter(record)==='girl'?'여학생':'남학생')+' · '+outfitDefinitions.get(studentOutfit(record)).name;
 characterSettings.textContent=label;settingsOutfitButton.textContent='의상 선택 · '+label;
const recordToolsEl=document.getElementById('recordTools');
if(recordToolsEl&&settingsOutfitButton.parentElement!==recordToolsEl.previousElementSibling){
  let group=document.getElementById('outfitToolsGroup');
  if(!group){
    group=document.createElement('div');
    group.id='outfitToolsGroup';
    group.className='settings-group outfit-tools';
    group.innerHTML='<h3 id="outfitGroupTitle">캐릭터 · 의상</h3>';
    recordToolsEl.before(group);
  }
  group.append(settingsOutfitButton);
}
}
const outfitDialog=document.createElement('dialog');
outfitDialog.id='outfitDialog';outfitDialog.setAttribute('aria-labelledby','outfitTitle');
outfitDialog.innerHTML='<form><div class="outfit-heading"><h2 id="outfitTitle">캐릭터 · 의상</h2><button id="closeOutfit" class="window-close" type="button" aria-label="의상 창 닫기" title="닫기">×</button></div><p id="outfitStudent" class="muted"></p><fieldset class="outfit-gender"><legend>캐릭터</legend><div class="outfit-gender-options"><label><input name="character" type="radio" value="boy"> 남학생</label><label><input name="character" type="radio" value="girl"> 여학생</label></div></fieldset><fieldset><legend>의상 선택</legend><div id="outfitChoices"></div></fieldset><p id="outfitStatus" role="status"></p><div class="outfit-actions"><button type="button" id="cancelOutfit">취소</button><button type="submit" class="primary" id="applyOutfit">적용</button></div><div id="bulkOutfitTools" hidden><button type="button" id="applyOutfitAll">의상 일괄 적용</button><p class="muted">모든 학생의 캐릭터 성별은 유지됩니다.</p></div></form>';
document.body.append(outfitDialog);
const outfitForm=outfitDialog.querySelector('form'),outfitChoices=$('outfitChoices'),outfitStatus=$('outfitStatus');
let outfitTarget=null,selectedOutfit='default';
function renderOutfitChoices(){
 const character=outfitForm.elements.character.value;
 outfitChoices.replaceChildren();
 for(const outfit of outfitCatalog){
  const bundle=loadOutfitBundle(outfit.id);
  const label=document.createElement('label');label.className='outfit-choice';
  const option=document.createElement('input');option.type='radio';option.name='outfit';option.value=outfit.id;
  option.checked=outfit.id===selectedOutfit;option.disabled=!outfit.available||!bundle;
  const face=document.createElement('span');face.className='outfit-preview';
  if(bundle)face.append(createAnimatedStudent({character,outfitId:outfit.id},false,true).element);
  const name=document.createElement('strong');name.textContent=outfit.name;
  const check=document.createElement('span');check.className='outfit-check';check.setAttribute('aria-hidden','true');check.textContent='✓';
  label.append(option,face,name,check);outfitChoices.append(label);
 }
}
function openOutfitSettings(){
 if(run||outfitDialog.open)return;
 const record=state(),students=Object.keys(data.students).sort();outfitTarget={name:data.active,character:studentCharacter(record),outfit:studentOutfit(record),students,allowBulk:document.body.dataset.learningView==='list'};
 selectedOutfit=outfitTarget.outfit;outfitForm.elements.character.value=outfitTarget.character;
 $('outfitStudent').textContent=outfitTarget.name;outfitStatus.textContent='';
 $('bulkOutfitTools').hidden=!outfitTarget.allowBulk;
 $('applyOutfitAll').textContent=`전체 ${students.length}명 의상 일괄 적용`;
 renderOutfitChoices();
 outfitDialog.showModal();
}
characterSettings.onclick=settingsOutfitButton.onclick=openOutfitSettings;
outfitForm.addEventListener('change',event=>{
 if(event.target.name==='character')renderOutfitChoices();
 else if(event.target.name==='outfit')selectedOutfit=event.target.value;
});
$('cancelOutfit').onclick=$('closeOutfit').onclick=()=>outfitDialog.close();
outfitForm.addEventListener('submit',event=>{
 event.preventDefault();
 const record=outfitTarget&&data.students[outfitTarget.name];
 if(run||!record||data.active!==outfitTarget.name||studentCharacter(record)!==outfitTarget.character||studentOutfit(record)!==outfitTarget.outfit){
  outfitStatus.textContent='학생 또는 의상 정보가 변경되었습니다. 창을 닫고 다시 선택해 주세요.';return;
 }
 if(!loadOutfitBundle(selectedOutfit)){outfitStatus.textContent='이 의상을 불러올 수 없습니다.';return}
 record.character=outfitForm.elements.character.value;record.outfitId=selectedOutfit;
 save();outfitDialog.close();render();
});
$('applyOutfitAll').onclick=()=>{
 if(run||!outfitTarget?.allowBulk||document.body.dataset.learningView!=='list')return;
 const names=Object.keys(data.students).sort();
 if(JSON.stringify(names)!==JSON.stringify(outfitTarget.students)){
  outfitStatus.textContent='학생 목록이 변경되었습니다. 창을 닫고 다시 선택해 주세요.';return;
 }
 if(!loadOutfitBundle(selectedOutfit)){outfitStatus.textContent='이 의상을 불러올 수 없습니다.';return}
 for(const name of names)data.students[name].outfitId=selectedOutfit;
 save();outfitDialog.close();render();
};
outfitDialog.addEventListener('close',()=>{outfitTarget=null});
function buildAdventureMapV35(s){
 const bundle=outfitBundle(s),sec=buildAdventureMapV34(s,!bundle),map=sec.querySelector('.adventure-map'),detail=sec.querySelector('.map-detail');updateCharacterSettings(s);if(!map||!bundle)return sec;map.dataset.assetSet='v35';
 sec.querySelector('.map-party')?.remove();
 const snapshotKey=data.active,previous=adventurePassedSnapshots.get(snapshotKey),currentPassed=new Set(s.passed),added=previous?[...currentPassed].filter(day=>!previous.has(day)):[];adventurePassedSnapshots.set(snapshotKey,currentPassed);
 if(added.length)queueAdventureAdvance(s,added[added.length-1]);
 const pending=adventureAdvances.get(snapshotKey);
 if(pending&&(!s.passed.includes(pending.from)||adventureCheckpointState(s,pending.to)==='locked'))adventureAdvances.delete(snapshotKey);
 const activeDay=adventureMapLayout.find(point=>adventureCheckpointState(s,point.day)==='active')?.day||23;let currentDay=adventureCharacterDays.get(snapshotKey)||activeDay;
 if(adventureCheckpointState(s,currentDay)==='locked'){currentDay=activeDay;adventureCharacterDays.set(snapshotKey,currentDay)}
 let currentPosition={...adventureMapLayout[currentDay-1]};
 const party=document.createElement('div'),sprite=createAnimatedStudent(s,true);party.className='map-party';party.append(sprite.element);appendRewardEffects(party,s);map.append(party);
 const baseTransform=`translate(-50%,-${100*sprite.anchorY/sprite.logicalHeight}%)`;
 const points=[...map.querySelectorAll('.map-point')];
 let goalDay=currentDay,selectRequested=null,movement=null,activeAnimation=null,drawMovingFrame=null;
 let fastUntil=0,lastInput=-Infinity;
 map.dataset.targetDay=String(currentDay);
 function markArrival(day){
  map.dataset.arrivedDay=String(day);
  points.forEach(point=>point.setAttribute('aria-pressed',String(Number(point.dataset.day)===day)));
  if(map.contains(document.activeElement)&&document.activeElement.matches('.map-point'))points[day-1]?.focus({preventScroll:true});
 }
 const place=(position)=>{setMapPosition(party,position);party.style.transform=baseTransform};
 place(currentPosition);points[currentDay-1]?.onclick(false);markArrival(currentDay);party.dataset.idle="true";
 function direction(from,to){
  const dx=to.x-from.x,dy=to.y-from.y;
  if(Math.abs(dx)>Math.abs(dy))return dx>0?'right':'left';
  return dy>0?'front':'back';
 }
 function running(){return Math.abs(goalDay-currentDay)>1||performance.now()<fastUntil}
 function movingMessage(day){
  detail.replaceChildren();
  const text=document.createElement('div');text.className='map-detail-copy';
  const title=document.createElement('h3');title.textContent=`${day}일차로 이동 중`;
  const note=document.createElement('p');note.textContent='체크포인트에 도착하면 검사를 시작할 수 있습니다.';
  text.append(title,note);detail.append(text);
 }
 async function animateSegment(from,to,token){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){
   currentPosition={...to};currentDay=to.day;place(currentPosition);revealMapCheckpoint(points[currentDay-1]);return true;
  }
  const portrait=portraitMap.matches;
  const forward=to.day>from.day;
  const leg=forward?from:to;
  const intermediate=portrait?leg.portraitViaNext:leg.landscapeViaNext;
  const via=forward?intermediate:[...intermediate].reverse();
  const route=portrait?[from.portrait,...via,to.portrait]:[from,...via,to];
  const startPoint=route[0],width=map.clientWidth,height=map.clientHeight;
  const locations=route.map(point=>({
   x:(point.x-startPoint.x)*width/100,y:(point.y-startPoint.y)*height/100
  }));
  const distances=[0];
  for(let i=1;i<locations.length;i++){
   distances.push(distances[i-1]+Math.hypot(locations[i].x-locations[i-1].x,locations[i].y-locations[i-1].y));
  }
  const total=distances[distances.length-1]||1;
  const duration=Math.max(140,total/240*1000);
  let frameIndex=0,anim=null;
  const draw=()=>{
   const fast=running(),progress=Math.max(0,Math.min(1,(anim?.currentTime||0)/duration));
   let leg=distances.findIndex((distance,i)=>i>0&&distance/total>=progress);
   if(leg<1)leg=locations.length-1;
   const facing=direction(locations[leg-1],locations[leg]);
   sprite.setFrame((fast?'run_':'walk_')+facing,frameIndex);
   if(frameIndex%(fast?2:4)===0)playGameSound('move');frameIndex++
  };
  place(from);draw();drawMovingFrame=draw;
  const frameTimer=setInterval(draw,90);
  anim=party.animate(locations.map((point,i)=>({
   transform:`${baseTransform} translate3d(${point.x}px,${point.y}px,0)`,
   offset:distances[i]/total
  })),{duration,easing:'linear',fill:'forwards'});
  activeAnimation=anim;anim.playbackRate=running()?2.25:1;
  try{await anim.finished}catch{return false}
  finally{clearInterval(frameTimer);if(activeAnimation===anim){activeAnimation=null;drawMovingFrame=null}}
  if(token!==adventureMoveToken||!map.isConnected||!map.getClientRects().length){anim.cancel();return false}
  currentPosition={...to};currentDay=to.day;anim.cancel();place(currentPosition);revealMapCheckpoint(points[currentDay-1]);
  return true;
 }
 async function followRoute(token){
  let moved=false;
  while(currentDay!==goalDay){
   if(token!==adventureMoveToken||!map.isConnected||!map.getClientRects().length)return false;
   const next=currentDay+Math.sign(goalDay-currentDay);
   if(!await animateSegment(currentPosition,adventureMapLayout[next-1],token))return false;
   moved=true;
   adventureCharacterDays.set(snapshotKey,currentDay);
   markArrival(currentDay);
  }
  if(token!==adventureMoveToken||!map.isConnected||!map.getClientRects().length)return false;
  sprite.setFrame('walk_front',1);
  selectRequested();
  markArrival(currentDay);
  if(moved)playGameSound('arrive');
  return true;
 }
 function moveTo(day,selectAfter){
  const now=performance.now();
  if(now-lastInput<300||movement)fastUntil=now+500;
  lastInput=now;selectRequested=selectAfter;
  goalDay=adventureCheckpointState(s,day)==='locked'?currentDay:day;
  map.dataset.targetDay=String(day);
  if(currentDay!==goalDay||movement)movingMessage(day);
  if(activeAnimation&&running()){activeAnimation.updatePlaybackRate(2.25);drawMovingFrame?.()}
  if(!movement){
   party.dataset.idle="false";sprite.setFrame('walk_front',1);
   const token=++adventureMoveToken;
   movement=Promise.resolve().then(()=>followRoute(token)).finally(()=>{
    movement=null;party.dataset.idle="true";
    if(map.isConnected){map.dataset.targetDay=String(currentDay);markArrival(currentDay);sprite.startIdle()}
   });
  }
  return movement;
 }
 const selectPoints=points.map(point=>point.onclick);
 for(const point of points){const day=Number(point.dataset.day);point.onclick=()=>{adventureAdvances.delete(snapshotKey);return moveTo(day,selectPoints[day-1])}}
 function syncDay(day){
  if(movement||!map.isConnected)return;
  currentDay=goalDay=day;currentPosition={...adventureMapLayout[day-1]};
  place(currentPosition);selectPoints[day-1](false);markArrival(day);map.dataset.targetDay=String(day);
  party.dataset.idle='true';sprite.startIdle();
 }
 let autoStarting=false;
 function advance(){
  const request=adventureAdvances.get(snapshotKey);
  if(!request||autoStarting||movement||data.active!==snapshotKey||!map.getClientRects().length)return;
  autoStarting=true;party.dataset.idle='false';sprite.setFrame('celebrate',0);
  const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:640,start=performance.now();
  async function celebrate(now){
   if(adventureAdvances.get(snapshotKey)!==request||!map.isConnected||!map.getClientRects().length||data.active!==snapshotKey){
    autoStarting=false;if(!movement&&map.isConnected){party.dataset.idle='true';sprite.startIdle()}scheduleAdventureAdvance();return;
   }
   const elapsed=now-start;sprite.setFrame('celebrate',Math.floor(elapsed/160));
   if(elapsed<duration){requestAnimationFrame(celebrate);return}
   const arrived=await moveTo(request.to,()=>selectPoints[request.to-1](false));
   autoStarting=false;
   if(arrived&&currentDay===request.to&&adventureAdvances.get(snapshotKey)===request){
    adventureAdvances.delete(snapshotKey);adventureCharacterDays.set(snapshotKey,currentDay);
    for(const other of document.querySelectorAll('.adventure-map')){
     const controller=adventureMapControllers.get(other);
     if(other!==map&&controller?.student===snapshotKey)controller.sync(currentDay);
    }
   }else scheduleAdventureAdvance();
  }
  requestAnimationFrame(celebrate);
 }
 adventureMapControllers.set(map,{student:snapshotKey,advance,sync:syncDay});
 sprite.startIdle();scheduleAdventureAdvance();
 return sec
}
const soundNames=['move','select','arrive','locked','popup_open','popup_close','exam_start','correct','wrong','timeout','pass','fail','reward','stage_clear','all_clear'];
const soundPrefs={enabled:readPreference('gugudan-v36-sound',['on','off'],'on')!=='off',volume:.45};
try{
 const storedVolume=Number(localStorage.getItem('gugudan-v36-volume')??.45);
 if(Number.isFinite(storedVolume))soundPrefs.volume=Math.max(0,Math.min(1,storedVolume));
}catch{}
const soundPatterns={move:[[180,.045],[220,.045]],select:[[440,.05]],correct:[[660,.05],[880,.08]],wrong:[[180,.09],[120,.12]],timeout:[[330,.08],[220,.08],[110,.16]],pass:[[523,.07],[659,.07],[784,.07],[1047,.16]]};
const soundFallbacks={arrive:'select',locked:'wrong',popup_open:'select',popup_close:'select',exam_start:'select',fail:'wrong',reward:'pass',stage_clear:'pass',all_clear:'pass'};
const soundBuffers=new Map(),playingSounds=new Set();
let gameAudio=null,gameGain=null,soundBusyUntil=0,soundPriority=0;
function gameSoundActive(){return document.body.dataset.learningView==='map'&&!dashboardGameOrigin}
function prepareGameAudio(){
 if(!soundPrefs.enabled)return null;
 if(gameAudio)return gameAudio;
 const AudioContextClass=window.AudioContext||window.webkitAudioContext;
 if(!AudioContextClass)return null;
 try{
  gameAudio=new AudioContextClass();gameGain=gameAudio.createGain();
  gameGain.gain.value=soundPrefs.volume;gameGain.connect(gameAudio.destination);
  for(const name of soundNames){
   fetch(`/assets/sounds/${name}.wav`).then(response=>{
    if(!response.ok)throw Error('Audio unavailable');return response.arrayBuffer();
   }).then(bytes=>gameAudio.decodeAudioData(bytes)).then(buffer=>soundBuffers.set(name,buffer)).catch(()=>{});
  }
  return gameAudio;
 }catch{return null}
}
function unlockGameAudio(){
 if(!gameSoundActive())return;
 const context=prepareGameAudio();
 if(context&&(context.state==='suspended'||context.state==='interrupted'))context.resume().catch(()=>{});
}
function registerSound(source,gain=null){
 playingSounds.add(source);
 source.onended=()=>{playingSounds.delete(source);source.disconnect();gain?.disconnect()};
}
function stopGameSounds(){
 for(const source of playingSounds){try{source.stop()}catch{}}
 playingSounds.clear();soundBusyUntil=0;soundPriority=0;
}
function soundRank(name){return ['reward','stage_clear','all_clear'].includes(name)?3:['exam_start','correct','wrong','timeout','pass','fail'].includes(name)?2:1}
function scheduleSound(name,at){
 const buffer=soundBuffers.get(name);
 if(buffer){
  const source=gameAudio.createBufferSource();source.buffer=buffer;source.connect(gameGain);registerSound(source);source.start(at);return at+buffer.duration;
 }
 for(const [frequency,duration] of soundPatterns[name]||soundPatterns[soundFallbacks[name]]||[]){
  const oscillator=gameAudio.createOscillator(),gain=gameAudio.createGain();oscillator.type='square';oscillator.frequency.setValueAtTime(frequency,at);
  gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(.12,at+.006);gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
  oscillator.connect(gain).connect(gameGain);registerSound(oscillator,gain);oscillator.start(at);oscillator.stop(at+duration+.01);at+=duration;
 }
 return at;
}
function playGameSounds(names,{after=false,interrupt=false}={}){
 if(!gameSoundActive()||!soundPrefs.enabled||soundPrefs.volume===0)return;
 unlockGameAudio();if(!gameAudio)return;
 const now=gameAudio.currentTime,priority=Math.max(...names.map(soundRank));
 if(!interrupt&&now<soundBusyUntil&&priority<soundPriority)return;
 if(!after||interrupt)stopGameSounds();
 let at=Math.max(now,soundBusyUntil);
 for(const name of names)at=scheduleSound(name,at);
 soundBusyUntil=at;soundPriority=priority;
}
function playGameSound(name,options){playGameSounds([name],options)}
new MutationObserver(()=>{if(!gameSoundActive())stopGameSounds()}).observe(document.body,{attributes:true,attributeFilter:['data-learning-view']});
function pauseExamAudio(){
  try{stopGameSounds()}catch{}
  document.querySelectorAll('audio').forEach(el=>{try{el.pause()}catch{}});
}
function resumeMapAudio(){
  if(!gameSoundActive()||!soundPrefs.enabled||soundPrefs.volume===0)return;
  try{unlockGameAudio()}catch{}
  document.querySelectorAll('audio[data-bgm="true"],audio.bgm').forEach(el=>{
    try{el.muted=false;el.volume=soundPrefs.volume;el.play().catch(()=>{})}catch{}
  });
}
new MutationObserver(()=>{if(document.body.classList.contains('testing')||!gameSoundActive()){pauseExamAudio()}else{resumeMapAudio()}}).observe(document.body,{attributes:true,attributeFilter:['data-learning-view','class']});
document.addEventListener('pointerdown',unlockGameAudio,{capture:true});
document.addEventListener('click',unlockGameAudio,{capture:true});
document.addEventListener('keydown',unlockGameAudio,{capture:true});
const soundSetting=document.createElement('div');
soundSetting.className='row sound-control-row';
soundSetting.innerHTML='<div class="sound-toggle-group"><span class="sound-toggle-label">효과음</span><label class="switch-toggle"><input id="sfxToggle" type="checkbox"><span class="switch-slider" aria-hidden="true"></span></label><select id="soundEnabled" hidden aria-hidden="true" tabindex="-1"><option value="on">켜기</option><option value="off">끄기</option></select></div><label class="sound-volume-group">효과음 음량<input id="soundVolume" type="range" min="0" max="100" step="5"></label>';
$('displayTools').append(soundSetting);

const bgmVolKey='gugudan-v36-bgm-volume';
const bgmPrefKey='gugudan-v36-bgm';
const bgmVolInit=Math.max(0,Math.min(100,Number(localStorage.getItem(bgmVolKey)??'60')||0));
const bgmControlRow=document.createElement('div');
bgmControlRow.className='row sound-control-row';
bgmControlRow.innerHTML='<div class="sound-toggle-group"><span class="sound-toggle-label">배경음악</span><label class="switch-toggle"><input id="bgmEnabled" type="checkbox"><span class="switch-slider" aria-hidden="true"></span></label></div><label class="sound-volume-group">배경음악 음량<input id="bgmVolume" type="range" min="0" max="100" step="5" value="'+bgmVolInit+'"></label>';
$('displayTools').append(bgmControlRow);

$('soundEnabled').value=soundPrefs.enabled?'on':'off';
$('sfxToggle').checked=Boolean(soundPrefs.enabled);
$('bgmEnabled').checked=(localStorage.getItem(bgmPrefKey)??'on')!=='off';
$('soundVolume').value=String(Math.round(soundPrefs.volume*100));
const paintSoundVolume=()=>{const input=$('soundVolume');input.style.setProperty('--volume-fill',input.value+'%');input.setAttribute('aria-valuetext',input.value+'%')};
$('soundEnabled').onchange=()=>{
  soundPrefs.enabled=$('soundEnabled').value==='on';
  $('sfxToggle').checked=soundPrefs.enabled;
  writePreference('gugudan-v36-sound',$('soundEnabled').value);
};
$('sfxToggle').onchange=()=>{
  const on=Boolean($('sfxToggle').checked);
  $('soundEnabled').value=on?'on':'off';
  $('soundEnabled').dispatchEvent(new Event('change',{bubbles:true}));
};
const updateSoundVolume=()=>{
  soundPrefs.volume=Number($('soundVolume').value)/100;
  writePreference('gugudan-v36-volume',String(soundPrefs.volume));
  paintSoundVolume();
};
$('soundVolume').oninput=updateSoundVolume;
$('soundVolume').onchange=updateSoundVolume;

let bgmCtx=null,bgmGain=null,bgmTimer=null,bgmStep=0,bgmMutedByExam=false;
const bgmNotes=[261.63,329.63,392.00,523.25,392.00,329.63,293.66,392.00];
const readBgmEnabled=()=>((localStorage.getItem(bgmPrefKey)??'on')!=='off');
const readBgmVolume=()=>{
  const raw=Number(localStorage.getItem(bgmVolKey)??'60');
  return Math.max(0,Math.min(100,Number.isFinite(raw)?raw:60));
};
function paintBgmVolume(){
  const input=$('bgmVolume');
  if(!input)return;
  const v=String(readBgmVolume());
  input.value=v;
  input.style.setProperty('--volume-fill',v+'%');
  input.setAttribute('aria-valuetext',v+'%');
}
function stopBgmLoop(){
  if(bgmTimer){clearInterval(bgmTimer);bgmTimer=null;}
  document.querySelectorAll('audio[data-bgm="true"],audio.bgm').forEach(el=>{try{el.pause()}catch{}});
}
function syncBgmAudio(){
  paintBgmVolume();
  const enabled=Boolean($('bgmEnabled')?.checked);
  const vol=readBgmVolume()/100;
  const active=gameSoundActive()&&!document.body.classList.contains('testing')&&enabled&&vol>0;
  document.querySelectorAll('audio[data-bgm="true"],audio.bgm').forEach(el=>{
    try{
      el.volume=vol;
      el.muted=!active;
      if(active)el.play().catch(()=>{});
      else el.pause();
    }catch{}
  });
  if(!active){
    if(bgmGain&&bgmCtx){try{bgmGain.gain.setTargetAtTime(0.0001,bgmCtx.currentTime,0.02)}catch{}}
    stopBgmLoop();
    return;
  }
  const Ctx=window.AudioContext||window.webkitAudioContext;
  if(!Ctx)return;
  if(!bgmCtx){
    bgmCtx=new Ctx();
    bgmGain=bgmCtx.createGain();
    bgmGain.gain.value=vol*0.12;
    bgmGain.connect(bgmCtx.destination);
  }
  if(bgmCtx.state==='suspended'||bgmCtx.state==='interrupted')bgmCtx.resume().catch(()=>{});
  if(bgmGain)bgmGain.gain.setTargetAtTime(Math.max(0.0001,vol*0.12),bgmCtx.currentTime,0.03);
  if(!bgmTimer){
    const tick=()=>{
      if(!gameSoundActive()||document.body.classList.contains('testing')||!readBgmEnabled()||readBgmVolume()===0){
        stopBgmLoop();
        return;
      }
      if(!bgmCtx||bgmCtx.state!=='running')return;
      const now=bgmCtx.currentTime;
      const freq=bgmNotes[bgmStep%bgmNotes.length];
      bgmStep+=1;
      const osc=bgmCtx.createOscillator();
      const noteGain=bgmCtx.createGain();
      osc.type='triangle';
      osc.frequency.setValueAtTime(freq,now);
      noteGain.gain.setValueAtTime(0.0001,now);
      noteGain.gain.exponentialRampToValueAtTime(0.25,now+0.03);
      noteGain.gain.exponentialRampToValueAtTime(0.0001,now+0.42);
      osc.connect(noteGain).connect(bgmGain);
      osc.start(now);
      osc.stop(now+0.45);
    };
    tick();
    bgmTimer=setInterval(tick,520);
  }
}
const origPauseExamAudio=pauseExamAudio;
pauseExamAudio=function(){bgmMutedByExam=true;origPauseExamAudio();stopBgmLoop();};
const origResumeMapAudio=resumeMapAudio;
resumeMapAudio=function(){origResumeMapAudio();bgmMutedByExam=false;syncBgmAudio();};
$('bgmEnabled').checked=readBgmEnabled();
paintBgmVolume();
$('bgmEnabled').onchange=()=>{
  const on=Boolean($('bgmEnabled').checked);
  localStorage.setItem(bgmPrefKey,on?'on':'off');
  syncBgmAudio();
};
const updateBgmVolume=()=>{
  const input=$('bgmVolume');
  const v=Math.max(0,Math.min(100,Number(input.value)||0));
  localStorage.setItem(bgmVolKey,String(v));
  syncBgmAudio();
};
$('bgmVolume').oninput=updateBgmVolume;
$('bgmVolume').onchange=updateBgmVolume;
new MutationObserver(()=>syncBgmAudio()).observe(document.body,{attributes:true,attributeFilter:['data-learning-view','class']});
document.addEventListener('pointerdown',()=>{if(readBgmEnabled()&&readBgmVolume()>0)syncBgmAudio()},{passive:true});

const syncBgmAudioState=()=>{
  const enabled=Boolean($('bgmEnabled')?.checked);
  const volPct=Math.max(0,Math.min(100,Number($('bgmVolume')?.value??bgmVolInit)||0));
  window.__gugudanBgmEnabled=enabled;
  localStorage.setItem(bgmPrefKey,enabled?'on':'off');
  localStorage.setItem(bgmVolKey,String(volPct));
  const bgm=window.__gugudanBgm;
  if(bgm){
    bgm.muted=!enabled;
    bgm.volume=volPct/100;
    if(!enabled){try{bgm.pause()}catch{}}
    else if(document.body.dataset.learningView==='map'&&!document.body.classList.contains('testing')){bgm.play().catch(()=>{})}
  }
};
$('bgmEnabled').onchange=syncBgmAudioState;
$('bgmVolume').oninput=syncBgmAudioState;
$('bgmVolume').onchange=syncBgmAudioState;
paintSoundVolume();
syncBgmAudioState();
document.getElementById('sfxToggle')?.addEventListener('change',(e)=>{
  const on=Boolean(e.target.checked);
  $('soundEnabled').value=on?'on':'off';
  $('soundEnabled').dispatchEvent(new Event('change',{bubbles:true}));
});
syncBgmAudioState();

(()=>{
 const settingsBody=document.querySelector('#settingsPanel .settings-body');
 if(!settingsBody||$('settingsConnectTools'))return;
 const connectGroup=document.createElement('div');
 connectGroup.className='settings-group connect-tools';
 connectGroup.id='settingsConnectTools';
 connectGroup.setAttribute('role','group');
 connectGroup.setAttribute('aria-labelledby','settingsConnectTitle');
 connectGroup.innerHTML='<h3 id="settingsConnectTitle">기기 연결</h3><p class="muted">같은 Wi-Fi에서 아이폰 접속 주소와 QR코드를 확인하거나 등록 기기를 관리합니다.</p><div class="row"><button id="settingsConnectButton" type="button">기기 연결 열기</button></div>';
 settingsBody.append(connectGroup);
 $('settingsConnectButton').onclick=()=>{
  const sp=$('settingsPanel'),cp=$('connectPanel');
  if(sp?.open)sp.close();
  if(cp&&!cp.open){cp.showModal();openDeviceConnection()}
 };
})();
// Only meaningful UI interactions make a sound; answer controls have their own feedback.
document.addEventListener('click',event=>{
 const control=event.target.closest('[data-route],.view-tabs button,.dashboard-student,.managed-student-select,.day-card-main,.game-student-options button:not(.window-close),[data-game-list],[data-game-home]');
 if(control&&!control.disabled)playGameSound('select');
});
new MutationObserver(records=>{
 for(const popup of new Set(records.map(record=>record.target))){
  if(!popup.matches('dialog,.teacher-popover,.game-student-picker,.mission-management'))continue;
  playGameSound(popup.open?'popup_open':'popup_close',{after:popup.open});
 }
}).observe(document.body,{attributes:true,subtree:true,attributeFilter:['open']});
const v36RewardSnapshots=new Map();
document.body.dataset.rewardFx=readPreference('gugudan-v30-display-rewardFx',['on','off'],'on');
function rewardProgress(s){const count=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i).filter(day=>s.passed.includes(day)).length;return [{id:'stage1',done:count(1,8),total:8},{id:'stage2',done:count(9,16),total:8},{id:'stage3',done:count(17,23),total:7},{id:'crown',done:s.crown?1:0,total:1}]}
function rewardTitle(s){const p=rewardProgress(s);if(p[3].done)return '곱셈구구의 왕';if(p[2].done===p[2].total)return '구구단 마스터';if(p[1].done===p[1].total)return '구구단 도전자';if(p[0].done===p[0].total)return '구구단 탐험가';return ''}
function appendRewardEffects(party,s){const p=rewardProgress(s),r=adventureMapAssets.rewards;let spark=null;if(p[2].done===p[2].total)spark=r.sparkleCluster;else if(p[1].done===p[1].total)spark=r.sparklePair;else if(p[0].done===p[0].total)spark=r.sparkleSingle;if(!spark&&!p[3].done)return;const fx=document.createElement('span');fx.className='party-reward-fx';fx.setAttribute('aria-hidden','true');if(spark)for(const side of ['l','r']){const img=document.createElement('img');img.src=spark;img.alt='';img.className='party-spark party-spark-'+side;fx.append(img)}if(p[3].done){const crown=document.createElement('img');crown.src=r.crown;crown.alt='';crown.className='party-crown';fx.append(crown)}party.append(fx)}
function earnedRewards(s){const complete=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i).every(day=>s.passed.includes(day)),r=adventureMapAssets.rewards,items=[];if(complete(1,8))items.push(['stage1',r.medalBronze],['flag1',r.flagGreen]);if(complete(9,16))items.push(['stage2',r.medalSilver],['flag2',r.flagBlue]);if(complete(17,23))items.push(['stage3',r.medalGold],['trophy',r.trophy]);if(s.crown)items.push(['crown',r.crown],['flagGold',r.flagGold]);return items}
function buildAdventureMapV36(s){const sec=buildAdventureMapV35(s),map=sec.querySelector('.adventure-map');if(!map)return sec;map.dataset.assetSet='v36';const rewards=map.querySelector('.map-rewards')||document.createElement('div');rewards.className='map-rewards';rewards.replaceChildren();const earned=earnedRewards(s);for(const [,src] of earned){const img=document.createElement('img');img.src=src;img.alt='';rewards.append(img)}if(earned.length&&!rewards.isConnected)map.append(rewards);if(!earned.length)rewards.remove();const key=data.active,keys=new Set(earned.map(([name])=>name)),before=v36RewardSnapshots.get(key),added=before?[...keys].filter(name=>!before.has(name)):[];v36RewardSnapshots.set(key,keys);if(added.length){const hasCrown=keys.has('crown')&&added.includes('crown'),final=hasCrown||keys.has('trophy'),overlay=document.createElement('div');overlay.className='reward-celebration'+(final?' final':'');const img=document.createElement('img');img.src=hasCrown?adventureMapAssets.rewards.crown:final?adventureMapAssets.rewards.trophy:earned[earned.length-1][1];img.alt='';const label=document.createElement('strong');label.textContent=hasCrown?'전설의 황금 왕관 획득!':final?'모든 학습 완료!':'단계 보상 획득!';overlay.append(img,label);map.append(overlay);playGameSounds(['reward',final?'all_clear':'stage_clear'],{after:true});if(!matchMedia('(prefers-reduced-motion: reduce)').matches)overlay.animate([{opacity:0,transform:'scale(.9)'},{opacity:1,transform:'scale(1)'},{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.97)'}],{duration:final?2200:1400,easing:'cubic-bezier(.23,1,.32,1)'}).finished.finally(()=>overlay.remove());else setTimeout(()=>overlay.remove(),700)}return sec}
function buildFullscreenAdventureMap(s){const sec=buildAdventureMapV36(s),rewardBtn=document.createElement('button');rewardBtn.type='button';rewardBtn.className='map-rewards-button';rewardBtn.setAttribute('data-game-rewards','');rewardBtn.setAttribute('aria-label','나의 보상 도감 열기');rewardBtn.innerHTML='<img src="/assets/rewards/trophy.png" alt=""><span>보상</span>';rewardBtn.onclick=()=>document.querySelector('.game-dock [data-game-rewards]')?.click();const exitBtn=document.createElement('button');exitBtn.type='button';exitBtn.className='map-exit-button';exitBtn.setAttribute('aria-label','모험 맵 나가기');exitBtn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 5l-7 7 7 7v-4h11V9H10V5z"/></svg><span>나가기</span>';exitBtn.onclick=()=>{const toggle=document.getElementById('mapEnabled');if(toggle){toggle.checked=false;toggle.dispatchEvent(new Event('change',{bubbles:true}))}};const gear=document.createElement('button');gear.type='button';gear.className='map-settings-button';gear.setAttribute('aria-label','모험 맵 설정 열기');gear.innerHTML='<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M10 1h8v4h4v3h4v8h-4v4h-4v6h-8v-6H6v-4H2V8h4V5h4V1zm4 8a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>';gear.onclick=()=>{const panel=$('settingsPanel');if(!panel.open)panel.showModal()};sec.append(rewardBtn,exitBtn,gear);return sec}
function clearWrong(s,keys,finalOnly=false){if(run||state()!==s)return;for(const k of keys){if(!finalOnly)delete s.wrong[k];if(s.finalWrong)delete s.finalWrong[k]}s.crown=false;refreshRecords()}
$('resetStudent').onclick=async()=>{if(run)return;const name=data.active,record=state();if(await confirmAction(`'${name}' 학생의 모든 검사 기록을 초기화할까요? 이름은 유지됩니다. 복구할 수 없습니다.`)&&!run&&data.active===name&&state()===record){data.students[name]=blankRecord(record.character,studentOutfit(record));refreshRecords()}};
$('resetAll').onclick=async()=>{if(run)return;const snapshot=JSON.stringify(data.students);if(await confirmAction('모든 학생의 진도와 오답 기록을 초기화할까요? 학생 이름은 유지됩니다. 복구할 수 없습니다.')&&await confirmAction('전체 학생 기록을 정말 초기화하시겠습니까?')&&!run&&JSON.stringify(data.students)===snapshot){for(const n of Object.keys(data.students))data.students[n]=blankRecord(data.students[n].character,studentOutfit(data.students[n]));refreshRecords()}};
function requestStudentName(currentName){
 const name=prompt(currentName===undefined?'학생 이름':'새 학생 이름',currentName??'')?.trim();
 if(!name||name===currentName)return null;
 if(Object.hasOwn(data.students,name)){alert('이미 있는 이름입니다.');return null}
 return name;
}
function renameStudent(name){
 if(run||!Object.hasOwn(data.students,name))return;
 const newName=requestStudentName(name);if(!newName)return;
 data.students=Object.fromEntries(Object.entries(data.students).map(([key,record])=>[key===name?newName:key,record]));
 if(data.active===name){data.active=newName;writePreference(activeStudentPreference,data.active)}
 for(const cache of [adventureCharacterDays,adventurePassedSnapshots,adventureAdvances,v36RewardSnapshots,learningStageState]){
  if(cache.has(name))cache.set(newName,cache.get(name));cache.delete(name);
 }
 refreshRecords();
}
async function deleteStudent(name){
 if(run||!Object.hasOwn(data.students,name))return;
 const record=data.students[name];
 if(!await confirmAction(`'${name}' 학생과 모든 기록을 삭제할까요? 복구할 수 없습니다.`,{title:'학생 삭제',confirmLabel:'삭제'})||run||data.students[name]!==record)return;
 delete data.students[name];
 for(const cache of [adventureCharacterDays,adventurePassedSnapshots,adventureAdvances,v36RewardSnapshots,learningStageState])cache.delete(name);
 if(!Object.keys(data.students).length)data.students['학생 1']=blankRecord();
 if(data.active===name){data.active=Object.keys(data.students)[0];writePreference(activeStudentPreference,data.active)}
 refreshRecords();
}
function addPopupClose(menu,items,title){
  const heading=document.createElement('div');heading.className='popup-heading';
  const label=document.createElement('strong');label.textContent=title;
  const close=document.createElement('button');close.type='button';close.className='window-close popup-close';close.textContent='×';close.title='닫기';close.setAttribute('aria-label',`${title} 닫기`);
  close.onclick=()=>{menu.open=false;menu.querySelector('summary')?.focus({preventScroll:true})};
  heading.append(label,close);items.prepend(heading);
 }

const learningStageState=new Map();
const learningStageSpecs=[
 {from:1,to:8,title:'1단계 · 순서대로 외우기',tag:'10초'},
 {from:9,to:16,title:'2단계 · 각 단 랜덤 외우기'},
 {from:17,to:23,title:'3단계 · 누적 랜덤 외우기',tag:'9문제'}
];
const compactExamDisplay=matchMedia('(max-width:600px)');
const examModeLabels=[...$('mode').options].map(option=>[option,option.textContent]);
function updateExamModeLabels(){
 const compactLabels={oral:'교사 채점',bubble:'자기주도'};
 for(const [option,fullLabel] of examModeLabels)option.label=compactExamDisplay.matches?compactLabels[option.value]:fullLabel;
}
compactExamDisplay.addEventListener('change',updateExamModeLabels);
updateExamModeLabels();
function updateLearningControls(){
 const timeDescription=`랜덤 ${randomSeconds()}초 · 자기주도 ${practiceSeconds()}초`;
 $('examTimeSummary').textContent=timeDescription;
 $('examTimeCompact').textContent=`${randomSeconds()}/${practiceSeconds()}초`;
 const timeTrigger=$('examTimeMenu').querySelector('summary');
 timeTrigger.setAttribute('aria-label',`시간 설정 · ${timeDescription}`);
 timeTrigger.title=timeDescription;
 $('practiceModeNote').hidden=$('mode').value!=='bubble';
 for(const button of document.querySelectorAll('[data-main-exam]')){
  const day=Number(button.dataset.mainExam),label=day>8&&$('mode').value==='bubble'?'자기주도 시작':'검사 시작';
  button.textContent=label;button.setAttribute('aria-label',`${day}일차 ${label}`);
 }
 for(const button of document.querySelectorAll('[data-alternate-exam]'))button.textContent=$('mode').value==='bubble'?'교사 검사':'자기주도';
}
function makeExamButton(day,primary=false,alternate=false){
 const button=document.createElement('button');button.type='button';
 if(primary)button.className='primary day-start';
 if(alternate){button.dataset.alternateExam=String(day);button.onclick=()=>start(day,$('mode').value==='bubble'?'oral':'bubble')}
 else{button.dataset.mainExam=String(day);button.onclick=()=>start(day)}
 return button;
}
function selectLearningDay(day,focus=false){
 const tiles=document.querySelectorAll('.day-tile');
 for(const tile of tiles){
  const selected=Number(tile.dataset.day)===day;tile.dataset.selected=String(selected);
  tile.firstElementChild.setAttribute('aria-expanded',String(selected));
  const actions=tile.querySelector('.day-actions');actions.replaceChildren();actions.hidden=!selected;
  if(selected){
   const button=makeExamButton(day,true);actions.append(button);
   if(focus){tile.closest('.learning-stage').open=true;button.focus({preventScroll:true});button.scrollIntoView({block:'nearest',behavior:'smooth'})}
  }
 }
 updateLearningControls();
}
function buildLearningStages(s){
 const next=Array.from({length:23},(_,i)=>i+1).find(day=>!s.passed.includes(day));
 const activeStage=learningStageSpecs.find(stage=>next>=stage.from&&next<=stage.to)?.from||17;
 let expanded=learningStageState.get(data.active);
 if(!expanded||expanded.active!==activeStage){expanded={active:activeStage,open:new Set([activeStage])};learningStageState.set(data.active,expanded)}
 const bulkTools=document.createElement('div');bulkTools.className='bulk-pass-toolbar bulk-pass-dock-toolbar';
 const bulkButton=document.createElement('button');bulkButton.type='button';bulkButton.className='bulk-pass-dock-btn';bulkButton.textContent='여러 일차 통과 처리';
 bulkButton.disabled=s.passed.length===23;bulkButton.onclick=openBulkPass;bulkTools.append(bulkButton);$('home').append(bulkTools);
 for(const {from,to,title,tag} of learningStageSpecs){
  const section=document.createElement('section');section.className='stage-panel';
  const stage=document.createElement('details');stage.className='learning-stage';stage.open=expanded.open.has(from);
  const head=document.createElement('summary');head.className='stage-head';
  const heading=document.createElement('h2');heading.textContent=title;head.append(heading);
  if(tag){const badge=document.createElement('span');badge.className='stage-label';badge.textContent=tag;head.append(badge)}
  const metric=document.createElement('span');metric.className='stage-meta';metric.textContent=`${s.passed.filter(d=>d>=from&&d<=to).length} / ${to-from+1} 통과`;
  const arrow=document.createElement('span');arrow.className='menu-chevron';arrow.setAttribute('aria-hidden','true');head.append(metric,arrow);
  stage.addEventListener('toggle',()=>{if(stage.isConnected){if(stage.open)expanded.open.add(from);else expanded.open.delete(from)}});
  const grid=document.createElement('div');grid.className='days';
  for(let day=from;day<=to;day++){
   const passed=s.passed.includes(day),tile=document.createElement('article');tile.className='day-tile';tile.dataset.day=String(day);tile.dataset.passed=String(passed);tile.dataset.next=String(day===next);
   const card=document.createElement('button');card.type='button';card.className='day-card-main';card.setAttribute('aria-expanded','false');card.setAttribute('aria-label',`${day}일차 ${scope(day).join('·')}단 ${passed?'통과':'미통과'}`);
   const label=document.createElement('span');label.textContent=`${day}일차`;
   const dan=document.createElement('strong');dan.className='day-dan';
   const danParts=scope(day);
   danParts.forEach((n,idx)=>{if(idx>0){dan.append('·');dan.append(document.createElement('wbr'))}dan.append(String(n))});
   dan.append('단');
   const status=document.createElement('span');status.className='day-status';status.textContent=passed?'✓ 통과':'○ 미통과';
   card.append(label,dan,status);card.onclick=()=>prepare(day);tile.append(card);
   const menu=document.createElement('details');menu.className='teacher-popover day-menu';menu.innerHTML=`<summary aria-label="${day}일차 기록 및 검사 메뉴">···</summary><div class="teacher-popover-items"></div>`;
   const items=menu.querySelector('.teacher-popover-items');addPopupClose(menu,items,`${day}일차`);
   const main=makeExamButton(day);items.append(main);
   if(day>8)items.append(makeExamButton(day,false,true));
   const record=document.createElement('button');record.type='button';record.className=passed?'danger-action day-delete':'day-pass';record.textContent=passed?'기록 삭제':'수동 통과 처리';record.setAttribute('aria-label',`${day}일차 ${scope(day).join('·')}단 ${passed?'통과 기록 삭제':'검사 없이 통과 처리'}`);
   record.onclick=()=>{if(run||state()!==s)return;if(passed)deleteDayPass(s,day);else manualPass(s,day)};items.append(record);
   menu.addEventListener('click',event=>{if(event.target.closest('button'))menu.open=false});
   const actions=document.createElement('div');actions.className='day-actions';actions.hidden=true;tile.append(menu,actions);grid.append(tile);
  }
  stage.append(head,grid);section.append(stage);$('home').append(section);
 }
 if(next)selectLearningDay(next);else updateLearningControls();
}
function render(){
 $('settingsStudent').textContent='현재 학생: '+data.active;
 $('randomLimit').value=String(randomSeconds());$('practiceLimit').value=String(practiceSeconds());
 const s=state();$('student').replaceChildren(...Object.keys(data.students).map(n=>new Option(n,n,n===data.active,n===data.active)));
 const avatarWrap=document.createElement('span');avatarWrap.className='avatar-reward-host';avatarWrap.append(createAnimatedStudent(s).element);appendRewardEffects(avatarWrap,s);$('learningAvatar').replaceChildren(avatarWrap);
 const percent=Math.round(s.passed.length/23*100),earnedTitle=rewardTitle(s);
 $('summary').textContent=`${s.passed.length} / 23일 완료 · ${percent}%${earnedTitle?` · [${earnedTitle}]`:''}`;
 $('learningWrong').textContent=`오답 ${Object.keys(s.wrong).length}개`;$('overall').style.width=percent+'%';
 $('home').replaceChildren();buildLearningStages(s);
 $('home').append(buildFullscreenAdventureMap(s),buildMatrix(s),buildWorksheet(s),buildPractice(s));save();
}

function finalIcon(n){if(n>=3)return '<svg viewBox="0 0 18 18" aria-hidden="true"><rect x="2" y="2" width="14" height="14" fill="currentColor"/></svg>';return checkIcon(n)}
function buildWorksheet(s){const sec=document.createElement('section');sec.id='worksheet';const items=pairs(order).filter(([a,b])=>(s.wrong[[a,b].join(',')]||0)>0);const pages=[];for(let i=0;i<items.length;i+=30)pages.push(items.slice(i,i+30));if(!pages.length)pages.push([]);const actions=document.createElement('div');actions.className='sheet-actions';for(const [label,fn,disabled,primary] of [['문제지 인쇄',()=>{document.body.classList.add('print-sheet');try{window.print()}finally{document.body.classList.remove('print-sheet')}},!items.length,false],['최종 랜덤 검사',()=>prepare(24),s.passed.length<23,true],['오답 자기주도 연습',()=>start(24,'bubble'),!practiceKeys(s).length,false]]){const btn=document.createElement('button');btn.textContent=label;btn.onclick=fn;btn.disabled=disabled;if(primary)btn.className='primary';actions.append(btn)}const reset=document.createElement('button');reset.className='danger-action no-print';reset.textContent='최종 검사 기록 초기화';reset.disabled=!s.crown&&!Object.keys(s.finalWrong||{}).length;reset.onclick=async()=>{if(await confirmAction('최종 검사 오답과 왕관 기록만 초기화할까요? 기존 진도와 오답 문제는 유지됩니다.')&&!run&&state()===s){s.finalWrong={};s.crown=false;refreshRecords()}};actions.append(reset);sec.append(actions);const hint=document.createElement('p');hint.className='no-print muted';hint.textContent=`누적 오답 ${items.length}문제 · 최종 검사 오답은 아래 체크박스에 별도로 기록됩니다. ${s.passed.length<23?'23일차까지 통과하면 최종 검사를 시작할 수 있습니다.':''}`;sec.append(hint);for(const [idx,page] of pages.entries()){const paper=document.createElement('div');paper.className='sheet-page';const h=document.createElement('h2');h.className='sheet-title';h.textContent='내가 잘 틀리는 곱셈구구';const name=document.createElement('p');name.className='sheet-name';name.textContent='이름  '+data.active;const desc=document.createElement('p');desc.className='muted';desc.textContent='한 번이라도 틀린 문제를 모았습니다. 모두 맞힐 때까지 랜덤으로 검사합니다.';paper.append(h,name,desc);const grid=document.createElement('div');grid.className='sheet-grid';for(const [a,b] of page){const n=s.finalWrong?.[[a,b].join(',')]||0;const cell=document.createElement('div');cell.className='sheet-item';cell.innerHTML=`${finalIcon(n)}<span class="number-box">${a}</span> × <span class="number-box">${b}</span> = <span class="answer-box"></span>${n>=4?`<small class="sheet-count">${n}회</small>`:''}`;cell.title=`최종 검사 오답 ${n}회`;if(n){const del=document.createElement('button');del.className='danger-action no-print';del.textContent='초기화';del.title='최종 검사 오답만 초기화';del.onclick=async()=>{if(await confirmAction(`${a} × ${b}의 최종 검사 오답만 초기화할까요? 기존 오답 문제는 유지됩니다.`))clearWrong(s,[[a,b].join(',')],true)};cell.append(del)}grid.append(cell)}paper.append(grid);if(!page.length){const empty=document.createElement('p');empty.textContent='아직 기록된 오답이 없습니다.';paper.append(empty)}const legend=document.createElement('div');legend.className='sheet-legend';legend.innerHTML=`${[0,1,2,3].map(n=>`<span>${finalIcon(n)} ${n===0?'오답 없음':n===3?'3회 이상':n+'회'}</span>`).join('')} · ${idx+1}/${pages.length}쪽`;paper.append(legend);sec.append(paper)}return sec}
function checkIcon(n){const paths=['M2 16 L16 2','M2 2 L16 16','M2 9 H16','M9 2 V16'];return `<svg viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="2" width="14" height="14"/>${paths.slice(0,Math.min(n,4)).map(d=>`<path d="${d}"/>`).join('')}</svg>`}
function buildMatrix(s){const sec=document.createElement('section');sec.className='wrong-panel';const entries=Object.entries(s.wrong).filter(([,n])=>n>0);const total=entries.reduce((a,[,n])=>a+n,0);sec.innerHTML=`<div class="matrix-head"><h2>곱셈구구 오답 체크리스트</h2><div class="matrix-head-actions"><button type="button" id="wrongPractice" class="primary" ${entries.length?'':'disabled'}>오답만 복습</button></div></div><p class="muted">검사에서 틀릴 때마다 해당 문제에 자동으로 표시됩니다. 학생별 누적 기록입니다.</p><div class="stats"><span>오답 문제 <b>${entries.length}/72</b></span><span>누적 오답 <b>${total}회</b></span><span>3회 이상 <b>${entries.filter(([,n])=>n>=3).length}개</b></span></div><div class="matrix-grid" role="region" aria-label="단별 오답 체크리스트">${order.map(a=>`<article class="matrix-dan-card"><header class="matrix-dan-head"><span>${a}단</span><button type="button" data-reset-dan="${a}">초기화</button></header><div class="matrix-dan-items">${Array.from({length:9},(_,i)=>{const n=s.wrong[[a,i+1].join(',')]||0;return `<button type="button" class="matrix-cell-btn ${n>=3?'frequent':n?'has-error':''}" data-a="${a}" data-b="${i+1}" aria-label="${a} 곱하기 ${i+1}, 오답 ${n}회">${checkIcon(n)} ${a}×${i+1}${n>=5?`<small>(${n})</small>`:''}</button>`}).join('')}</div></article>`).join('')}</div><div class="legend">${[0,1,2,3,4].map(n=>`<span>${checkIcon(n)} ${n===0?'오답 없음':n===4?'4회 이상':n+'회'}</span>`).join('')}</div><div class="matrix-detail" aria-live="polite">문제를 누르면 기록 삭제나 오답 체크를 할 수 있어요.</div>`;const closePopup=()=>{sec.querySelector('.matrix-cell-popup')?.remove()};const openCellPopup=(btn,a,b)=>{closePopup();const k=[a,b].join(','),cnt=s.wrong[k]||0,finalCnt=s.finalWrong?.[k]||0;const pop=document.createElement('div');pop.className='matrix-cell-popup';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',`${a}×${b} 오답 관리`);pop.innerHTML=`<div class="matrix-cell-popup-head"><strong>${a} × ${b} = ${a*b}</strong><button type="button" class="matrix-cell-popup-close" aria-label="닫기">✕</button></div><p class="muted">누적 오답 ${cnt}회 · 최종 검사 오답 ${finalCnt}회</p><div class="matrix-cell-popup-actions"><button type="button" class="warning-action" data-mark-wrong>오답 체크</button><button type="button" class="danger-action" data-delete-wrong ${cnt||finalCnt?'':'disabled'}>이 문제 기록 삭제</button></div>`;pop.querySelector('.matrix-cell-popup-close').onclick=closePopup;pop.querySelector('[data-mark-wrong]').onclick=()=>{if(run||state()!==s)return;s.wrong[k]=(s.wrong[k]||0)+1;s.crown=false;refreshRecords()};pop.querySelector('[data-delete-wrong]').onclick=async()=>{if(await confirmAction(`${a} × ${b}의 누적 및 최종 오답 기록을 삭제할까요?`))clearWrong(s,[k])};sec.append(pop);const detail=sec.querySelector('.matrix-detail');detail.textContent=`${a} × ${b} = ${a*b} · 누적 오답 ${cnt}회 · 최종 검사 오답 ${finalCnt}회`};sec.querySelectorAll('[data-a]').forEach(btn=>btn.onclick=()=>openCellPopup(btn,Number(btn.dataset.a),Number(btn.dataset.b)));sec.querySelectorAll('[data-reset-dan]').forEach(btn=>btn.onclick=async()=>{const a=Number(btn.dataset.resetDan);if(await confirmAction(`${a}단의 모든 오답 기록을 삭제할까요? 통과 기록은 유지됩니다.`))clearWrong(s,pairs([a]).map(q=>q.join(',')))});const all=document.createElement('button');all.className='danger-action';all.textContent='전체 오답 삭제';all.disabled=!entries.length;all.onclick=async()=>{if(await confirmAction('선택 학생의 모든 오답 및 최종 오답 기록을 삭제할까요? 통과 기록은 유지됩니다.'))clearWrong(s,[...new Set([...Object.keys(s.wrong),...Object.keys(s.finalWrong||{})])])};sec.querySelector('.matrix-head-actions').append(all);sec.querySelector('#wrongPractice').onclick=()=>prepare(25);return sec}
function prepare(d){if(run)return;if(d>=1&&d<=23){$('result').hidden=true;selectLearningDay(d,true);return}$('result').hidden=false;$('result').replaceChildren();let h=document.createElement('h2');h.textContent=d===25?'오답 집중 복습':d===24?'최종 미션':`${d}일차 · ${scope(d).join(', ')}단`;let p=document.createElement('p');p.textContent=d<=8?'9문제 전체를 10초 안에 말해요. 교사가 맞음/틀림을 눌러 주세요.': `문제를 중복 없이 섞어 검사해요. 한 문제당 ${randomSeconds()}초, 시간 초과는 자동 오답 처리됩니다.`;let b=document.createElement('button');b.className='primary';b.textContent='시작';b.onclick=()=>start(d);$('result').append(h,p,b);$('result').focus({preventScroll:true});$('result').scrollIntoView({behavior:'smooth',block:'center'})}
function updateTimer(){if(!run||run.ended||run.transition)return;const r=run,random=r.d>8,limit=random?r.limit:10,elapsed=(performance.now()-(random?r.questionStart:r.start))/1000,left=Math.max(0,limit-elapsed);const panel=$('timerPanel');panel.classList.remove('elapsed');panel.classList.toggle('random',random);panel.classList.toggle('urgent',left<=(random?1:3));panel.classList.toggle('warning',random?left<=2&&left>1:left<=6&&left>3);$('timerLabel').textContent=left<=(random?1:3)?'시간이 얼마 남지 않았어요!':random?'문제별 남은 시간':'남은 시간';$('time').textContent=(Math.ceil(left*10)/10).toFixed(1)+'초';$('timerFill').style.width=(left/limit*100)+'%';if(elapsed>=limit){if(random)mark(false,true);else finish(true)}}
function start(d,override,fromDashboard=false){if(d>=1&&d<=23&&(fullAdventureView()||fromDashboard)&&adventureCheckpointState(state(),d)==='locked')return;if(queue.length)save();else refreshRemote();if(conflict||!diskReady){alert('저장 연결을 확인하고 다시 시도하세요.');return}const mode=d<=8?'oral':(override||$('mode').value)==='bubble'?'bubble':'oral';document.body.classList.add('testing');document.body.classList.toggle('practice',mode==='bubble');if(d===24&&mode!=='bubble'&&state().passed.length<23){document.body.classList.remove('testing');return;}if(fromDashboard)beginDashboardGame();let q=d>=24?(mode==='bubble'?practiceKeys(state()):Object.keys(state().wrong)).map(k=>k.split(',').map(Number)):d>=17?(mode==='bubble'?adaptiveNine(scope(d),state()):mixedNine(scope(d))):pairs(scope(d));if(d>8)shuffle(q);const currentRun={d,q,i:0,bad:[],timeouts:0,limit:mode==='bubble'?practiceSeconds():randomSeconds(),questionStart:0,start:performance.now(),mode,transition:false,countdown:false,countdownTimer:null};run=currentRun;$('student').disabled=$('add').disabled=$('mode').disabled=$('randomLimit').disabled=true;$('practiceLimit').disabled=true;characterSettings.disabled=true;settingsOutfitButton.disabled=true;$('recordTools').hidden=true;$('importData').disabled=true;$('home').hidden=$('result').hidden=true;$('test').hidden=false;if(!q.length){finish(false);return}const beginExam=()=>{if(run!==currentRun)return;currentRun.countdown=false;currentRun.transition=false;currentRun.countdownTimer=null;currentRun.start=performance.now();const qEl=$('question');qEl.classList.remove('is-countdown','is-countdown-retro');qEl.style.removeProperty('--countdown-box-height');playGameSound('exam_start',{interrupt:true});show();qEl.focus({preventScroll:true});updateTimer();if(!run)return;timer=setInterval(updateTimer,30);$('test').scrollIntoView({block:'center'})};if(d>8){currentRun.countdown=true;currentRun.transition=true;$('level').textContent=d===25?'오답 집중 복습':d===24?'최종 검사':d+'일차';$('count').textContent=`1 / ${q.length}`;$('progress').style.width='0%';$('feedback').textContent='';const panel=$('timerPanel');panel.classList.remove('elapsed','urgent','warning');panel.classList.add('random');$('timerLabel').textContent='곧 시작합니다';$('time').textContent='준비';$('timerFill').style.width='100%';const qMeasure=$('question'),ctrlEl=$('controls');qMeasure.classList.remove('is-countdown','is-countdown-retro');qMeasure.style.removeProperty('--countdown-box-height');qMeasure.textContent='8 × 5 = ?';ctrlEl.replaceChildren();if(mode==='bubble'){const f=document.createElement('div');f.className='bubble-stage';const c=document.createElement('canvas');c.className='bubble-canvas';if(document.body.dataset.learningView==='map')c.classList.add('bubble-canvas-retro');f.append(c);ctrlEl.append(f)}else{for(const [lbl,ok] of [['틀림 ✕',false],['맞음 ✓',true]]){const b=document.createElement('button');b.type='button';b.textContent=lbl;if(ok)b.className='primary';ctrlEl.append(b)}}const targetTestH=$('test').getBoundingClientRect().height,baseQH=qMeasure.getBoundingClientRect().height;ctrlEl.replaceChildren();const emptyTestH=$('test').getBoundingClientRect().height;qMeasure.style.setProperty('--countdown-box-height',`${Math.max(baseQH,baseQH+(targetTestH-emptyTestH))}px`);$('test').scrollIntoView({block:'center'});const isRetroMap=document.body.dataset.learningView==='map';if(isRetroMap){const steps=[{img:'/assets/countdown/countdown_3.png',alt:'3',caption:'잠시 후 랜덤 외우기를 시작합니다',delay:1000,sound:'select',isStart:false},{img:'/assets/countdown/countdown_2.png',alt:'2',caption:'잠시 후 랜덤 외우기를 시작합니다',delay:1000,sound:'select',isStart:false},{img:'/assets/countdown/countdown_1.png',alt:'1',caption:'잠시 후 랜덤 외우기를 시작합니다',delay:1000,sound:'select',isStart:false},{img:'/assets/countdown/countdown_start.png',alt:'START!',caption:'출발!',delay:1200,sound:'pass',isStart:true}];let idx=0;const tickRetro=()=>{if(run!==currentRun)return;if(idx>=steps.length){beginExam();return}const step=steps[idx++];const qEl=$('question');qEl.classList.add('is-countdown','is-countdown-retro');qEl.innerHTML=`<img class="countdown-sprite${step.isStart?' is-start':''}" src="${step.img}" alt="${step.alt}" decoding="sync"><span class="countdown-caption" aria-live="assertive">${step.caption}</span>`;if(step.isStart)$('time').textContent='시작!';const playStepSound=()=>{if(run===currentRun)playGameSound(step.sound,{interrupt:idx>1});};if(idx===1){setTimeout(playStepSound,300);}else{playStepSound();}currentRun.countdownTimer=setTimeout(tickRetro,step.delay)};tickRetro();return}let left=3;const tick=()=>{if(run!==currentRun)return;if(left<=0){beginExam();return}const qEl=$('question');qEl.classList.add('is-countdown');qEl.classList.remove('is-countdown-retro');qEl.innerHTML=`<span class="countdown-number" aria-live="assertive">${left}</span><span class="countdown-caption">잠시 후 랜덤 외우기를 시작합니다</span>`;playGameSound('select',{interrupt:true});left--;currentRun.countdownTimer=setTimeout(tick,1000)};tick();return}beginExam()}
function playBubblePop(retro,correct){
 if(!soundPrefs.enabled||!soundPrefs.volume)return;
 const audio=prepareGameAudio();if(!audio)return;
 audio.resume().catch(()=>{});const now=audio.currentTime;
 const note=(type,freq,at,duration,volume,endFreq)=>{
  const osc=audio.createOscillator(),gain=audio.createGain();osc.type=type;
  osc.frequency.setValueAtTime(freq,at);
  if(endFreq)osc.frequency.exponentialRampToValueAtTime(endFreq,at+duration);
  gain.gain.setValueAtTime(volume,at);gain.gain.exponentialRampToValueAtTime(.001,at+duration);
  osc.connect(gain).connect(gameGain);registerSound(osc,gain);osc.start(at);osc.stop(at+duration+.01);
 };
 if(retro){
  const notes=correct?[523.25,659.25,783.99,1046.5]:[200,145];
  notes.forEach((freq,i)=>note(correct&&i?'triangle':'square',freq,now+i*(correct?.05:.07),correct?.085:.065,correct?.11:.08));
 }else if(correct){
  const osc=audio.createOscillator(),gain=audio.createGain();osc.type='sine';
  osc.frequency.setValueAtTime(420,now);osc.frequency.exponentialRampToValueAtTime(1150,now+.032);osc.frequency.exponentialRampToValueAtTime(220,now+.09);
  gain.gain.setValueAtTime(.2,now);gain.gain.exponentialRampToValueAtTime(.001,now+.095);
  osc.connect(gain).connect(gameGain);registerSound(osc,gain);osc.start(now);osc.stop(now+.1);
  const len=Math.floor(audio.sampleRate*.09),buffer=audio.createBuffer(1,len,audio.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<len;i++)data[i]=(Math.random()*2-1)*(1-i/len);
  const noise=audio.createBufferSource(),filter=audio.createBiquadFilter(),ng=audio.createGain();noise.buffer=buffer;filter.type='highpass';filter.frequency.value=2800;
  ng.gain.setValueAtTime(.09,now);ng.gain.exponentialRampToValueAtTime(.001,now+.085);
  noise.connect(filter).connect(ng).connect(gameGain);noise.start(now);
 }else note('triangle',185,now,.12,.11,110);
}
function show(){run?.stopBubbleCanvas?.();if(run)run.canvasAnswerAt=null; $('feedback').textContent='';let r=run,[a,b]=r.q[r.i];const index=r.i;$('level').textContent=r.d===25?'오답 집중 복습':r.d===24?'최종 검사':r.d+'일차';$('count').textContent=`${r.i+1} / ${r.q.length}`;$('progress').style.width=r.i/r.q.length*100+'%';$('question').textContent=`${a} × ${b} = ?`;$('controls').replaceChildren();if(r.mode==='bubble'){const field=document.createElement('div');field.className='bubble-stage';const canvas=document.createElement('canvas');canvas.className='bubble-canvas';canvas.setAttribute('role','group');canvas.setAttribute('aria-label','정답 숫자 비눗방울 선택지');field.append(canvas);$('controls').append(field);const values=choices(a,b,4);r.chosen=null;r.bubbleCanvas=canvas;r.retro=document.body.dataset.learningView==='map';if(r.retro)canvas.classList.add('bubble-canvas-retro');r.stopBubbleCanvas=createBubbleStage({canvas,field,values,answer:a*b,mode:r.retro?'adventure':'normal',onHit:()=>{r.canvasAnswerAt=performance.now();r.transition=true},onChoice:ok=>{if(run!==r||r.ended)return;r.transition=false;mark(ok)},onSound:ok=>playBubblePop(r.retro,ok)})}else{for(let [label,ok] of [['틀림 ✕',false],['맞음 ✓',true]]){let b=document.createElement('button');b.textContent=label;if(ok)b.className='primary';b.onclick=()=>{if(run===r&&r.i===index)mark(ok)};$('controls').append(b)}}r.questionStart=performance.now();}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateTimer()});window.addEventListener('focus',updateTimer);function mark(ok,expired=false){if(!run||run.ended||run.transition)return;if(run.d<=8&&performance.now()-run.start>=10000){finish(true);return}if(run.d>8){const elapsed=(run.canvasAnswerAt??performance.now())-run.questionStart;run.remaining=Math.max(0,run.limit-elapsed/1000);if(expired||elapsed>=run.limit*1000){ok=false;expired=true;run.remaining=0;run.timeouts++}}if(!expired&&run.mode!=='bubble')playGameSound(ok?'correct':'wrong');let [a,b]=run.q[run.i];if(run.mode==='bubble'&&run.stopBubbleCanvas){run.stopBubbleCanvas();run.stopBubbleCanvas=null}if(run.mode==='bubble'){const r=run,k=[a,b].join(','),p=practiceRecord(state()),v=p.items[k]||={wrong:0,streak:0,correct:0};if(ok){v.correct++;v.streak++}else{v.wrong++;v.streak=0;r.bad.push([a,b])}r.transition=true;$('feedback').textContent=ok?'정답!':`${expired?'시간 초과 · ':''}정답은 ${a*b}`;r.i++;if(!ok){finish(expired,true);return}save();if(run!==r)return;r.transition=false;if(r.i===r.q.length)finish(false);else{show();updateTimer()}return}if(!ok){run.bad.push([a,b]);let k=[a,b].join(',');state().wrong[k]=(state().wrong[k]||0)+1;if(run.d===24){state().finalWrong ||= {};state().finalWrong[k]=(state().finalWrong[k]||0)+1}state().crown=false;if(run.d<=8)save()}run.i++;if(!ok&&run.d>8){finish(expired,true);return}$('feedback').textContent=ok?'정답!':`${expired?'시간 초과 · ':''}정답은 ${a*b}`;if(run.i===run.q.length)finish(false);else {show();updateTimer()}}
function finish(timeout,failed=false){clearInterval(timer);let r=run;if(!r||r.ended)return;r.stopBubbleCanvas?.();if(timeout)playGameSound('timeout');else if(failed)playGameSound('fail',{after:true});if((timeout||failed)&&r.mode==='bubble'){r.ended=true;const p=practiceRecord(state()),v=p.days[r.d]||={attempts:0,best:0};v.attempts++;v.best=Math.max(v.best,Math.round((r.i-r.bad.length)/r.q.length*100));$('timerPanel').classList.remove('warning');$('timerPanel').classList.add('urgent');$('timerLabel').textContent=timeout?'시간 종료':'검사 중단';$('time').textContent=timeout?'0.0초':(Math.ceil((r.remaining??Math.max(0,r.limit-(performance.now()-r.questionStart)/1000))*10)/10).toFixed(1)+'초';$('timerFill').style.width='0%';$('count').textContent=`${r.i} / ${r.q.length} 검사 완료`;$('progress').style.width=r.i/r.q.length*100+'%';$('question').textContent=timeout?'시간이 끝났어요!':'오답으로 검사가 종료되었어요!';$('controls').replaceChildren();$('feedback').textContent=`정답 ${r.i-r.bad.length}/${r.q.length} · 미통과 · 검사 종료 버튼을 눌러 주세요.`;$('cancel').classList.add('primary');save();$('cancel').focus({preventScroll:true});return}if(timeout||failed){r.ended=true;$('timerPanel').classList.remove('warning');$('timerPanel').classList.add('urgent');$('timerLabel').textContent=timeout?'시간 종료':'검사 중단';$('time').textContent=timeout?'0.0초':(Math.ceil((r.remaining??Math.max(0,r.limit-(performance.now()-r.questionStart)/1000))*10)/10).toFixed(1)+'초';$('timerFill').style.width='0%';$('count').textContent=`${r.i} / ${r.q.length} 검사 완료`;$('question').textContent=timeout?'시간이 끝났어요!':'오답으로 검사가 종료되었어요!';$('controls').replaceChildren();$('feedback').textContent=`정답 ${r.i-r.bad.length}/${r.q.length} · 미통과 · 검사 종료 버튼을 눌러 주세요.`;$('cancel').classList.add('primary');save();$('cancel').focus({preventScroll:true});return}run=null;let pass=!timeout&&!r.bad.length&&r.i===r.q.length,s=state();const previousRewards=earnedRewards(s).length;if(r.mode==='bubble'){const p=practiceRecord(s),v=p.days[r.d]||={attempts:0,best:0};v.attempts++;v.best=Math.max(v.best,r.q.length?Math.round((r.i-r.bad.length)/r.q.length*100):100)}else if(pass){if(r.d===24)s.crown=true;else if(r.d<=23){if(!s.passed.includes(r.d)){s.passed.push(r.d);s.passed.sort((a,b)=>a-b)}queueAdventureAdvance(s,r.d)}}const newStageReward=earnedRewards(s).length>previousRewards;const recorded=save();unlock();render();if(pass&&!newStageReward)playGameSound(r.d===24&&r.mode!=='bubble'?'all_clear':'pass',{after:true});else if(!pass&&!timeout&&!failed)playGameSound('fail',{after:true});$('result').hidden=false;$('result').replaceChildren();let h=document.createElement('h2');h.textContent=r.mode==='bubble'?(!recorded?'연습 기록 저장 대기':pass?'자기주도 연습 성공!':'연습 완료 · 다시 도전해 보세요!'):pass?(!recorded?'통과 기록 저장 대기':r.d===24?'곱셈구구의 왕!':'검사 통과'):'다시 도전해요!';if(!recorded&&(pass||r.mode==='bubble'))pendingPassResult={element:h,connectedText:r.mode==='bubble'?(pass?'자기주도 연습 성공!':'연습 완료 · 다시 도전해 보세요!'):r.d===24?'곱셈구구의 왕!':'검사 통과'};let p=document.createElement('p');p.textContent=`정답 ${r.i-r.bad.length}/${r.q.length} · ${( (performance.now()-r.start)/1000).toFixed(1)}초${timeout?' · 시간 종료':''}${r.d>8?` · 시간 초과 ${r.timeouts}문제`:''}`;const result=$('result'),canRetry=!pass||r.mode==='bubble';result.append(h,p);
if(document.body.dataset.learningView==='map'){
  const actions=document.createElement('div');actions.className='result-actions';
  const back=mapReturnButton(r.d);actions.append(back);
  if(!canRetry)back.className='primary';
  else{
   const retry=document.createElement('button');retry.textContent='다시 도전';retry.className='primary';
   retry.onclick=()=>start(r.d,r.mode);actions.append(retry);
  }
  result.append(actions);
}else if(canRetry){
 const retry=document.createElement('button');retry.textContent='다시 도전';
 retry.onclick=()=>r.mode==='bubble'?start(r.d,'bubble'):prepare(r.d);result.append(retry);
}$('result').focus({preventScroll:true});$('result').scrollIntoView({behavior:'smooth',block:'center'})}function unlock(){clearTimeout(run?.countdownTimer);$('question').classList.remove('is-countdown','is-countdown-retro');$('question').style.removeProperty('--countdown-box-height');run?.stopBubbleCanvas?.();document.body.classList.remove('testing','practice');$('practiceLimit').disabled=false;characterSettings.disabled=false;settingsOutfitButton.disabled=false;$('cancel').classList.remove('primary');$('test').hidden=true;$('home').hidden=false;$('student').disabled=$('add').disabled=$('mode').disabled=$('randomLimit').disabled=false;$('recordTools').hidden=false;$('importData').disabled=false;$('feedback').textContent=''}$('cancel').onclick=()=>{if(run&&!run.ended&&!run.transition&&run.d>8&&performance.now()-run.questionStart>=run.limit*1000){mark(false,true);return}clearInterval(timer);clearTimeout(run?.countdownTimer);$('question').classList.remove('is-countdown','is-countdown-retro');run?.stopBubbleCanvas?.();const day=run?.d;run=null;unlock();const fromDashboard=endDashboardGame();render();if(fromDashboard||document.body.dataset.learningView==='map')focusGameCheckpoint(day,fromDashboard);else{const target=document.querySelector(`.day-tile[data-day="${day}"]>button`)||document.querySelector('.view-tabs button[aria-pressed=true]');target?.focus({preventScroll:true})}};$('student').onchange=()=>{data.active=$('student').value;writePreference(activeStudentPreference,data.active);$('result').hidden=true;render()};$('add').onclick=()=>{if(run)return;const n=requestStudentName();if(!n)return;Object.defineProperty(data.students,n,{value:blankRecord(),enumerable:true,writable:true,configurable:true});data.active=n;writePreference(activeStudentPreference,data.active);refreshRecords()};render();
;
(()=>{const tabs=[...document.querySelectorAll('.view-tabs button')];function selectView(view){document.body.dataset.view=view;document.querySelector('.page-intro h2').textContent=mobileDisplay.matches&&view==='days'?'학습 목록':'학습 관리';tabs.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));}tabs.forEach(b=>b.addEventListener('click',()=>{selectView(b.dataset.view);document.getElementById('result').hidden=true;}));selectView('days');document.getElementById('connectShortcut').addEventListener('click',()=>{const panel=document.getElementById('connectPanel');if(!panel.open){panel.showModal();openDeviceConnection()}});const panel=document.getElementById('connectPanel');document.getElementById('closeConnect').addEventListener('click',()=>panel.close());panel.addEventListener('click',e=>{if(e.target===panel){const r=panel.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close();}});panel.addEventListener('close',()=>{document.getElementById('passwordForm').reset();const target=document.body.dataset.learningView==='map'?[...document.querySelectorAll('[data-game-settings],.map-settings-button')].find(el=>el.getClientRects().length):document.getElementById('connectShortcut');target?.focus({preventScroll:true});});})();
;
(()=>{const root=document.documentElement,appearance=document.getElementById('appearance'),scale=document.getElementById('textScale'),displayTools=document.getElementById('displayTools');const mapEnabled=document.createElement('input');mapEnabled.id='mapEnabled';mapEnabled.type='checkbox';mapEnabled.hidden=true;displayTools.append(mapEnabled);const viewSwitch=document.createElement('div');viewSwitch.id='learningViewSwitch';viewSwitch.className='learning-view-switch';viewSwitch.setAttribute('role','group');viewSwitch.setAttribute('aria-label','학습 화면 선택');viewSwitch.innerHTML='<button id="listView" type="button">학습 목록</button><button id="mapView" type="button">모험 맵</button>';document.querySelector('.page-intro').append(viewSwitch);const listView=viewSwitch.firstElementChild,mapView=viewSwitch.lastElementChild;
const values={appearance:['auto','light','dark'],textScale:['100','112','125','150','200'],mapEnabled:['off','on'],learningView:['list','map']};
// Mobile map mode requires an explicit choice on this device.

function displayKey(k){return 'gugudan-v29-display-'+(mobileDisplay.matches&&k==='mapEnabled'?'mobile-':'')+k}
function get(k,f){return readPreference(displayKey(k),values[k],f)}
function set(k,v){writePreference(displayKey(k),v)}
const appearanceKey='gugudan-v30-display-appearance';
function getAppearance(){const saved=readPreference(appearanceKey,values.appearance,'');if(saved)return saved;return get('appearance','')==='dark'?'dark':'light'}
function setAppearance(v){writePreference(appearanceKey,v);set('appearance',v)}
function applyLearningView(view,remember=false){const selected=mapEnabled.checked&&view==='map'?'map':'list';document.body.dataset.learningView=selected;if(selected==='map'&&document.body.dataset.view!=='days')document.querySelector('.view-tabs button[data-view=days]')?.click();listView.setAttribute('aria-pressed',String(selected==='list'));mapView.setAttribute('aria-pressed',String(selected==='map'));if(remember)set('learningView',selected);scheduleAdventureAdvance()}
function apply(){root.dataset.appearance=appearance.value;root.dataset.textScale=scale.value;viewSwitch.hidden=false;applyLearningView(get('learningView',mapEnabled.checked?'map':'list'))}
appearance.value=getAppearance();scale.value=get('textScale','100');function restoreMapMode(){mapEnabled.checked=get('learningView',get('mapEnabled','off')==='on'?'map':'list')==='map';apply()}
restoreMapMode();
appearance.addEventListener('change',()=>{apply();setAppearance(appearance.value)});
scale.addEventListener('change',()=>{apply();set('textScale',scale.value)});
function leaveAdventureMap(){mapEnabled.checked=false;mapEnabled.dispatchEvent(new Event('change',{bubbles:true}));const panel=$('settingsPanel');if(panel.open)panel.close();document.querySelector('#teacherAdminMenu summary')?.focus({preventScroll:true})}
mapEnabled.addEventListener('change',()=>{const useMap=mapEnabled.checked;set('mapEnabled',useMap?'on':'off');set('learningView',useMap?'map':'list');$('result').hidden=true;apply();const panel=$('settingsPanel');if(panel.open)panel.close()});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&document.body.dataset.learningView==='map'&&!document.body.classList.contains('testing')&&!document.querySelector('dialog[open]')){event.preventDefault();if(dashboardGameOrigin){$('result').hidden=true;focusGameCheckpoint(adventureCharacterDays.get(data.active)||1,endDashboardGame());scheduleAdventureAdvance()}else leaveAdventureMap()}});
listView.addEventListener('click',()=>{if(run)return;mapEnabled.checked=false;mapEnabled.dispatchEvent(new Event('change',{bubbles:true}))});
mapView.addEventListener('click',()=>{if(run)return;mapEnabled.checked=true;mapEnabled.dispatchEvent(new Event('change',{bubbles:true}));requestAnimationFrame(()=>document.querySelector('[data-game-home]')?.focus({preventScroll:true}))});
window.addEventListener('pagehide',()=>{
 setAppearance(appearance.value);
 set('textScale',scale.value);
 set('mapEnabled',mapEnabled.checked?'on':'off');
 set('learningView',mapEnabled.checked?'map':'list');
 writePreference(modePreference,$('mode').value);
 writePreference(randomLimitPreference,$('randomLimit').value);
 writePreference(practiceLimitPreference,$('practiceLimit').value);
 if(data?.active)writePreference(activeStudentPreference,data.active);
 if($('soundEnabled'))writePreference('gugudan-v36-sound',$('soundEnabled').value);
 if($('soundVolume'))writePreference('gugudan-v36-volume',String(Number($('soundVolume').value)/100));
});
})();
;
(()=>{const panel=document.getElementById('settingsPanel'),trigger=document.getElementById('settingsShortcut'),close=document.getElementById('closeSettings');
trigger.addEventListener('click',()=>{if(!panel.open){panel.showModal();close.focus({preventScroll:true})}});
close.addEventListener('click',()=>panel.close());
panel.addEventListener('click',e=>{if(e.target===panel){const r=panel.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close()}});
panel.addEventListener('close',()=>{
 const destination=document.body.dataset.learningView==='map'?[...document.querySelectorAll('[data-game-settings],.map-settings-button')].find(element=>element.getClientRects().length):trigger;
 destination?.focus({preventScroll:true});
});
})();
;
(()=>{
 const MAP_RATIO=3172/1984;
 function fitAdventurePanel(panel){
  if(!panel)return;
  const vp=panel.querySelector('.adventure-map-viewport');
  const mapEl=panel.querySelector('.adventure-map');
  if(!vp||!mapEl)return;
  const isMapMode=document.body.dataset.learningView==='map'&&!document.body.classList.contains('testing');
  const mobile=mobileDisplay.matches,portrait=portraitMap.matches;
  let pointSize;
  if(isMapMode){
   const vw=vp.clientWidth,vh=vp.clientHeight;
   if(!vw||!vh)return;
   const ratio=portrait?portraitMapRatio:MAP_RATIO;
   let mw=vw,mh=vw/ratio;
   if(portrait){
    mw=vw;
    mh=vw<=600?vh:Math.max(vh,Math.round(vw/ratio));
   }else if(mh>vh){mh=vh;mw=vh*ratio}
   pointSize=portrait
    ? Math.floor(Math.min(46,mw*.12,mh*.11))
    : Math.max(44,mobile?Math.floor(mw*.049):Math.round(mw*.036));
   // Square hit targets must fit between neighboring checkpoints and inside the canvas.
   const positions=adventureMapLayout.map(point=>portrait?point.portrait:point);
   let separation=Infinity,edge=Infinity;
   for(const [index,point] of positions.entries()){
    edge=Math.min(edge,point.x*mw/100,(100-point.x)*mw/100,point.y*mh/100,(100-point.y)*mh/100);
    for(const other of positions.slice(index+1))separation=Math.min(separation,Math.max(Math.abs(point.x-other.x)*mw/100,Math.abs(point.y-other.y)*mh/100));
   }
   // Portrait phones keep the complete route visible without enlarging the map.
   if(portrait){
    pointSize=Math.max(1,Math.floor(Math.min(pointSize,separation-6,edge*2-8)));
   }else{
    const scale=Math.max(1,(pointSize+4)/separation,(pointSize/2+4)/edge);
    mw*=scale;mh*=scale;
   }
   mw=Math.floor(mw);mh=Math.floor(mh);
   const scrollable=mw>vw+1||mh>vh+1;
   const wasScrollable=vp.classList.contains('map-accessible-scroll');
   const resized=mapEl.clientWidth!==mw||mapEl.clientHeight!==mh;
   vp.classList.toggle('map-accessible-scroll',scrollable);
   if(!scrollable&&(wasScrollable||vp.scrollLeft||vp.scrollTop)){vp.scrollLeft=0;vp.scrollTop=0}
   vp.setAttribute('aria-label',scrollable?'학교 모험 맵 · 지도를 밀어서 이동':'학교 모험 맵');
   mapEl.style.width=mw+'px';mapEl.style.height=mh+'px';
   mapEl.style.setProperty('--accessible-map-width',mw+'px');
   mapEl.style.setProperty('--accessible-map-height',mh+'px');
   panel.style.setProperty('--map-rendered-width',mw+'px');
   if(scrollable&&(!wasScrollable||resized))requestAnimationFrame(()=>revealMapCheckpoint(mapEl.querySelector('.map-point[aria-pressed="true"]')||mapEl.querySelector('.map-point.active'),!wasScrollable));
  }else{
   vp.classList.remove('map-accessible-scroll');
   mapEl.style.width='';mapEl.style.height='';
   panel.style.removeProperty('--map-rendered-width');
   const w=mapEl.clientWidth||1200;
   pointSize=portrait?Math.floor(Math.min(56,w*.09,mapEl.clientHeight*.078)):mobile?Math.floor(w*.049):Math.max(22,Math.round(w*.036));
  }
  const w=mapEl.clientWidth||1200;
  const charScale=mobile?Math.min(2.3,Math.max(.55,pointSize/26)):Math.min(4.5,Math.max(0.95,w/580));
  mapEl.style.setProperty('--point-size',pointSize+'px');
  mapEl.style.setProperty('--char-scale',charScale.toFixed(3));
 }
 const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(entries=>{
  for(const entry of entries){
   const panel=entry.target.closest('.adventure-panel');
   if(panel)fitAdventurePanel(panel);
  }
 }):null;
 const observed=new WeakSet();
 function bindAll(){
  syncAppHeight();
  document.querySelectorAll('.adventure-panel').forEach(panel=>{
   fitAdventurePanel(panel);
   const vp=panel.querySelector('.adventure-map-viewport');
   if(ro&&vp&&!observed.has(vp)){observed.add(vp);ro.observe(vp)}
  });
 }
 let layoutScheduled=false;
 new MutationObserver(records=>{
  const relevant=records.some(record=>record.type==='attributes'?record.target===document.body:
   [...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&(node.matches('.adventure-panel')||node.querySelector('.adventure-panel'))));
  if(!relevant||layoutScheduled)return;
  layoutScheduled=true;
  requestAnimationFrame(()=>{layoutScheduled=false;bindAll()});
 }).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['data-learning-view','class']});
 window.addEventListener('resize',bindAll);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bindAll);
 else bindAll();

})();
;
(()=>{
 const escapeHTML=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const nextDay=s=>Array.from({length:23},(_,index)=>index+1).find(day=>!s.passed.includes(day))||23;

 const teacherViewPreference='gugudan-v29-display-teacherView';
 const learningTabPreference='gugudan-v29-display-learningTab';
 const learningViews=['days','wrong','sheet','practice'];
 const savedTeacherView=readPreference(teacherViewPreference,['home','students',...learningViews],'home');
 let lastLearningTab=readPreference(learningTabPreference,learningViews,learningViews.includes(savedTeacherView)?savedTeacherView:'days');
 writePreference(learningTabPreference,lastLearningTab);
 let dashboardMode=savedTeacherView==='home'&&document.body.dataset.learningView!=='map';

 function switchListView(view='days'){
  const toggle=document.getElementById('mapEnabled');
  if(toggle?.checked){toggle.checked=false;toggle.dispatchEvent(new Event('change',{bubbles:true}))}
  dashboardMode=false;document.body.classList.remove('dashboard-home');
  writePreference(teacherViewPreference,view);
  document.querySelector(`.view-tabs button[data-view="${view}"]`)?.click();
  updateTeacherNav(view);
 }
 function enterAdventure(){
  const toggle=document.getElementById('mapEnabled');
  if(!toggle)return;toggle.checked=true;toggle.dispatchEvent(new Event('change',{bubbles:true}));
 }
 function showDashboard(){writePreference(teacherViewPreference,'home');dashboardMode=true;document.body.classList.add('dashboard-home');updateTeacherNav('home');renderDashboard()}
 function updateTeacherNav(route){const activeRoute=learningViews.includes(route)?'learning':route;document.querySelectorAll('.teacher-nav [data-route]').forEach(button=>button.setAttribute('aria-current',button.dataset.route===activeRoute?'page':'false'))}


 function ensureShell(){
  const main=document.querySelector('main');main.id='mainContent';
  if(!document.querySelector('.skip-link')){const skip=document.createElement('a');skip.className='skip-link';skip.href='#mainContent';skip.textContent='본문으로 건너뛰기';document.body.prepend(skip)}
  if(!document.querySelector('.teacher-nav')){
   const nav=document.createElement('aside');nav.className='teacher-nav';nav.setAttribute('aria-label','교사용 메뉴');
   nav.innerHTML=`<div class="teacher-nav-group">
    <button type="button" data-route="home"><svg class="teacher-nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z"/></svg>홈</button>
    <button type="button" data-route="students"><svg class="teacher-nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M4 21v-3a8 8 0 0 1 16 0v3z"/></svg>학생 관리</button>
    <button type="button" data-route="learning"><svg class="teacher-nav-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>학습 관리</button>
   </div><div class="teacher-class-card"><strong>2학년 학급 (${Object.keys(data.students).length}명)</strong></div>`;
   document.body.append(nav);
   nav.addEventListener('click',event=>{
    const button=event.target.closest('[data-route]');if(!button)return;
    const route=button.dataset.route;
    if(route==='home')showDashboard();
    else if(route==='students')switchListView('students');
    else if(route==='learning')switchListView(lastLearningTab);
   });
  }
  if(!document.getElementById('studentManagement')){
   const panel=document.createElement('section');panel.id='studentManagement';panel.setAttribute('aria-labelledby','studentManagementTitle');
   panel.innerHTML='<div class="student-management-heading"><div><h2 id="studentManagementTitle">학생 관리</h2><p id="managedStudentCount" class="muted"></p></div></div><div id="managedStudents" class="managed-students"></div>';
   document.querySelector('.view-tabs').after(panel);
   const addStudent=$('add');addStudent.classList.add('primary');panel.querySelector('.student-management-heading').append(addStudent);
  }
  if(!document.getElementById('teacherDashboard')){
   const dashboard=document.createElement('div');dashboard.id='teacherDashboard';dashboard.className='teacher-dashboard';dashboard.setAttribute('aria-label','교사용 학습 대시보드');
   document.querySelector('main')?.prepend(dashboard);
  }
  const brandTitle=document.querySelector('.brand h1');const __curVer=(typeof getAppVersionTag==='function'?getAppVersionTag():'');
  if(brandTitle&&!brandTitle.querySelector('small')){const version=document.createElement('small');const qVer=new URLSearchParams(window.location.search).get('app_version');const ver=window.__GUGUDAN_APP_VERSION__||window.__APP_VERSION__||qVer||document.querySelector('meta[name="app-version"]')?.content||`${getAppVersionTag()}`;version.textContent=' '+String(ver).replace(/^v?v/i,'v');version.style.color='var(--muted)';brandTitle.append(version)}
  const brandSymbol=document.querySelector('.brand-symbol'),brandCharacter=studentCharacter(state()),brandOutfit=studentOutfit(state());
  if(brandSymbol&&(brandSymbol.dataset.character!==brandCharacter||brandSymbol.dataset.outfit!==brandOutfit)){brandSymbol.dataset.character=brandCharacter;brandSymbol.dataset.outfit=brandOutfit;brandSymbol.replaceChildren();const sprite=createAnimatedStudent(state());sprite.element.style.setProperty('--char-scale','.62');brandSymbol.append(sprite.element)}
  const menu=$('teacherAdminMenu');
  if(menu&&!menu.dataset.bound){
   menu.dataset.bound='true';
   menu.addEventListener('click',event=>{if(event.target.closest('button'))menu.open=false});
   for(const id of ['settingsPanel','connectPanel'])$(id).addEventListener('close',()=>{if(!menu.open&&document.body.dataset.learningView==='list')menu.querySelector('summary').focus({preventScroll:true})});
  }
  ensureMissionDialog();
 }

 function syncTeacherHeader(){const header=document.querySelector('.app-head');if(header)document.documentElement.style.setProperty('--teacher-head-height',`${Math.ceil(header.getBoundingClientRect().height)}px`)}

 function ensureMissionDialog(){
  if(document.getElementById('missionDialog'))return;
  const dialog=document.createElement('dialog');dialog.id='missionDialog';dialog.setAttribute('aria-labelledby','missionDialogTitle');
  dialog.innerHTML='<div class="mission-window"><strong class="mission-title" id="missionDialogTitle">⭐ 미션 도전</strong><button class="mission-close" type="button" aria-label="미션 창 닫기">×</button><div class="mission-content"></div></div>';
  document.body.append(dialog);
  dialog.querySelector('.mission-close').onclick=()=>dialog.close();
  dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close()});
 }

 function openMission(day){
  const dialog=document.getElementById('missionDialog'),content=dialog?.querySelector('.mission-content');if(!dialog||!content)return;
  const fromDashboard=document.body.classList.contains('dashboard-home')&&document.body.dataset.learningView==='list';
  dialog.querySelector('.mission-close').setAttribute('aria-label','미션 창 닫기');dialog.dataset.kind='mission';dialog.dataset.origin=fromDashboard?'dashboard':'map';
  const game=fullAdventureView();dialog.dataset.game=String(game);
  if(game)dialog.querySelector('.mission-title').innerHTML='<img src="/assets/rewards/star.png" alt=""> 미션 도전 <img src="/assets/rewards/flag_gold.png" alt="">';
  else dialog.querySelector('.mission-title').textContent='학습 검사';
  const s=state(),status=adventureCheckpointState(s,day),dans=scope(day),examples=[1,2,3].map((n,i)=>`${dans[i%dans.length]} × ${n}`);
  dialog.dataset.status=status;
  content.replaceChildren();
  const dayLabel=document.createElement('span');dayLabel.className='mission-day';dayLabel.textContent=`${day}일차`;
  const heading=document.createElement('h2');heading.textContent=`${dans.join('·')}단 ${day<=8?'순서대로 외우기':'랜덤 외우기'}`;
  const exampleRow=document.createElement('div');exampleRow.className='mission-examples';for(const value of examples){const chip=document.createElement('span');chip.textContent=value;exampleRow.append(chip)}const more=document.createElement('b');more.textContent='…';exampleRow.append(more);
  const host=document.createElement('div');host.className='mission-sprite-host';if(game){const sprite=createAnimatedStudent(s);sprite.setFrame('celebrate',2);host.append(sprite.element)}
  const statusText=document.createElement('p');statusText.className='mission-status';statusText.textContent=status==='locked'?adventureLockLabel(s,day):status==='passed'?'통과 완료 · 다시 검사하거나 기록을 관리할 수 있어요.':'준비되면 검사를 시작하세요!';
  const actions=document.createElement('div');actions.className='mission-actions';
  const startButton=document.createElement('button');startButton.type='button';startButton.className='primary';startButton.disabled=status==='locked';startButton.textContent=status==='locked'?adventureLockLabel(s,day):day<=8?'시작':$('mode').value==='bubble'?'둥둥 선택지 시작':'시작';
  const startFromMission=mode=>{const selectedMode=mode||$('mode').value;dialog.close();if(fromDashboard)switchListView('days');start(day,selectedMode)};
  startButton.onclick=()=>startFromMission($('mode').value);actions.append(startButton);
  const secondary=document.createElement('div');secondary.className='mission-secondary-actions';
  if(day>8&&status!=='locked'){const practice=document.createElement('button');practice.type='button';practice.textContent=document.getElementById('mode').value==='bubble'?'교사 검사':'자기주도';practice.onclick=()=>startFromMission(document.getElementById('mode').value==='bubble'?'oral':'bubble');secondary.append(practice)}
  const record=document.createElement('button'),studentName=data.active,wasPassed=s.passed.includes(day);
  record.type='button';record.textContent=wasPassed?'통과 기록 삭제':'수동 통과 처리';
  if(wasPassed)record.className='danger-action';
  record.onclick=()=>{dialog.close();if(wasPassed)deleteDayPass(s,day,studentName);else manualPass(s,day,studentName,fromDashboard)};secondary.append(record);
  const management=document.createElement('details');management.className='mission-management';
  const managementLabel=document.createElement('summary');managementLabel.innerHTML='교사 관리 <span class="menu-chevron" aria-hidden="true"></span>';
  management.append(managementLabel,secondary);actions.append(management);
  const info=document.createElement('div');info.className='mission-info';
  if(status==='passed'){
   const passedBadge=document.createElement('div');passedBadge.className='mission-passed-badge';
   passedBadge.innerHTML='<img src="/assets/checkpoints/passed.png" alt=""><span>통과 완료</span>';
   info.append(passedBadge);
  }
  const infoHead=document.createElement('div');infoHead.className='mission-info-head';infoHead.append(dayLabel,heading);
  info.append(infoHead,exampleRow);
  content.append(info);if(game)content.append(host);if(status!=='active'&&status!=='unpassed')content.append(statusText);content.append(actions);
  if(!dialog.open)dialog.showModal();startButton.focus({preventScroll:true})
 }

 function openRewards(){
  const dialog=document.getElementById('missionDialog'),content=dialog?.querySelector('.mission-content');if(!dialog||!content)return;
  dialog.querySelector('.mission-close').setAttribute('aria-label','보상 창 닫기');dialog.dataset.kind='rewards';dialog.dataset.game=String(fullAdventureView());
  const s=state();dialog.querySelector('.mission-title').textContent='🏆 나의 보상';content.replaceChildren();
  const title=rewardTitle(s),heading=document.createElement('h2');heading.textContent=`${data.active} 학생의 모험 보상`;
  const titleLine=document.createElement('p');titleLine.className='reward-current-title';titleLine.textContent=title?`현재 칭호 · ${title}`:'현재 칭호 · 1단계를 완주하면 얻을 수 있어요!';
  const rp=rewardProgress(s),r=adventureMapAssets.rewards;
  const nextIdx=rp.findIndex((p,i)=>i<3&&p.done<p.total),goal=document.createElement('p');goal.className='reward-next-goal';
  if(nextIdx===0)goal.textContent=`🎯 다음 목표 · 1단계 동메달까지 ${rp[0].total-rp[0].done}일 남았어요! 깨면 반짝이가 생기고, 마지막엔 머리에 진짜 왕관을 쓸 수 있어요!`;
  else if(nextIdx===1)goal.textContent=`🎯 다음 목표 · 2단계 은메달까지 ${rp[1].total-rp[1].done}일 남았어요! 깨면 은메달과 더 커진 반짝이를 받고, 마지막엔 머리에 진짜 왕관을 쓸 수 있어요!`;
  else if(nextIdx===2)goal.textContent=`🎯 다음 목표 · 3단계 금메달까지 ${rp[2].total-rp[2].done}일 남았어요! 깨면 황금 반짝이가 켜지고, 최종 검사를 통과하면 진짜 왕관을 쓸 수 있어요!`;
  else goal.textContent=rp[3].done?'👑 축하해요! 모든 보상을 모아 황금 왕관과 최고 반짝이를 장착한 [곱셈구구의 왕]이에요!':'🎯 마지막 목표 · 23일 완주 성공! 이제 최종 랜덤 검사를 통과하면 내 캐릭터 머리에 진짜 황금 왕관을 쓸 수 있어요!';
  const previewWrap=document.createElement('div');previewWrap.className='reward-hero-bar';
  const heroHost=document.createElement('span');heroHost.className='avatar-reward-host reward-hero-avatar';heroHost.append(createAnimatedStudent(s).element);appendRewardEffects(heroHost,s);
  const hasAnyFx=rp[0].done===rp[0].total||rp[1].done===rp[1].total||rp[2].done===rp[2].total||Boolean(rp[3].done);
  const fxOn=()=>document.body.dataset.rewardFx!=='off',fxBtn=document.createElement('button');fxBtn.type='button';fxBtn.className='reward-fx-toggle';
  const syncFx=()=>{const on=fxOn();fxBtn.setAttribute('aria-pressed',String(on));fxBtn.textContent=hasAnyFx?(on?'✨ 왕관·반짝이 장착 중 (클릭해 끄기)':'✨ 왕관·반짝이 숨김 (클릭해 켜기)'):(on?'✨ 보상 획득 시 캐릭터 자동 장착 켜짐':'✨ 보상 획득 시 캐릭터 장착 꺼짐')};
  fxBtn.onclick=()=>{const next=fxOn()?'off':'on';document.body.dataset.rewardFx=next;writePreference('gugudan-v30-display-rewardFx',next);syncFx()};syncFx();
  previewWrap.append(heroHost,fxBtn);
  const defs=[
   {main:r.medalBronze,sub:r.flagGreen,name:'1단계 동메달',how:'1단계(1~8일차 순서대로 외우기)를 모두 통과',effect:'[구구단 탐험가] 칭호 · 캐릭터 반짝이 · 2단계 해금'},
   {main:r.medalSilver,sub:r.flagBlue,name:'2단계 은메달',how:'2단계(9~16일차 각 단 랜덤)를 모두 통과',effect:'[구구단 도전자] 칭호 · 반짝이 강화 · 3단계 해금'},
   {main:r.medalGold,sub:r.trophy,name:'3단계 금메달',how:'3단계(17~23일차 누적 랜덤)를 모두 통과',effect:'[구구단 마스터] 칭호 · 황금 반짝이 · 최종 검사 도전'},
   {main:r.crown,sub:r.flagGold,name:'황금 왕관',how:'23일차까지 통과한 뒤 최종 랜덤 검사를 통과',effect:'[곱셈구구의 왕] 칭호 · 캐릭터 머리 위 왕관 착용'}
  ];
  const list=document.createElement('div');list.className='reward-book';
  defs.forEach((d,i)=>{const p=rp[i],done=p.done>=p.total,card=document.createElement('article');card.className='reward-card'+(done?' earned':' locked');
   const icons=document.createElement('div');icons.className='reward-card-icons';const main=document.createElement('img');main.src=d.main;main.alt='';main.className='reward-card-main';const sub=document.createElement('img');sub.src=d.sub;sub.alt='';sub.className='reward-card-sub';icons.append(main,sub);
   const body=document.createElement('div');body.className='reward-card-body';
   const top=document.createElement('div');top.className='reward-card-top';const nm=document.createElement('strong');nm.textContent=d.name;const st=document.createElement('span');st.className='reward-card-state';st.textContent=done?'획득 완료!':(i===3?(s.passed.length>=23?'최종 검사 도전!':'최종 미션'):`${p.done} / ${p.total}`);top.append(nm,st);
   const how=document.createElement('p');how.className='reward-card-how';how.textContent='획득 조건 · '+d.how;const eff=document.createElement('p');eff.className='reward-card-effect';eff.textContent='보상 효과 · '+d.effect;
   const bar=document.createElement('div');bar.className='reward-card-bar';bar.setAttribute('role','progressbar');bar.setAttribute('aria-label',d.name+' 진행률');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(p.total));bar.setAttribute('aria-valuenow',String(p.done));const fill=document.createElement('i');fill.style.width=Math.round(p.done/p.total*100)+'%';bar.append(fill);
   body.append(top,how,eff,bar);card.append(icons,body);list.append(card)});
  const note=document.createElement('p');note.className='mission-status';note.textContent=`23개 미션 중 ${s.passed.length}개를 통과했어요.`;content.append(heading,titleLine,goal,previewWrap,list,note);if(!dialog.open)dialog.showModal()
 }

 const pointMoves=new WeakMap();
 let pendingMove=null;
 async function navigatePoint(point,activate){
  const map=point.closest('.adventure-map');
  if(pendingMove?.point===point){pendingMove.activate ||= activate;return}
  const request={point,activate};
  if(point.dataset.state==='locked')playGameSound('locked');
  else if(Number(point.dataset.day)===Number(map.dataset.arrivedDay))playGameSound('select');
  pendingMove=request;
  if(!activate&&!map.contains(document.activeElement))map.parentElement.focus({preventScroll:true});
  const arrived=await pointMoves.get(point)();
  if(pendingMove!==request)return;
  pendingMove=null;
  if(arrived===false||!map.isConnected||!map.getClientRects().length)return;
  const arrivedPoint=map.querySelector(`.map-point[data-day="${map.dataset.arrivedDay}"]`)||point;
  arrivedPoint.focus({preventScroll:true});
  if(!activate&&map.parentElement.classList.contains('adventure-map-viewport')){
   arrivedPoint.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  if(request.activate&&map.getClientRects().length&&!document.querySelector('dialog[open]')&&!document.body.classList.contains('testing')){
   openMission(Number(point.dataset.day))
  }
 }
 function bindMissionPoints(root=document){
  root.querySelectorAll('.adventure-map .map-point:not([data-mission-bound])').forEach(point=>{
   point.dataset.missionBound='true';
   pointMoves.set(point,point.onclick);
   point.onclick=()=>navigatePoint(point,true)
  })
 }
 // Direction keys follow the drawn route, including bends and the portrait layout.
 const routeDirections={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
 function directionalCheckpoint(points,current,direction){
  const origin=points[current-1]?.getBoundingClientRect();
  if(!origin)return null;
  const [horizontal,vertical]=direction;
  let best=null,bestAlignment=0;
  // Prefer the next day when two adjacent checkpoints lie at a similar angle.
  for(const point of [points[current],points[current-2]]){
   if(!pointMoves.has(point)||point.dataset.state==='locked')continue;
   const target=point.getBoundingClientRect();
   const dx=target.x+target.width/2-origin.x-origin.width/2;
   const dy=target.y+target.height/2-origin.y-origin.height/2;
   const alignment=(dx*horizontal+dy*vertical)/Math.hypot(dx,dy);
   // Ignore tiny sideways offsets on a nearly straight segment.
   if(alignment<(portraitMap.matches?.2:.25))continue;
   if(!best||alignment>bestAlignment+.1){best=point;bestAlignment=alignment}
  }
  return best;
 }
 document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  if(document.body.classList.contains('testing')||document.querySelector('dialog[open]'))return;
  if(event.target.isContentEditable||event.target.closest('input,select,textarea,.game-student-picker[open]'))return;
  const direction=routeDirections[event.key];
  if(!direction&&event.key!=='Enter')return;
  const map=[...document.querySelectorAll('.adventure-map')].find(el=>el.getClientRects().length);
  if(!map)return;
  const points=map.querySelectorAll('.map-point');
  const current=Number(map.dataset.targetDay||map.querySelector('[aria-pressed=true]')?.dataset.day||1);
  if(direction){
   event.preventDefault();
   const point=directionalCheckpoint(points,current,direction);
   if(point)navigatePoint(point,false);
   return
  }
  if(event.target.closest('button,a,summary,[role=button]')&&!event.target.closest('.map-point'))return;
  const point=pendingMove?.point?.closest('.adventure-map')===map?pendingMove.point:(event.target.closest('.map-point')||points[current-1]);
  if(!pointMoves.has(point))return;
  event.preventDefault();
  if(point.dataset.state==='locked')return;
  if(!event.repeat)point.click()
 });

 function buildGameChrome(panel){
  if(!panel||panel.querySelector('.game-hud'))return;
  const s=state(),hud=document.createElement('div');hud.className='game-hud';
  hud.innerHTML=`<button type="button" data-game-home aria-label="학습 목록으로 돌아가기">⌂</button><strong class="game-title">구구단 원정대</strong><button type="button" data-game-settings aria-label="모험 맵 설정 열기">⚙︎</button><div class="game-player-row"><details class="game-student-picker"><summary aria-label="학생 선택"><span class="game-student-name">${escapeHTML(data.active)}</span><span aria-hidden="true" class="game-student-arrow menu-chevron"></span></summary><div class="game-student-options" role="group" aria-label="학생 목록"></div></details><span class="game-stars" aria-label="통과 미션 수"><img src="/assets/rewards/star.png" alt="">${s.passed.length}</span></div>`;
  const title=rewardTitle(s);if(title){const label=document.createElement('span');label.className='game-reward-title';label.textContent=title;hud.querySelector('.game-student-name').append(label)}
  const dock=document.createElement('nav');dock.className='game-dock';dock.setAttribute('aria-label','모험 맵 메뉴');dock.innerHTML='<button type="button" data-game-list>📖<span>학습 목록</span></button><button type="button" class="primary" data-game-challenge>▶<span>도전하기</span></button><button type="button" data-game-rewards><img src="/assets/rewards/trophy.png" alt=""><span>보상</span></button>';
  const picker=hud.querySelector('.game-student-picker');
  if(outfitBundle(s))picker.querySelector('summary').prepend(createAnimatedStudent(s).element);
  const options=picker.querySelector('.game-student-options');
  addPopupClose(picker,options,'학생 목록');
  for(const [name,record] of Object.entries(data.students)){
   const button=document.createElement('button');button.type='button';
   button.setAttribute('aria-current',String(name===data.active));
   const label=document.createElement('span');label.textContent=name;
   if(outfitBundle(record))button.append(createAnimatedStudent(record).element);
   button.append(label);
   button.onclick=()=>{
    picker.open=false;
    const student=document.getElementById('student');
    if(student.value!==name){student.value=name;student.dispatchEvent(new Event('change',{bubbles:true}))}
    else picker.querySelector('summary').focus({preventScroll:true});
   };
   options.append(button);
  }
  panel.append(hud,dock);
  hud.querySelector('[data-game-home]').onclick=()=>switchListView('days');
  hud.querySelector('[data-game-settings]').onclick=()=>document.getElementById('settingsShortcut')?.click();
  dock.querySelector('[data-game-list]').onclick=()=>switchListView('days');
  dock.querySelector('[data-game-challenge]').onclick=()=>{
   const selectedDay=Number(panel.querySelector('.map-detail')?.dataset.day)||nextDay(state());
   const point=panel.querySelector(`.map-point[data-day="${selectedDay}"]`);
   if(point)navigatePoint(point,true);
  };
  dock.querySelector('[data-game-rewards]').onclick=openRewards;
  requestAnimationFrame(()=>centerActiveCheckpoint(panel))
 }
 document.addEventListener('pointerdown',event=>{
  document.querySelectorAll('.game-student-picker[open]').forEach(picker=>{
   if(!picker.contains(event.target))picker.open=false;
  });
 });
 document.addEventListener('keydown',event=>{
  const picker=document.querySelector('.game-student-picker[open]');
  if(picker&&event.key==='Escape'){
   event.preventDefault();event.stopImmediatePropagation();picker.open=false;picker.querySelector('summary').focus({preventScroll:true});
  }
 },true);
 function centerActiveCheckpoint(panel){
  const viewport=panel.querySelector('.adventure-map-viewport'),point=panel.querySelector('.map-point.active,.map-point[aria-pressed="true"]');if(!viewport||!point)return;
  viewport.scrollLeft=Math.max(0,point.offsetLeft-viewport.clientWidth/2);viewport.scrollTop=Math.max(0,point.offsetTop-viewport.clientHeight/2)
 }

 function selectManagedStudent(name){
  if(data.active===name)return;
  const student=$('student');student.value=name;student.dispatchEvent(new Event('change',{bubbles:true}));
 }
 function renderStudentManagement(){
  if(document.body.dataset.view!=='students'||document.body.dataset.learningView!=='list')return;
  ensureShell();
  const list=$('managedStudents'),students=Object.entries(data.students);
  $('managedStudentCount').textContent=`전체 ${students.length}명`;
  list.replaceChildren();
  for(const [name,record] of students){
   const row=document.createElement('article');row.className='managed-student';
   const select=document.createElement('button');select.type='button';select.className='managed-student-select';select.setAttribute('aria-current',String(name===data.active));
   const avatar=document.createElement('span');avatar.className='managed-avatar';avatar.append(createAnimatedStudent(record).element);
   const info=document.createElement('span');info.className='managed-student-info';
   const studentName=document.createElement('strong');studentName.textContent=name;
   const details=document.createElement('small');details.textContent=`${studentCharacter(record)==='girl'?'여학생':'남학생'} · ${outfitDefinitions.get(studentOutfit(record)).name}`;
   const progress=document.createElement('small');progress.textContent=`${record.passed.length}/23 통과 · 오답 ${Object.keys(record.wrong).length}개`;
   info.append(studentName,details,progress);select.append(avatar,info);
   select.onclick=()=>{selectManagedStudent(name);list.querySelector('[aria-current="true"]')?.focus({preventScroll:true})};
   const actions=document.createElement('div');actions.className='managed-student-actions';
   const edit=document.createElement('details');edit.className='teacher-popover managed-student-edit';
   edit.innerHTML='<summary>학생 편집 <span class="menu-chevron" aria-hidden="true"></span></summary><div class="teacher-popover-items"><button type="button" data-student-rename>이름 변경</button><button type="button" data-student-outfit>캐릭터·의상</button><button type="button" class="danger-action" data-student-delete>학생 삭제</button></div>';
   edit.querySelector('summary').setAttribute('aria-label',name+' 학생 편집');
   addPopupClose(edit,edit.querySelector('.teacher-popover-items'),'학생 편집');
   edit.querySelector('[data-student-rename]').onclick=()=>{edit.open=false;renameStudent(name)};
   edit.querySelector('[data-student-outfit]').onclick=()=>{edit.open=false;selectManagedStudent(name);openOutfitSettings()};
   edit.querySelector('[data-student-delete]').onclick=()=>{edit.open=false;deleteStudent(name)};
   const records=document.createElement('button');records.type='button';records.textContent='기록 관리';records.setAttribute('aria-label',name+' 기록 관리');
   records.onclick=()=>{selectManagedStudent(name);$('settingsShortcut').click();$('recordTools').scrollIntoView({block:'start'})};
   actions.append(edit,records);row.append(select,actions);list.append(row);
  }
 }
 function renderDashboard(){
  ensureShell();const root=document.getElementById('teacherDashboard');if(!root)return;if(mobileDisplay.matches){root.replaceChildren();return}const s=state(),students=Object.entries(data.students),active=nextDay(s),percent=Math.round(s.passed.length/23*100);
  root.innerHTML=`<div class="dashboard-heading"><h2>학습 현황</h2></div><div class="dashboard-grid"><section class="dashboard-map-card dashboard-card"><div class="dashboard-card-head"><h3>모험 맵</h3><button type="button" class="primary" data-dashboard-map>모험 맵 열기</button></div></section><div class="dashboard-side"><section class="dashboard-card"><div class="dashboard-card-head"><h3>학생 선택</h3><span>${students.length}명</span></div><div class="dashboard-students"></div></section><section class="dashboard-card dashboard-profile-card"></section></div></div><div class="dashboard-stats"></div><div class="dashboard-bottom"><section class="dashboard-card dashboard-records"><div class="dashboard-card-head"><h3>최근 통과 기록</h3><details class="teacher-popover dashboard-record-menu"><summary>기록 관리 <span class="menu-chevron" aria-hidden="true"></span></summary><div class="teacher-popover-items"><button type="button" data-dashboard-pass>수동 통과 처리</button><button type="button" class="danger-action" data-dashboard-delete>통과 기록 삭제</button></div></details></div><div class="dashboard-record-list"></div></section></div>`;
  const mapCard=root.querySelector('.dashboard-map-card'),preview=buildAdventureMapV36(s);preview.classList.add('dashboard-preview');mapCard.append(preview);bindMissionPoints(mapCard);
  const list=root.querySelector('.dashboard-students');for(const [name,record] of students){const button=document.createElement('button');button.type='button';button.className='dashboard-student';button.setAttribute('aria-current',String(name===data.active));button.innerHTML=`<span class="dashboard-avatar" aria-hidden="true"></span><span class="dashboard-student-copy"><strong>${escapeHTML(name)}</strong></span><span>${record.passed.length}/23</span>`;button.onclick=()=>{document.getElementById('student').value=name;document.getElementById('student').dispatchEvent(new Event('change',{bubbles:true}))};button.querySelector('.dashboard-avatar').append(createAnimatedStudent(record).element);list.append(button)}
  root.querySelector('.dashboard-profile-card').innerHTML=`<div class="dashboard-profile"><span class="dashboard-avatar" aria-hidden="true"></span><div class="dashboard-profile-count">${s.passed.length}<small> / 23일 통과</small></div><div class="bar"><i style="width:${percent}%"></i></div><p class="dashboard-completion">${percent}% 완료</p></div>`;
  root.querySelector('.dashboard-profile-card .dashboard-avatar').append(createAnimatedStudent(s).element);
  const stats=root.querySelector('.dashboard-stats'),activeCount=s.passed.length<23?1:0,remainingCount=Math.max(0,23-s.passed.length-activeCount);for(const [cls,label,value] of [['success','통과',`${s.passed.length}개`],['accent','도전 중',`${activeCount}개`],['','남은 일차',`${remainingCount}개`]]){const card=document.createElement('div');card.className=`dashboard-stat ${cls}`;card.innerHTML=`<span>${label}</span><strong>${value}</strong>`;stats.append(card)}
  const records=root.querySelector('.dashboard-record-list');for(const day of [...s.passed].sort((a,b)=>b-a).slice(0,4)){const row=document.createElement('div');row.className='dashboard-record-row';row.innerHTML=`<strong>${day}일차</strong><span>${scope(day).join('·')}단</span><span>통과</span>`;records.append(row)}if(!s.passed.length){const empty=document.createElement('p');empty.className='dashboard-empty';empty.textContent='아직 통과 기록이 없습니다.';records.append(empty)}
  root.querySelector('[data-dashboard-map]').onclick=enterAdventure;
  const recordMenu=root.querySelector('.dashboard-record-menu');
  addPopupClose(recordMenu,recordMenu.querySelector('.teacher-popover-items'),'기록 관리');
  root.querySelector('[data-dashboard-pass]').onclick=()=>{recordMenu.open=false;openMission(active)};root.querySelector('[data-dashboard-delete]').onclick=()=>{recordMenu.open=false;openMission(s.passed.length?Math.max(...s.passed):active)};
  const card=document.querySelector('.teacher-class-card strong');if(card)card.textContent=`2학년 학급 (${students.length}명)`
 }

 function enhanceCurrentMap(){
  const panel=[...document.querySelectorAll('#home>.adventure-panel')].at(-1);if(!panel)return;bindMissionPoints(panel);buildGameChrome(panel)
 }

 // Keep floating menus attached to their trigger even near a viewport edge.
 function positionTeacherMenu(menu){
  if(menu.id==='teacherAdminMenu')return;
  const trigger=menu.querySelector('summary'),items=menu.querySelector('.teacher-popover-items');
  items.classList.remove('viewport-popover');
  if(getComputedStyle(items).position==='static')return;
  const anchor=trigger.getBoundingClientRect(),viewport=window.visualViewport;
  const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
  const right=left+(viewport?.width||document.documentElement.clientWidth);
  const bottom=top+(viewport?.height||window.innerHeight);
  const margin=16,gap=8;
  if(!anchor.width||anchor.bottom<top||anchor.top>bottom){menu.open=false;return}
  // Absolute panels inside narrow flex/grid triggers can shrink to a sliver.
  // Measure at an explicit viewport-bounded width before calculating the anchor.
  const width=Math.max(0,Math.min(menu.id==='examTimeMenu'?288:272,right-left-2*margin));
  items.style.setProperty('--popover-width',`${width}px`);
  items.style.setProperty('--popover-left',`${left+margin}px`);
  items.style.setProperty('--popover-top',`${top+margin}px`);
  items.style.setProperty('--popover-height',`${Math.max(0,bottom-top-2*margin)}px`);
  items.classList.add('viewport-popover');
  const naturalHeight=items.scrollHeight+2;
  const below=bottom-anchor.bottom-gap-margin,above=anchor.top-top-gap-margin;
  const opensAbove=naturalHeight>below&&above>below;
  const available=Math.max(0,opensAbove?above:below);
  const height=Math.min(naturalHeight,available);
  const x=Math.max(left+margin,Math.min(anchor.right-width,right-margin-width));
  const y=opensAbove?anchor.top-gap-height:anchor.bottom+gap;
  items.style.setProperty('--popover-left',`${x}px`);
  items.style.setProperty('--popover-top',`${y}px`);
  items.style.setProperty('--popover-width',`${width}px`);
  items.style.setProperty('--popover-height',`${available}px`);
  items.classList.add('viewport-popover');
 }
 // A downward swipe from a popup heading dismisses it without committing a form.
 let popupDrag=null;
 const swipeClosings=new WeakMap();
 function clearSwipeOffset(surface){
  const timer=swipeClosings.get(surface);
  if(timer===undefined)return;
  clearTimeout(timer);swipeClosings.delete(surface);surface.style.removeProperty('translate');
 }
 const popupHeadings='.popup-heading,.settings-heading,.connect-heading,.outfit-heading,.confirmation-heading,.mission-title';
 document.addEventListener('pointerdown',event=>{
  if(event.pointerType!=='touch'||!event.isPrimary||event.target.closest('button,input,select,a'))return;
  const heading=event.target.closest(popupHeadings),owner=heading?.closest('dialog[open],details[open]');
  if(!owner)return;
  const surface=owner.matches('dialog')?owner:owner.querySelector('.teacher-popover-items,.game-student-options');
  if(!surface)return;
  clearSwipeOffset(surface);
  surface.getAnimations().filter(animation=>animation.id==='popup-swipe-return').forEach(animation=>animation.cancel());
  popupDrag={owner,surface,heading,id:event.pointerId,x:event.clientX,y:event.clientY,start:performance.now(),distance:0,active:false};
  heading.setPointerCapture(event.pointerId);
 });
 document.addEventListener('pointermove',event=>{
  const drag=popupDrag;if(!drag||event.pointerId!==drag.id)return;
  const dy=event.clientY-drag.y,dx=event.clientX-drag.x;
  if(!drag.active){if(dy<10||dy<Math.abs(dx))return;drag.active=true}
  drag.distance=Math.max(0,dy);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)drag.surface.style.translate=`0 ${drag.distance}px`;
 });
 function finishPopupSwipe(event,cancelled=false){
  const drag=popupDrag;if(!drag||event.pointerId!==drag.id)return;
  popupDrag=null;
  if(!drag.active){drag.surface.style.removeProperty('translate');return}
  const elapsed=Math.max(1,performance.now()-drag.start);
  if(!cancelled&&drag.owner.open&&(drag.distance>=64||(drag.distance>=32&&drag.distance/elapsed>.5))){
   if(drag.surface.style.translate)swipeClosings.set(drag.surface,setTimeout(()=>clearSwipeOffset(drag.surface),180));
   if(drag.owner.matches('dialog'))drag.owner.close('cancel');
   else{drag.owner.open=false;drag.owner.querySelector('summary')?.focus({preventScroll:true})}
   return;
  }
  drag.surface.style.removeProperty('translate');
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const animation=drag.surface.animate([{translate:`0 ${drag.distance}px`},{translate:'0 0'}],{duration:160,easing:'ease-out'});
   animation.id='popup-swipe-return';
  }
 }
 document.addEventListener('pointerup',event=>finishPopupSwipe(event));
 document.addEventListener('pointercancel',event=>finishPopupSwipe(event,true));
 document.addEventListener('toggle',event=>{
  const menu=event.target;
  if(menu.open&&menu.matches?.('dialog,.teacher-popover,.game-student-picker')){
   const surface=menu.matches('dialog')?menu:menu.querySelector('.teacher-popover-items,.game-student-options');
   if(surface)clearSwipeOffset(surface);
  }
  if(menu.matches?.('.teacher-popover')&&menu.open)positionTeacherMenu(menu);
 },true);
 document.addEventListener('scroll',event=>{
  for(const menu of document.querySelectorAll('.teacher-popover[open]')){
   if(!menu.contains(event.target))positionTeacherMenu(menu);
  }
 },true);
 function updateOpenTeacherMenus(){document.querySelectorAll('.teacher-popover[open]').forEach(positionTeacherMenu)}
 window.addEventListener('resize',updateOpenTeacherMenus);
 window.visualViewport?.addEventListener('resize',updateOpenTeacherMenus);
 window.visualViewport?.addEventListener('scroll',updateOpenTeacherMenus);
 document.addEventListener('click',event=>{for(const menu of document.querySelectorAll('.teacher-popover[open]'))if(!menu.contains(event.target))menu.open=false});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!document.querySelector('dialog[open]')){const menu=document.querySelector('.teacher-popover[open]');if(menu){menu.open=false;menu.querySelector('summary').focus({preventScroll:true});event.preventDefault()}}});
 addPopupClose($('examTimeMenu'),$('examTimeMenu').querySelector('.teacher-popover-items'),'시간 설정');
 ensureShell();
 document.body.classList.toggle('dashboard-home',dashboardMode);
 if(!dashboardMode&&document.body.dataset.learningView==='list')document.querySelector(`.view-tabs button[data-view="${savedTeacherView==='home'?'days':savedTeacherView}"]`)?.click();
 renderDashboard();renderStudentManagement();enhanceCurrentMap();updateTeacherNav(dashboardMode?'home':document.body.dataset.view);syncTeacherHeader();
 document.getElementById('mapEnabled').addEventListener('change',()=>{
  dashboardMode=false;document.body.classList.remove('dashboard-home');
  writePreference(teacherViewPreference,'days');updateTeacherNav('days');scheduleAdventureAdvance();
 });
 document.querySelector('.view-tabs').addEventListener('click',event=>{
  const button=event.target.closest('button[data-view]');if(!button||document.body.dataset.learningView==='map')return;
  dashboardMode=false;document.body.classList.remove('dashboard-home');
  if(learningViews.includes(button.dataset.view)){lastLearningTab=button.dataset.view;writePreference(learningTabPreference,lastLearningTab)}
  writePreference(teacherViewPreference,button.dataset.view);
  updateTeacherNav(button.dataset.view);renderStudentManagement();
 });
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(syncTeacherHeader).observe(document.querySelector('.app-head'));window.addEventListener('resize',syncTeacherHeader);
 const baseRender=render;render=function(){baseRender();renderDashboard();renderStudentManagement();enhanceCurrentMap()};
 mobileDisplay.addEventListener('change',()=>{document.querySelector('.page-intro h2').textContent=mobileDisplay.matches&&document.body.dataset.view==='days'?'학습 목록':'학습 관리';renderDashboard()});
 document.addEventListener('keydown',event=>{const dialog=document.getElementById('missionDialog');if(event.key==='Escape'&&dialog?.open){event.preventDefault();event.stopImmediatePropagation();dialog.close()}},{capture:true});
})();


// Report the running build and protect unsaved work when a new build is available.
const runtimeInfo=document.createElement('p');runtimeInfo.className='muted';runtimeInfo.id='runtimeVersion';
$('settingsPanel').querySelector('.settings-body').append(runtimeInfo);
const healthInfo=document.createElement('p');healthInfo.className='muted';healthInfo.id='learningUIHealth';healthInfo.setAttribute('role','status');
$('settingsPanel').querySelector('.settings-body').append(healthInfo);
const updateNotice=document.createElement('aside');updateNotice.className='app-update-notice';updateNotice.hidden=true;
updateNotice.innerHTML = `
  <div class="update-notice-header">
    <span class="update-icon">🎁</span>
    <span class="update-title">새 버전이 출시되었습니다</span>
  </div>
  <div class="update-version-badge">v1.0.25 → v1.0.26</div>
  <div class="update-desc">
    시간 설정 드롭다운 중복 표시 오류가 수정되었습니다.<br>
    (랜덤 제한 시간, 자기주도 제한 시간 중복 문제 해결)<br>
    지금 업데이트할까요?
  </div>
  <div class="update-actions">
    <button type="button" class="btn-later" onclick="this.closest('.app-update-notice').hidden=true">나중에</button>
    <button type="button" class="btn-now">지금 업데이트</button>
  </div>
`;
document.body.append(updateNotice);
let loadedWebVersion=null,checkingVersion=false;
async function checkWebVersion(){
 if(cloudMode||checkingVersion||document.hidden)return;
 checkingVersion=true;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),3000);
 try{
  const response=await apiFetch('/api/version',{cache:'no-store',signal:controller.signal});
  if(!response.ok)throw Error();
  const info=await response.json();if(!/^[a-f0-9]{64}$/.test(info.version))throw Error();
  if(!loadedWebVersion)loadedWebVersion=info.version;
  runtimeInfo.textContent=`화면 버전 ${loadedWebVersion.slice(0,12)} · 서버 버전 ${info.version.slice(0,12)}`;
  updateNotice.hidden=loadedWebVersion===info.version;
 }catch{runtimeInfo.textContent=loadedWebVersion?`화면 버전 ${loadedWebVersion.slice(0,12)} · 서버 버전 확인 대기`:'서버 버전 확인 대기'}
 finally{clearTimeout(timeout);checkingVersion=false}
}
const nowBtn = updateNotice.querySelector('.btn-now');
nowBtn.onclick = async () => {
 if(run||document.querySelector('dialog[open]')){updateNotice.querySelector('.update-desc').textContent='검사와 열려 있는 창을 마친 후 새 버전을 열어 주세요.';return}
 enqueueLocalChanges();
 if(queue.length)await flushQueue();
 if(!diskReady||queue.length||flushingQueue||JSON.stringify(data)!==lastQueued){updateNotice.querySelector('.update-desc').textContent='기록 저장을 완료한 후 새 버전을 열 수 있습니다.';return}
 location.reload();
};
function checkLearningUI(){
 const checks=[['학습 항목',document.querySelectorAll('#home .day-tile').length,23],['오답 기록표',document.querySelectorAll('#home .matrix-grid [data-a][data-b]').length,72],['모험 맵 지점',document.querySelectorAll('#home .adventure-map .map-point').length,23]];
 const failures=checks.filter(([,actual,expected])=>actual!==expected);
 healthInfo.textContent=failures.length?'화면 확인 필요 · '+failures.map(([name])=>name).join(', '):'학습 화면 확인 완료';
 healthInfo.dataset.state=failures.length?'error':'ok';
}
new MutationObserver(checkLearningUI).observe($('home'),{childList:true});
checkLearningUI();
if(cloudMode)runtimeInfo.textContent='클라우드 모드';
else{checkWebVersion();setInterval(checkWebVersion,30000);window.addEventListener('focus',checkWebVersion);document.addEventListener('visibilitychange',checkWebVersion)}

// 모바일 하단 내비게이션 바 스크롤 자동 숨김/표시
(() => {
  const nav = document.querySelector('.view-tabs');
  const scroller = document.querySelector('main');
  if (!nav || !scroller) return;

  let lastTop = scroller.scrollTop;
  let ticking = false;

  const updateNavVisibility = () => {
    ticking = false;
    const currentTop = scroller.scrollTop;
    const delta = currentTop - lastTop;

    // 최상단 근처이거나 모바일이 아닌 경우 항상 표시
    if (currentTop <= 24 || window.innerWidth > 760) {
      nav.classList.remove('is-scroll-hidden');
      lastTop = Math.max(0, currentTop);
      return;
    }

    // 아래로 10px 이상 스크롤 시 숨김, 위로 8px 이상 스크롤 시 다시 표시
    if (delta > 10) {
      nav.classList.add('is-scroll-hidden');
      lastTop = currentTop;
    } else if (delta < -8) {
      nav.classList.remove('is-scroll-hidden');
      lastTop = currentTop;
    }
  };

  scroller.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(updateNavVisibility);
    }
  }, { passive: true });

  // 탭 전환 시 다시 보이게 초기화
  nav.addEventListener('click', () => {
    nav.classList.remove('is-scroll-hidden');
    lastTop = scroller.scrollTop;
  });
})();

// ===== V12: 웹 버전 ESC 키로 열린 창/팝업/메뉴 최상단부터 순차 닫기 =====
(() => {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;

    // 1. 커스텀 셀렉트 드롭다운이 열려 있으면 select-popover.js가 먼저 닫도록 양보
    if (document.querySelector('.select-popover-trigger[aria-expanded="true"]')) return;

    // 2. 오답 체크리스트 팝업(.matrix-cell-popup) 닫기
    const matrixPopup = document.querySelector('.matrix-cell-popup');
    if (matrixPopup) {
      event.preventDefault();
      event.stopImmediatePropagation();
      matrixPopup.remove();
      return;
    }

    // 3. 열려 있는 <dialog> (설정, 기기 연결, 미션, 의상, 수동 통과, 확인창 등) 최상단 닫기
    const openDialogs = [...document.querySelectorAll('dialog[open]')];
    if (openDialogs.length) {
      const topDialog = openDialogs[openDialogs.length - 1];
      // 다이얼로그 내부에 열린 드롭다운 메뉴가 있으면 먼저 닫기
      const innerMenu = topDialog.querySelector('details[open]:is(.teacher-popover, .mission-management, .game-student-picker)');
      event.preventDefault();
      event.stopImmediatePropagation();
      if (innerMenu) {
        innerMenu.open = false;
        innerMenu.querySelector('summary')?.focus({ preventScroll: true });
      } else {
        topDialog.close('cancel');
      }
      return;
    }

    // 4. 일반 화면에 열린 팝오버/드롭다운 메뉴 닫기
    const openMenus = [...document.querySelectorAll('details[open]:is(.game-student-picker, .teacher-popover, .mission-management)')];
    if (openMenus.length) {
      const topMenu = openMenus[openMenus.length - 1];
      event.preventDefault();
      event.stopImmediatePropagation();
      topMenu.open = false;
      topMenu.querySelector('summary')?.focus({ preventScroll: true });
      return;
    }

    // 5. 검사 준비/결과 창(#result)이 열려 있으면 닫기
    const resultPanel = document.getElementById('result');
    if (resultPanel && !resultPanel.hidden && !document.body.classList.contains('testing')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      resultPanel.hidden = true;
    }
  }, { capture: true });
})();

// ===== V16: 모험 맵 레트로 8비트 카운트다운 이미지 프리로드 =====
(() => {
  ['/assets/countdown/countdown_3.png', '/assets/countdown/countdown_2.png', '/assets/countdown/countdown_1.png', '/assets/countdown/countdown_start.png'].forEach((src) => {
    const img = new Image();
    img.src = src;
  });
})();

// === Adventure Map BGM Controller ===
window.__gugudanBgm = window.__gugudanBgm || new Audio('/assets/sounds/adventure_bgm.mp3');
function pauseAdventureBgm(){
  const bgm = window.__gugudanBgm;
  if(!bgm) return;
  try{ bgm.pause(); }catch{}
}
function shouldPlayAdventureBgm(){
  if(typeof soundPrefs !== 'undefined' && (!soundPrefs.enabled || soundPrefs.volume === 0)) return false;
  if(document.body.classList.contains('testing')) return false;
  const resultVisible = Array.from(document.querySelectorAll('button,div,section')).some(el => {
    const txt = (el.textContent || '').trim();
    if(!txt.includes('검사 통과')) return false;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
  });
  if(resultVisible) return false;
  return document.body.dataset.learningView === 'map' && (typeof dashboardGameOrigin === 'undefined' || !dashboardGameOrigin);
}
function syncAdventureBgm(){
  const bgm = window.__gugudanBgm || (window.__gugudanBgm = new Audio('/assets/sounds/adventure_bgm.mp3'));
  if(!bgm) return;
  if(!shouldPlayAdventureBgm()){
    try{ bgm.pause(); }catch{}
    return;
  }
  try{
    bgm.loop = true;
    bgm.muted = false;
    const vol = (typeof soundPrefs !== 'undefined' && Number.isFinite(soundPrefs.volume)) ? soundPrefs.volume : 0.45;
    bgm.volume = vol > 0 ? vol : 0.45;
    if(bgm.paused) bgm.play().catch(()=>{});
  }catch{}
}

const mapBgm = window.__gugudanBgm;
mapBgm.loop = true;
mapBgm.preload = 'auto';

// === Settings BGM Slider Patch ===
const BGM_VOL_KEY = 'gugudan-v36-bgm-volume';
let bgmVolume = 0.5;
try {
  const savedBgm = Number(localStorage.getItem(BGM_VOL_KEY) ?? 0.5);
  if (Number.isFinite(savedBgm)) bgmVolume = Math.max(0, Math.min(1, savedBgm));
} catch {}

function syncMapBgm() {
  const isMapHome =
    document.body.dataset.learningView === 'map' &&
    document.body.dataset.view === 'days' &&
    !document.body.classList.contains('testing') &&
    document.getElementById('test')?.hidden !== false &&
    document.getElementById('result')?.hidden !== false &&
    !document.hidden;

  if (!isMapHome) {
    mapBgm.pause();
    return;
  }

  const soundEnabled = typeof le === 'object' ? le.enabled !== false : true;
  const soundVolume = typeof le === 'object' && Number.isFinite(le.volume) ? le.volume : 0.45;
  mapBgm.muted = !soundEnabled;
  mapBgm.volume = Math.min(1, Math.max(0, typeof bgmVolume === 'number' ? bgmVolume : soundVolume * 0.6));
  mapBgm.play().catch(() => {});
}

new MutationObserver(syncMapBgm).observe(document.body, {
  attributes: true,
  attributeFilter: ['data-learning-view', 'data-view', 'class'],
});
for (const id of ['test', 'result']) {
  const el = document.getElementById(id);
  el && new MutationObserver(syncMapBgm).observe(el, { attributes: true, attributeFilter: ['hidden'] });
}
document.addEventListener('visibilitychange', syncMapBgm);
window.addEventListener('focus', syncMapBgm);
document.addEventListener('pointerdown', syncMapBgm, { passive: true });
syncMapBgm();

(() => {
  const displayTools = document.getElementById('displayTools');
  if (!displayTools) return;

  // 기존 효과음 라벨 텍스트를 '효과음 음량'으로 보정
  const soundInput = document.getElementById('soundVolume');
  const soundLabel = soundInput?.closest('label');
  if (soundLabel && soundLabel.firstChild?.nodeType === Node.TEXT_NODE) {
    soundLabel.firstChild.textContent = '효과음 음량';
  }

  if (!document.getElementById('bgmVolume')) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<label>배경음악<input id="bgmVolume" type="range" min="0" max="100" step="5"></label>';
    displayTools.append(row);
  }

  const bgmInput = document.getElementById('bgmVolume');
  bgmInput.value = String(Math.round(bgmVolume * 100));

  const applyBgmVolume = () => {
    bgmVolume = Math.max(0, Math.min(1, Number(bgmInput.value) / 100));
    try { localStorage.setItem(BGM_VOL_KEY, String(bgmVolume)); } catch {}
    if (typeof mapBgm !== 'undefined' && mapBgm) {
      mapBgm.volume = bgmVolume;
    }
    if (typeof syncMapBgm === 'function') syncMapBgm();
  };

  bgmInput.addEventListener('input', applyBgmVolume);
  bgmInput.addEventListener('change', applyBgmVolume);

  // 기존 syncMapBgm이 le.volume * 0.6을 쓰더라도 bgmVolume이 우선 적용되도록 보완
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      try { localStorage.setItem(BGM_VOL_KEY, String(bgmVolume)); } catch {}
    });
  }
})();
/* === Adventure BGM Loop (Map View Only) === */
(() => {
  const bgm = window.__gugudanBgm || new Audio('/assets/sounds/adventure_bgm.mp3');
  window.__gugudanBgm = bgm;
  if (typeof mapBgm !== 'undefined' && mapBgm && mapBgm !== bgm) {
    try { mapBgm.pause(); mapBgm.currentTime = 0; } catch {}
  }
  bgm.loop = true;
  bgm.preload = 'auto';

  let unlocked = false;
  const isMapActive = () =>
    document.body?.dataset.learningView === 'map' &&
    !document.body?.classList.contains('testing') &&
    document.visibilityState !== 'hidden';

  const syncBgm = (allowPlay = false) => {
    const vol = (typeof soundPrefs === 'object' && Number.isFinite(soundPrefs.volume)) ? soundPrefs.volume : 0.45;
    const enabled = (typeof soundPrefs === 'object') ? Boolean(soundPrefs.enabled) : true;
    bgm.volume = Math.max(0, Math.min(1, vol * 0.45));

    if (!isMapActive() || !enabled || bgm.volume === 0) {
      if (!bgm.paused) bgm.pause();
      return;
    }
    if ((allowPlay || unlocked) && bgm.paused) {
      bgm.play().then(() => { unlocked = true; }).catch(() => {});
    }
  };

  if (!window.__gugudanBgmBound) {
    window.__gugudanBgmBound = true;
    const onInteract = () => {
      unlocked = true;
      syncBgm(true);
    };
    document.addEventListener('pointerdown', onInteract, { passive: true });
    document.addEventListener('keydown', onInteract, { passive: true });
    document.addEventListener('visibilitychange', () => syncBgm(false));

    const observer = new MutationObserver(() => syncBgm(false));
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-learning-view', 'class'],
    });

    const soundEnabledEl = document.getElementById('soundEnabled');
    const soundVolumeEl = document.getElementById('soundVolume');
    soundEnabledEl?.addEventListener('change', () => setTimeout(() => syncBgm(true), 0));
    soundVolumeEl?.addEventListener('input', () => setTimeout(() => syncBgm(false), 0));
    soundVolumeEl?.addEventListener('change', () => setTimeout(() => syncBgm(true), 0));
  }

  syncBgm(false);
})();

new MutationObserver(()=>syncAdventureBgm()).observe(document.body,{attributes:true,attributeFilter:['data-learning-view','class'],childList:true,subtree:true});
document.addEventListener('click',(e)=>{
  const btn = e.target && e.target.closest ? e.target.closest('button') : null;
  if(btn && btn.textContent && btn.textContent.includes('검사 통과')) pauseAdventureBgm();
  if(btn && btn.textContent && btn.textContent.includes('모험 맵으로')) setTimeout(()=>syncAdventureBgm(), 50);
},{capture:true});

window.addEventListener('DOMContentLoaded', ()=>setTimeout(()=>syncAdventureBgm(), 120), {once:true});
['pointerdown','keydown'].forEach(ev=>{
  document.addEventListener(ev, ()=>{ if(typeof shouldPlayAdventureBgm==='function' && shouldPlayAdventureBgm()) syncAdventureBgm(); }, {passive:true});
});
setInterval(()=>{ if(typeof syncAdventureBgm==='function') syncAdventureBgm(); }, 1500);

// === GUGUDAN_BGM_MAP_AUTOSYNC ===
(function () {
  const BGM_CANDIDATES = ['./assets/sounds/adventure_bgm.mp3', '/assets/sounds/adventure_bgm.mp3'];
  let candidateIdx = 0;

  function ensureBgmAudio() {
    let bgm = window.__gugudanBgm;
    if (!bgm) {
      bgm = new Audio(BGM_CANDIDATES[candidateIdx]);
      bgm.preload = 'auto';
      bgm.loop = true;
      bgm.addEventListener('error', () => {
        if (candidateIdx + 1 < BGM_CANDIDATES.length) {
          candidateIdx += 1;
          bgm.src = BGM_CANDIDATES[candidateIdx];
          bgm.load();
        }
      });
      window.__gugudanBgm = bgm;
    }
    return bgm;
  }

  function isMapActive() {
    const viewEl = document.querySelector('[data-learning-view]');
    if (viewEl) {
      const v = (viewEl.getAttribute('data-learning-view') || '').toLowerCase();
      if (v.includes('result') || v.includes('exam') || v.includes('pass')) return false;
      if (v === 'map' || v.includes('adventure')) return true;
    }
    if (typeof shouldPlayAdventureBgm === 'function') {
      try { return Boolean(shouldPlayAdventureBgm()); } catch {}
    }
    return true;
  }

  function getTargetVolume() {
    if (typeof soundPrefs !== 'undefined' && soundPrefs) {
      if (soundPrefs.enabled === false) return 0;
      if (typeof soundPrefs.volume === 'number' && Number.isFinite(soundPrefs.volume)) {
        return Math.max(0, Math.min(1, soundPrefs.volume));
      }
    }
    return 0.45;
  }

  const origSync = typeof window.syncAdventureBgm === 'function' ? window.syncAdventureBgm : null;

  window.syncAdventureBgm = function patchedSyncAdventureBgm() {
    const bgm = ensureBgmAudio();
    const vol = getTargetVolume();
    if (!isMapActive() || vol <= 0) {
      try { bgm.pause(); } catch {}
      return;
    }
    try {
      bgm.loop = true;
      bgm.muted = false;
      bgm.volume = vol;
      if (bgm.paused) {
        const res = bgm.play();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch {}
    if (origSync && origSync !== patchedSyncAdventureBgm) {
      try { origSync(); } catch {}
    }
  };

  const scheduleSync = () => {
    window.syncAdventureBgm();
    setTimeout(() => window.syncAdventureBgm(), 150);
    setTimeout(() => window.syncAdventureBgm(), 600);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleSync, { once: true });
  } else {
    scheduleSync();
  }

  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
    document.addEventListener(ev, () => window.syncAdventureBgm(), { passive: true });
  });

  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest('[data-learning-view], [data-map-node], button, .map-point')) {
      setTimeout(() => window.syncAdventureBgm(), 50);
    }
  }, true);

  const observer = new MutationObserver(() => window.syncAdventureBgm());
  observer.observe(document.documentElement, {
    attributes: true,
    subtree: true,
    attributeFilter: ['data-learning-view', 'class']
  });

  window.addEventListener('hashchange', scheduleSync);
  window.addEventListener('popstate', scheduleSync);
})();

// === GUGUDAN_SETTINGS_PERSIST ===
(function () {
  const SETTINGS_STORAGE_KEY = 'gugudan.settings.ui.v1';
  const SETTINGS_CONTAINER_SELECTOR = [
    '[data-settings]',
    '[data-view="settings"]',
    '#settings',
    '.settings',
    '.settings-modal',
    '.settings-panel',
    '[aria-label*="설정"]',
    '[role="dialog"]'
  ].join(', ');

  function getSettingsControls() {
    const containers = document.querySelectorAll(SETTINGS_CONTAINER_SELECTOR);
    const controls = new Set();
    containers.forEach((box) => {
      box.querySelectorAll('input, select').forEach((el) => {
        const type = (el.type || '').toLowerCase();
        if (type === 'hidden' || type === 'password' || type === 'file' || type === 'button' || type === 'submit') return;
        controls.add(el);
      });
    });
    return Array.from(controls);
  }

  function controlKey(el) {
    if (el.id) return 'id:' + el.id;
    if (el.name) {
      if ((el.type || '').toLowerCase() === 'radio') return 'radio:' + el.name;
      return 'name:' + el.name;
    }
    const dataKey = el.getAttribute('data-setting') || el.getAttribute('data-key');
    if (dataKey) return 'data:' + dataKey;
    return null;
  }

  function loadSettings() {
    try {
      return JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function saveSettings(data) {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(data));
    } catch {}
  }

  function captureControl(el) {
    const key = controlKey(el);
    if (!key) return;
    const data = loadSettings();
    const type = (el.type || '').toLowerCase();
    if (type === 'checkbox') {
      data[key] = Boolean(el.checked);
    } else if (type === 'radio') {
      if (!el.checked) return;
      data[key] = el.value;
    } else {
      data[key] = el.value;
    }
    saveSettings(data);
  }

  function restoreSettings() {
    const data = loadSettings();
    const controls = getSettingsControls();
    controls.forEach((el) => {
      const key = controlKey(el);
      if (!key || !(key in data)) return;
      const saved = data[key];
      const type = (el.type || '').toLowerCase();

      if (type === 'checkbox') {
        if (el.checked !== Boolean(saved)) {
          el.checked = Boolean(saved);
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } else if (type === 'radio') {
        if (el.value === String(saved) && !el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } else if (el.value !== String(saved)) {
        el.value = String(saved);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el && (el.matches('input, select')) && el.closest(SETTINGS_CONTAINER_SELECTOR)) {
      captureControl(el);
    }
  }, true);

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el && el.matches('input[type="range"], input[type="number"], input[type="text"]') && el.closest(SETTINGS_CONTAINER_SELECTOR)) {
      captureControl(el);
    }
  }, true);

  const runRestore = () => {
    restoreSettings();
    setTimeout(restoreSettings, 150);
    setTimeout(restoreSettings, 600);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runRestore, { once: true });
  } else {
    runRestore();
  }

  // 설정창이 나중에 열릴 때도 자동 복원
  const observer = new MutationObserver(() => restoreSettings());
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();

/* === GUGUDAN_HARD_BGM_KILL_PATCH === */
(() => {
  const bgmNodes = new Set();
  const bgmTimers = new Set();
  const origSetInterval = window.setInterval.bind(window);
  window.setInterval = function(fn, delay, ...args) {
    const srcText = String(fn || '');
    const id = origSetInterval(fn, delay, ...args);
    if (srcText.includes('bgm') || srcText.includes('Bgm') || srcText.includes('osc')) bgmTimers.add(id);
    return id;
  };
  const hookCtx = (Ctx) => {
    if (!Ctx || Ctx.__gugudanHooked) return Ctx;
    const Wrapped = new Proxy(Ctx, {
      construct(target, args, newTarget) {
        const ctx = Reflect.construct(target, args, newTarget);
        const origOsc = ctx.createOscillator.bind(ctx);
        ctx.createOscillator = function() {
          const osc = origOsc();
          bgmNodes.add({ ctx, osc });
          return osc;
        };
        return ctx;
      }
    });
    Wrapped.__gugudanHooked = true;
    return Wrapped;
  };
  if (window.AudioContext) window.AudioContext = hookCtx(window.AudioContext);
  if (window.webkitAudioContext) window.webkitAudioContext = hookCtx(window.webkitAudioContext);

  const hardKillBgm = () => {
    const el = document.getElementById('bgmEnabled');
    const off = !el || !el.checked;
    const volInput = document.getElementById('bgmVolume');
    const vol = volInput ? Math.max(0, Math.min(1, Number(volInput.value || 0) / 100)) : 0.6;
    if (off || vol === 0) {
      if (typeof stopBgmLoop === 'function') { try { stopBgmLoop(); } catch {} }
      for (const id of bgmTimers) { clearInterval(id); }
      bgmTimers.clear();
      document.querySelectorAll('audio').forEach(a => {
        try { a.pause(); a.muted = true; if (a.dataset.bgm === 'true' || a.classList.contains('bgm')) a.currentTime = 0; } catch {}
      });
      for (const item of Array.from(bgmNodes)) {
        try { item.osc.stop(); item.osc.disconnect(); } catch {}
        bgmNodes.delete(item);
      }
      try { if (typeof bgmGain !== 'undefined' && bgmGain && typeof bgmCtx !== 'undefined' && bgmCtx) bgmGain.gain.setValueAtTime(0.0001, bgmCtx.currentTime); } catch {}
      try { if (typeof bgmCtx !== 'undefined' && bgmCtx && bgmCtx.state === 'running') bgmCtx.suspend().catch(() => {}); } catch {}
    } else {
      document.querySelectorAll('audio[data-bgm="true"],audio.bgm').forEach(a => {
        try { a.muted = false; a.volume = vol; } catch {}
      });
      try { if (typeof bgmGain !== 'undefined' && bgmGain && typeof bgmCtx !== 'undefined' && bgmCtx) bgmGain.gain.setValueAtTime(Math.max(0.0001, vol * 0.12), bgmCtx.currentTime); } catch {}
    }
  };

  window.__gugudanHardKillBgm = hardKillBgm;
  document.addEventListener('change', (e) => {
    if (e.target && (e.target.id === 'bgmEnabled' || e.target.id === 'bgmVolume')) hardKillBgm();
  }, true);
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'bgmVolume') hardKillBgm();
  }, true);
  setInterval(hardKillBgm, 250);
})();

/* === GUGUDAN_APP_UPDATER_UI === */
(() => {
  async function checkAppUpdate() {
    try {
      const res = await fetch('/api/app-update/check', { cache: 'no-store' });
      if (!res.ok) return;
      const info = await res.json();
      if (!info || !info.update_available || !info.latest_version) return;
      if (sessionStorage.getItem('gugudan-dismissed-update') === info.latest_version) return;
      if (document.getElementById('gugudanUpdateModal')) return;

      const overlay = document.createElement('div');
      overlay.id = 'gugudanUpdateModal';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;';
      overlay.innerHTML = `
        <div role="dialog" aria-modal="true" style="width:min(420px,100%);background:#fff;color:#172437;border-radius:16px;padding:22px;box-shadow:0 20px 50px rgba(0,0,0,.28);font-family:inherit;">
          <h3 style="margin:0 0 8px;font-size:1.125rem;color:#172437;">새 버전 업데이트 (v${info.latest_version})</h3>
          <p style="margin:0 0 12px;font-size:.9375rem;line-height:1.5;color:#4a586a;">
            현재 버전(v${info.current_version})에서 <strong>v${info.latest_version}</strong>으로 업데이트할 수 있습니다.<br>
            허락하시면 앱이 자동으로 업데이트 후 재시작됩니다.
          </p>
          <p id="gugudanUpdateStatus" style="margin:0 0 14px;font-size:.875rem;color:#1d4ed8;min-height:1.25em;"></p>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" id="gugudanUpdateLater" style="padding:10px 14px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-weight:600;cursor:pointer;">나중에</button>
            <button type="button" id="gugudanUpdateNow" style="padding:10px 16px;border-radius:10px;border:none;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;">지금 업데이트</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      const statusEl = overlay.querySelector('#gugudanUpdateStatus');
      const laterBtn = overlay.querySelector('#gugudanUpdateLater');
      const nowBtn = overlay.querySelector('#gugudanUpdateNow');

      laterBtn.onclick = () => {
        sessionStorage.setItem('gugudan-dismissed-update', info.latest_version);
        overlay.remove();
      };

      nowBtn.onclick = async () => {
        if (!info.can_auto_apply) {
          window.open(info.release_url || 'https://github.com/r9pizza-droid/gugudan-expedition/releases', '_blank');
          overlay.remove();
          return;
        }
        nowBtn.disabled = true;
        laterBtn.disabled = true;
        nowBtn.textContent = '업데이트 중...';
        statusEl.textContent = '새 버전을 내려받아 설치하는 중입니다. 잠시만 기다려 주세요...';
        try {
          const r = await fetch('/api/app-update/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ download_url: info.download_url, asset_name: info.asset_name }),
          });
          const data = await r.json().catch(() => ({}));
          if (!r.ok || !data.ok) throw new Error(data.error || '업데이트를 적용하지 못했습니다.');
          statusEl.textContent = '설치 준비 완료! 잠시 후 앱이 자동으로 재시작됩니다.';
        } catch (err) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = err.message || '업데이트 실패';
          nowBtn.disabled = false;
          laterBtn.disabled = false;
          nowBtn.textContent = '다시 시도';
        }
      };
    } catch {}
  }
  window.addEventListener('load', () => setTimeout(checkAppUpdate, 1500));
})();

// >>> GUGUDAN_BULK_PASS_DOCK >>>
if (typeof document !== 'undefined' && !window.__gugudanBulkPassDock) {
  window.__gugudanBulkPassDock = true;
  const dockBulkPassButton = () => {
    const btn =
      document.querySelector('[data-bulk-pass-open]') ||
      Array.from(document.querySelectorAll('button')).find((el) =>
        (el.textContent || '').replace(/\s+/g, '').includes('여러일차통과처리') && !el.closest('dialog')
      );
    if (!btn) return;
    btn.classList.add('bulk-pass-dock-btn');
    if (btn.closest('.bulk-pass-dock-toolbar')) return;

    const stage1 = Array.from(document.querySelectorAll('#home > section, #home > details')).find((el) => {
      if (el.closest('dialog')) return false;
      const head = el.querySelector('h2, h3, summary');
      return head && (head.textContent || '').includes('1단계') && (head.textContent || '').includes('순서대로');
    });
    if (!stage1) return;

    let toolbar = stage1.previousElementSibling;
    if (!toolbar || !toolbar.classList.contains('bulk-pass-dock-toolbar')) {
      toolbar = document.createElement('div');
      toolbar.className = 'bulk-pass-dock-toolbar';
      stage1.parentNode.insertBefore(toolbar, stage1);
    }
    if (btn.parentElement !== toolbar) {
      const prevWrap = btn.parentElement;
      toolbar.appendChild(btn);
      if (
        prevWrap &&
        prevWrap !== document.body &&
        prevWrap.classList.contains('bulk-pass-dock-slot') &&
        prevWrap.children.length === 0
      ) {
        prevWrap.remove();
      }
    }
  };
  const scheduleDock = () => requestAnimationFrame(dockBulkPassButton);
  document.addEventListener('DOMContentLoaded', scheduleDock, { once: true });
  window.addEventListener('load', scheduleDock, { once: true });
  new MutationObserver(scheduleDock).observe(document.documentElement, { childList: true, subtree: true });
}
// <<< GUGUDAN_BULK_PASS_DOCK <<<

// >>> GUGUDAN_BULK_PASS_GROUPS >>>
if (typeof document !== 'undefined' && !window.__gugudanBulkPassGroups) {
  window.__gugudanBulkPassGroups = true;
  const STAGE_META = [
    { key: 'stage1', title: '1단계 · 순서대로 외우기', min: 1, max: 8 },
    { key: 'stage2', title: '2단계 · 각 단 랜덤 외우기', min: 9, max: 16 },
    { key: 'stage3', title: '3단계 · 누적 랜덤 외우기', min: 17, max: 23 },
  ];
  const groupBulkPassDays = () => {
    const container = document.querySelector('.bulk-pass-days');
    if (!container) return;
    const labels = Array.from(container.querySelectorAll('label'));
    if (!labels.length) return;
    const alreadyGrouped =
      container.querySelector('.bulk-pass-group') &&
      labels.every((el) => el.closest('.bulk-pass-group-grid'));
    if (alreadyGrouped) return;

    const buckets = { stage1: [], stage2: [], stage3: [] };
    for (const label of labels) {
      const input = label.querySelector('input[type="checkbox"]');
      const dayNum = Number(input?.value) || Number((label.textContent || '').match(/(\d+)\s*일차/)?.[1] || 0);
      const stage = STAGE_META.find((s) => dayNum >= s.min && dayNum <= s.max) || STAGE_META[2];
      buckets[stage.key].push(label);
    }

    container.replaceChildren();
    for (const stage of STAGE_META) {
      const items = buckets[stage.key];
      if (!items.length) continue;
      const doneCount = items.filter((el) => el.querySelector('input')?.disabled).length;
      const section = document.createElement('section');
      section.className = 'bulk-pass-group';
      const head = document.createElement('div');
      head.className = 'bulk-pass-group-head';
      head.innerHTML = `<span class="bulk-pass-group-title">${stage.title}</span><span class="bulk-pass-group-count">${doneCount} / ${items.length} 통과</span>`;
      const grid = document.createElement('div');
      grid.className = 'bulk-pass-group-grid';
      grid.append(...items);
      section.append(head, grid);
      container.append(section);
    }
  };
  const scheduleGroup = () => requestAnimationFrame(groupBulkPassDays);
  document.addEventListener('DOMContentLoaded', scheduleGroup, { once: true });
  window.addEventListener('load', scheduleGroup, { once: true });
  new MutationObserver(scheduleGroup).observe(document.documentElement, { childList: true, subtree: true });
}
// <<< GUGUDAN_BULK_PASS_GROUPS <<<
