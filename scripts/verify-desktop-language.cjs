'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),{EventEmitter}=require('node:events'),{createRequire}=require('node:module');
const filename=path.resolve(__dirname,'../electron/main.cjs'),realRequire=createRequire(filename),temporary=fs.mkdtempSync(path.join(os.tmpdir(),'dentaya-language-ipc-'));
const handlers=new Map(),splashWindows=[],windows=[],cancelled=[],starts=[],gets=[];
const workArea={x:0,y:0,width:1920,height:1080};
let menu,busy=false,getHook,chatCalls=0,focusedId,authorityHook;
class Window extends EventEmitter{
 constructor(options={}){
  super();
  this.options=options;
  this.destroyed=false;
  this.fullscreen=options.fullscreen===true;
  this.maximized=false;
  this.bounds={x:0,y:0,width:options.width,height:options.height};
  this.webContents=new EventEmitter();
  this.webContents.id=windows.length+1;
  this.webContents.mainFrame={url:''};
  this.webContents.getURL=()=>this.webContents.mainFrame.url;
  this.webContents.isDestroyed=()=>this.destroyed;
  this.webContents.setWindowOpenHandler=fn=>{this.open=fn;};
  this.webContents.send=()=>{};
  this.webContents.loadURL=url=>this.loadURL(url);
  if(options.frame===false){this.webContents.id=9000;splashWindows.push(this);}
  else windows.push(this);
  app.emit('web-contents-created',null,this.webContents);
 }
 navigate(url,inPage=false){
  this.webContents.mainFrame.url=url;
  this.webContents.emit(inPage?'did-navigate-in-page':'did-navigate',{},url,true);
 }
 async loadFile(file,options){this.file=file;this.query=options.query;}
 destroy(){this.close();}
 async loadURL(url){
  if(this.blockClose)throw Object.assign(Error('Blocked by beforeunload'),{code:'ERR_ABORTED'});
  this.navigate(url);
 }
 isDestroyed(){return this.destroyed;}
 isMinimized(){return false;}
 isFullScreen(){return this.fullscreen;}
 setFullScreen(value){this.fullscreen=value;}
 isMaximized(){return this.maximized;}
 maximize(){this.maximized=true;}
 unmaximize(){this.maximized=false;}
 show(){}
 focus(){focusedId=this.webContents.id;}
 restore(){}
 setIcon(){}
 setMinimumSize(){}
 setBounds(bounds){this.bounds={...this.bounds,...bounds};}
 setSize(width,height){this.setBounds({width,height});}
 getBounds(){return this.bounds;}
 getNormalBounds(){return this.bounds;}
 center(){}
 close(){
  this.emit('close');
  if(this.blockClose)return;
  this.destroyed=true;
  this.webContents.emit('destroyed');
  this.emit('closed');
 }
 static fromWebContents(contents){return windows.find(win=>win.webContents===contents);}
 static getAllWindows(){return windows.filter(win=>!win.destroyed);}
 static getFocusedWindow(){return windows.find(win=>win.webContents.id===focusedId)??windows[0];}
}
const switchReads=[];
const app=new EventEmitter();Object.assign(app,{isPackaged:false,commandLine:{appendSwitch(){},getSwitchValue(name){switchReads.push(name);return '';}},getPath:()=>temporary,setPath:(_key,value)=>{app.getPath=()=>value;},requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),quit(){},relaunch(){}});
const pack={isBusy:()=>busy,get:async locale=>{gets.push(locale);if(getHook)return getHook(locale);return {ok:true,entries:locale==='en'?{'Logo ve görünüm ayarları':'Brand settings','Düzenle':'Edit','Geri al':'Undo','Çıkış':'Quit'}:locale==='fr'?{'Düzenle':'Modifier'}:{}};},start:(input,owner)=>{starts.push({input,owner});return {ok:true};},status:()=>({running:busy}),cancel:owner=>{cancelled.push(owner);return {ok:true};},importPack:async()=>({ok:true})};
const aya={isBusy:()=>false,status:async()=>({ok:true}),guide:(_prompt,t)=>({ok:true,output:t('Geri al')}),chat:async(_input,_owner,t=s=>s)=>{chatCalls++;return {ok:true,output:t('Geri al')};},cancel:owner=>cancelled.push(owner),cancelDownload:owner=>cancelled.push(owner),startDownload:async()=>({ok:true})};
function requireMock(name){
 if(name==='electron')return {app,BrowserWindow:Window,screen:{getPrimaryDisplay:()=>({workArea}),getDisplayMatching:()=>({workArea})},Menu:{buildFromTemplate:items=>items,setApplicationMenu:items=>{menu=items;}},shell:{openExternal(){}},dialog:{showErrorBox:(_title,message)=>{throw Error(message);}},ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},safeStorage:{}};
 if(name==='./aya/language-packs.cjs')return {LANGUAGES:realRequire(name).LANGUAGES,createLanguagePacks:()=>pack};
 if(name==='./workspace-authority.cjs')return {createWorkspaceAuthority:options=>realRequire(name).createWorkspaceAuthority({
  ...options,
  fetchImpl:async(_url,request)=>{
   await authorityHook?.();
   const clinic=request.headers.authorization.includes('clinic');
   return Response.json({id:request.headers['x-dentaya-organization'],userId:'edfc0000-0000-4000-8000-000000000001',role:clinic?'dentist':'technician',type:clinic?'clinic':'laboratory'});
  },
 })};
 if(name==='./aya-local.cjs')return {createLocalAya:()=>aya};
 if(name==='./desktop-brand.cjs')return {LOGOS:[],updateDesktopIcon:()=>({ok:true})};
 return realRequire(name);
}
const event=(win,frame=win.webContents.mainFrame)=>({sender:win.webContents,senderFrame:frame});
const loopback='http://localhost:3010';
const hubUrl=loopback+'/design';
const caseId='edfc0000-0000-4000-8000-000000000003';
const fixtureBinding={organizationId:'edfc0000-0000-4000-8000-000000000002',accessToken:'fixture-session-token.signed'};
const nextTick=()=>new Promise(setImmediate);

async function verifyCadWindow(owned) {
 const {isCadDesignUrl,requestedCadCase}=realRequire('./cad-route.cjs');
 const primaryUrl=hubUrl+'?case='+caseId, aliasUrl=loopback+'/cad?case='+caseId;
 assert.equal(requestedCadCase(new URLSearchParams('case='+caseId.toUpperCase())),caseId);
 for(const invalid of [hubUrl,hubUrl+'?case=anything',primaryUrl+'&case='+caseId,loopback+'/design/other?case='+caseId,undefined])assert.equal(isCadDesignUrl(invalid),false);
 assert.equal(isCadDesignUrl(primaryUrl),true);
 assert.equal(isCadDesignUrl(aliasUrl),true);
 const bind=handlers.get('dentaya:workspace-bind'), chat=handlers.get('dentaya:aya-local-chat');

 owned.navigate(loopback+'/login');
 assert.equal(owned.getBounds().width,866,'Native sign-in shows the full layout on a regular monitor');
 owned.navigate(loopback+'/register',true);
 assert.equal(owned.getBounds().width,550,'Native registration stays compact');
 owned.open({url:primaryUrl});
 await nextTick();
 assert.equal(windows.length,2,'No CAD child opens before workspace authentication');

 owned.open({url:hubUrl});
 assert.equal(owned.webContents.getURL(),hubUrl);
 assert.equal((await bind(event(owned),{...fixtureBinding,accessToken:'fixture-clinic-session.signed'})).ok,true);
 owned.open({url:primaryUrl});
 await nextTick();
 assert.equal(windows.length,2,'Clinic workspaces cannot open native CAD');
 assert.equal((await bind(event(owned),fixtureBinding)).ok,true);
 assert.equal((await chat(event(owned),{cadContext:{}})).error,'WORKSPACE_ACCESS_DENIED','The job center is not a CAD action surface');

 for(const invalid of [loopback+'/cad',primaryUrl+'&case='+caseId,hubUrl+'?case=invalid',primaryUrl.replace(loopback,'https://different.example')])owned.open({url:invalid});
 await nextTick();
 assert.equal(windows.length,2,'Job centers, malformed links and remote origins never create native CAD');
 owned.navigate(hubUrl,true);
 owned.open({url:aliasUrl});
 await nextTick();
 assert.equal(windows.length,3,'An authorized CAD route opens the native design window');
 const cad=windows.at(-1);
 cad.emit('ready-to-show');
 assert.equal(cad.options.fullscreen,true);
 assert.equal(cad.isFullScreen(),true);
 assert.equal(cad.webContents.getURL(),aliasUrl);
 assert.equal(owned.webContents.getURL(),hubUrl,'Dedicated design leaves the job center intact');
 assert.equal(Window.getFocusedWindow(),cad);

 cad.blockClose=true;
 const otherCase=hubUrl+'?case=edfc0000-0000-4000-8000-000000000004';
 owned.open({url:otherCase});
 await nextTick();
 assert.equal(windows.length,3);
 assert.equal(cad.webContents.getURL(),aliasUrl,'A job-center request respects unsaved CAD when retargeting the existing window');
 cad.close();
 assert.equal(cad.isDestroyed(),false,'The native close path still permits a document to block unloading');
 cad.blockClose=false;
 owned.open({url:otherCase});
 await nextTick();
 assert.equal(cad.webContents.getURL(),otherCase,'A clean design window can open the new case through ordinary navigation');
 cad.webContents.emit('did-navigate-in-page',{},hubUrl,false);
 assert.equal(cad.isDestroyed(),false,'An iframe cannot return the CAD window to the hub');
 assert.equal((await handlers.get('dentaya:language-get')(event(cad),{locale:'en'})).ok,true);
 const old=cancelled.length;
 cad.navigate(hubUrl,true);
 assert.equal(cad.isDestroyed(),true,'A committed top-level CAD exit closes the dedicated window');
 assert.equal(Window.getFocusedWindow(),owned);
 assert.equal(owned.isFullScreen(),false);
 assert.equal(owned.webContents.getURL(),hubUrl);
 assert.ok(cancelled.slice(old).every(owner=>owner===cad.webContents.id));
 assert.equal(cancelled.length-old,3);

 assert.equal((await bind(event(owned),{...fixtureBinding,windowScoped:true})).ok,true);
 owned.open({url:primaryUrl});
 await nextTick();
 assert.equal(windows.length,3,'Window-scoped sessions remain in their existing BrowserWindow');
 assert.equal(owned.webContents.getURL(),primaryUrl);
 assert.equal(owned.isFullScreen(),true);
 owned.navigate(hubUrl,true);
 assert.equal(owned.isFullScreen(),false,'Leaving CAD restores the previous window mode');

 await bind(event(owned),null);
 owned.navigate(primaryUrl);
 await nextTick();
 assert.equal(owned.isFullScreen(),false,'A cold design route waits for verified membership');
 assert.equal((await bind(event(owned),{...fixtureBinding,windowScoped:true})).ok,true);
 await nextTick();
 assert.equal(owned.isFullScreen(),true,'Restoring the scoped session activates fullscreen after navigation');
 owned.navigate(hubUrl,true);
 assert.equal(owned.isFullScreen(),false);
 owned.setFullScreen(true);
 owned.navigate(primaryUrl,true);
 await nextTick();
 owned.navigate(hubUrl,true);
 assert.equal(owned.isFullScreen(),true,'CAD preserves fullscreen that the hub already had');
 owned.setFullScreen(false);

 assert.equal((await bind(event(owned),fixtureBinding)).ok,true);
 let releaseAuthority;
 authorityHook=()=>new Promise(resolve=>{releaseAuthority=resolve;});
 owned.navigate(primaryUrl,true);
 owned.navigate(hubUrl,true);
 releaseAuthority();
 await nextTick();
 authorityHook=undefined;
 assert.equal(windows.length,3,'A slow authorization cannot reopen a route the user has left');
 owned.navigate(primaryUrl,true);
 await nextTick();
 assert.equal(owned.webContents.getURL(),hubUrl,'A committed shared-session deep link restores the previous hub route');
 const redirected=windows.at(-1);
 assert.equal(redirected.webContents.getURL(),primaryUrl);
 assert.equal(redirected.isFullScreen(),true);
 redirected.navigate(loopback+'/cad',true);
 assert.equal(owned.webContents.getURL(),loopback+'/cad','Returning to the alias preserves the requested job center');
 assert.equal(redirected.isDestroyed(),true);
}
async function run(){
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),{require:requireMock,__dirname:path.dirname(filename),process,console,URL,setTimeout,clearTimeout},{filename});await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(switchReads,['user-data-dir']);assert.equal(app.getPath('userData'),path.join(temporary,'DentAYA-Desktop'),'No command-line override retains the application profile directory');
 assert.equal(splashWindows.length,1);
 const [splash]=splashWindows;
 assert.equal(splash.file,path.join(path.dirname(filename),'startup','index.html'));
 const markup=fs.readFileSync(splash.file,'utf8');
 assert.ok(markup.includes("default-src 'none'"));
 for(const [,asset] of markup.matchAll(/(?:src|href)="([^"]+)"/g)){
  assert.match(asset,/^[a-z0-9.-]+$/);
  assert.ok(fs.statSync(path.join(path.dirname(splash.file),asset)).size>0,asset);
 }
 assert.equal(splash.query.version,require('../package.json').version);
 assert.equal(splash.options.webPreferences.preload,undefined);
 assert.equal(splash.options.webPreferences.sandbox,true);
 assert.equal(splash.open({url:'https://example.invalid'}).action,'deny');
 assert.equal(splash.isDestroyed(),false);
 windows[0].emit('ready-to-show');
 assert.equal(splash.isDestroyed(),true,'Hub readiness dismisses the splash even if splash painting is late');
 splash.emit('ready-to-show');
 assert.equal(windows.length,1);const owned=windows[0],foreign=new Window();foreign.loadURL('http://localhost:3010/workspace');
 for(const channel of ['get','start','status','cancel','activate','import'])for(const ev of [event(foreign),event(owned,{url:owned.webContents.getURL()})])assert.equal((await handlers.get('dentaya:language-'+channel)(ev,{locale:'en',model:'qwen3:4b'})).error,'UNTRUSTED_WINDOW');

 for(const channel of ['dentaya:aya-managed-install','dentaya:aya-managed-cancel','dentaya:aya-managed-stop','dentaya:aya-model-import'])for(const ev of [event(foreign),event(owned,{url:owned.webContents.getURL()})])assert.equal((await handlers.get(channel)(ev)).error,'UNTRUSTED_WINDOW');
 const originalUrl=owned.webContents.mainFrame.url;owned.loadURL('https://invalid.example/workspace');assert.equal((await handlers.get('dentaya:language-start')(event(owned),{locale:'en'})).error,'UNTRUSTED_WINDOW');owned.loadURL(originalUrl);assert.equal(starts.length,0);
 await handlers.get('dentaya:language-start')(event(owned),{locale:'en',model:'qwen3:4b'});assert.deepEqual(starts[0],{input:{locale:'en',model:'qwen3:4b'},owner:owned.webContents.id});await handlers.get('dentaya:language-cancel')(event(owned));assert.equal(cancelled.at(-1),owned.webContents.id);
 assert.equal((await handlers.get('dentaya:language-activate')(event(owned),{locale:'__proto__'})).error,'INVALID_LOCALE');
 await handlers.get('dentaya:language-activate')(event(owned),{locale:'en'});assert.equal(menu[0].submenu[0].label,'Brand settings');assert.equal(menu[0].submenu[0].accelerator,'CmdOrCtrl+,');assert.equal(menu[1].label,'Edit');assert.equal(menu[1].submenu[0].role,'undo');assert.equal(menu[1].submenu[0].label,'Undo');assert.equal(JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'interface-language.json'),'utf8')).locale,'en');
 let release;getHook=locale=>locale==='en'?new Promise(resolve=>{release=resolve;}):Promise.resolve({ok:true,entries:{'Düzenle':'Modifier'}});
 const stale=handlers.get('dentaya:language-activate')(event(owned),{locale:'en'});await handlers.get('dentaya:language-activate')(event(owned),{locale:'fr'});release({ok:true,entries:{'Düzenle':'Edit'}});await stale;assert.equal(menu[1].label,'Modifier');getHook=undefined;
 busy=true;assert.equal((await handlers.get('dentaya:aya-local-chat')(event(owned),{locale:'en'})).error,'LOCAL_BUSY');assert.equal(chatCalls,0);busy=false;
 getHook=()=>new Promise(resolve=>{release=resolve;});const race=handlers.get('dentaya:aya-local-chat')(event(owned),{locale:'en'});busy=true;release({ok:true,entries:{'Geri al':'Undo'}});assert.equal((await race).error,'LOCAL_BUSY');assert.equal(chatCalls,0);busy=false;getHook=undefined;
 const chat=handlers.get('dentaya:aya-local-chat'),cancel=handlers.get('dentaya:aya-local-cancel');
 getHook=()=>new Promise(resolve=>{release=resolve;});
 const cancelledBeforeStart=chat(event(owned),{locale:'en',requestId:'old-module'});
 await cancel(event(owned),'old-module');
 release({ok:true,entries:{'Geri al':'Undo'}});
 assert.equal((await cancelledBeforeStart).error,'LOCAL_CANCELLED');
 assert.equal(chatCalls,0,'A cancelled route request cannot start after translation resolves');
 const newModule=chat(event(owned),{locale:'en',requestId:'new-module'});
 await cancel(event(owned),'old-module');
 release({ok:true,entries:{'Geri al':'Undo'}});
 assert.equal((await newModule).output,'Undo','A stale cancellation cannot stop a new translation and chat');
 getHook=undefined;
 assert.equal((await handlers.get('dentaya:aya-local-guide')(event(owned),{prompt:'geri al',locale:'en'})).output,'Undo');
 await verifyCadWindow(owned);
 console.log('PASS desktop IPC: localization, ownership and cancellation, CAD role and URL policy, fullscreen window routing, scoped sessions, return to job center, and stale navigation authorization. Electron windows and model inference mocked.');
}
run().finally(()=>fs.rmSync(temporary,{recursive:true,force:true})).catch(error=>{console.error(error);process.exitCode=1;});
