import { closeContent } from '../history';
/* media 域控制器：本域状态与动作，启动由 Application 的生命周期统一安装。 */
import { loadSourceStatus, preferencesState, wireDrag } from './preferences.js';
import { receiptsState } from './receipts.js';
import { followState, followViewPath, openFollowDetail } from './follow.js';
import { immerseApi, loadImmerse, loadStage, stageApi } from '../react/application-residents';
import { cancelQueueRequest, navigationState, openRoutedPage, requestOverlay } from './navigation.js';
import { activeQueue, barsContext, detailOriginAbove, detailOriginAnchor, detailReturnBarsContext, detailReturnNeedsRestore, detailReturnPath, pageOpens, pendingQueueRoute, presentedItem, queueOpens, selectMode, selected, state, writeShell } from './../shell/index';
import { reloadCurrentSurface, scheduleStickySurfaces } from './layout.js';
import { clearOverlayBackground, holdOverlayBackground, overlayState, takeOverlayReturn } from './../history/overlay';
import { peachHistory, shellNavigate } from './../history/index';
import { $, DURATION_TAGS } from '../core';
import { apiGet } from '../api';
import { javDisplayName, javTitleHtml } from '../core/jav-title';
import { tagLabel } from '../core/tags';
import { pageSkeletonHtml } from './../management-placeholder';
import { buildBars, catalogGridLayout, catalogState, commitContextFilter, goHome, mixRelated, pagePlaybackFilters } from './catalog.js';
import { playbackSources } from '../react/item-detail/playback-source';
import { pagePlaybackParams } from '../react/video-wall/wall-route';
import { currentBarsContext, entityState, openEntity, revealForIsland, syncForIsland } from './entity.js';
import { openAddToPlaylist, rereadPlaylists, saveMixAsPlaylist } from './playlists.js';
import { releaseHoverPreviews, stopHoverPreviewStreams } from './../card-art/hover';
import { ensureVideojs, prefetchDetailStreamSource, prefetchPlayerMemory } from '../player';
import { warmItemDetail } from '../react/item-detail/item-detail';
import { pauseBackgroundWarmup } from '../react/router/route-chunk';
import { applicationEffects } from './effects';
import { loadingState } from './loading.js';
import { t } from '../i18n';
export const mediaState = { total: undefined, facets: undefined, stageHost: undefined, stageOpen: undefined, itemDetailHelpers: undefined, itemDetailActions: undefined, immerseHost: undefined, immerseOpen: undefined, requestedImmerseId: undefined, immerseScope: null, immerseReturn: null };

export function urlResume(){
  const seconds=Number(new URLSearchParams(peachHistory.navigation.location.search).get('t'));
  return Number.isFinite(seconds)&&seconds>0?{time:seconds,autoplay:false}:null;
}

export function stageExit(){return stageApi()?.exit()||Promise.resolve()}

export function disposeStage(push=false,preserveInlineOrigin=false,{miniplayer=true,preserveQueueRequest=null}={}){
  if(navigationState.queueOpenRequest!==preserveQueueRequest)cancelQueueRequest();
  stageApi()?.dispose({miniplayer});
  writeShell({activeQueue:null,pendingQueueRoute:null,presentedItem:null});
  if(!preserveInlineOrigin){
    writeShell({detailOriginAnchor:null,detailOriginAbove:false,detailReturnNeedsRestore:false});
  }
  scheduleStickySurfaces();
  if(push)navigationState.route(detailReturnPath||'/');
}

export function repaintDetailPoster(){stageApi()?.repaintPoster()}

export function openQueue(kind,key,itemId,push,anchor=null,options={}){
  key=kind==='filter'?String(key):+key;
  const same=activeQueue?.kind===kind&&(activeQueue.filterId??activeQueue.playlistId??activeQueue.seedId)===key;
  /* 同一个队列里换条，来处保持打开队列那一刻的那一页：播放列表关掉回列表页并重读。 */
  if(push&&!same)writeShell({detailReturnPath:location.pathname+location.search});
  /* 队列地址取完数才推（`present`），背景按此刻记；同队列换条在详情地址上，沿用上一条的背景。 */
  if(push)holdOverlayBackground();
  const queue=kind==='playlist'?{kind,playlistId:key,fresh:true}:kind==='filter'
    ?{kind,filterId:key,fresh:!same}:{kind,seedId:key,fresh:!same};
  if(options.autoplay!==undefined)queue.autoplay=options.autoplay;
  if(push){
    cancelQueueRequest();
    const request=navigationState.queueOpenRequest={seq:peachHistory.navigation.seq,cancelled:false};
    navigationState.requestedQueue=()=>openItem(itemId==null?null:+itemId,false,queue,anchor,true,request);
    writeShell({queueOpens:queueOpens+1});
    return;
  }
  return openItem(itemId==null?null:+itemId,false,queue,anchor,push);
}

export function openEditions(seedId,itemId=seedId,push=true,anchor=null){return openQueue('editions',seedId,itemId,push,anchor)}

export function openParts(seedId,itemId=seedId,push=true,anchor=null){return openQueue('parts',seedId,itemId,push,anchor)}

export function openPlaylist(playlistId,itemId=null,push=true){return openQueue('playlist',playlistId,itemId,push)}

export function hasReturnSurface(){
  return !!$('#grid').querySelector('[data-id]')
    ||!!document.querySelector('[data-video-wall]')
    ||!$('#index').hidden||!$('#stats').hidden;
}

function captureCardPoster(anchor){
  const img=anchor?.querySelector?.('[data-media-art] img');
  if(!img||!img.complete||!img.naturalWidth)return undefined;
  return img.currentSrc||img.getAttribute('src')||undefined;
}

/** 按下卡片瞬间并行准备详情舞台、播放器核心、单条详情与 NAS 起播计划，并立刻停掉悬停预览视频流
 *  （不摘除 `<video class="hv">`，避免移除按下目标导致浏览器取消随后的 `click` 事件）。 */
export function prepareItemOpen(item,anchor=null){
  if(!item||item.id==null)return;
  pauseBackgroundWarmup();
  stopHoverPreviewStreams();
  if(stageApi()?.miniplayerTakesCard(item))return;
  if(mediaState.stageHost)void loadStage(mediaState.stageHost).catch(()=>{});
  void ensureVideojs().catch(()=>{});
  warmItemDetail(item.id);
  prefetchPlayerMemory(`item:${item.id}`);
  const offline=preferencesState.sourceOffline(String(item.root_id||item.location||''));
  if(!offline&&!item.part_group&&!item.edition_group){
    prefetchDetailStreamSource(item);
  }
  void anchor;
}

export async function openItem(id,push=true,queue=null,anchor=null,queuePush=false,queueRequest=null,returnPosition=null,resume=null,source=null){
  if(queueRequest?.cancelled)return;
  if(!queueRequest)cancelQueueRequest();
  if(id!=null){
    pauseBackgroundWarmup();
    void ensureVideojs().catch(()=>{});
    warmItemDetail(+id);
    prefetchPlayerMemory(`item:${+id}`);
    prefetchDetailStreamSource({id:+id});
  }
  if(push&&!queue){
    /* 地址切到详情时顶栏已可能重排，先记打开前的背景位置；同时立刻并行预热舞台、播放器与详情数据。 */
    releaseHoverPreviews();
    if(mediaState.stageHost)void loadStage(mediaState.stageHost).catch(()=>{});
    const opener=document.activeElement;
    const position=opener instanceof HTMLElement&&opener!==document.body
      ? {left:window.scrollX,top:window.scrollY,anchor:opener}:null;
    writeShell({detailReturnPath:location.pathname+location.search});
    requestOverlay('/assets/'+(+id),'item',()=>openItem(id,false,null,anchor,false,null,position,resume,source));
    return;
  }
  releaseHoverPreviews();
  id=id==null?null:+id;
  if(id==null)void ensureVideojs().catch(()=>{});
  const origin=anchor?.isConnected?anchor:(detailOriginAnchor?.isConnected?detailOriginAnchor:null);
  const cardPoster=captureCardPoster(origin);
  const above=anchor?.isConnected
    ? anchor.getBoundingClientRect().top+anchor.getBoundingClientRect().height/2>window.innerHeight/2
    : detailOriginAbove;
  const returnSurfaceReady=hasReturnSurface();
  const needsReturnRestore=detailReturnNeedsRestore||(!push&&!returnSurfaceReady);
  const returnBars=barsContext.type==='item'?detailReturnBarsContext:entityState.cloneBarsContext(currentBarsContext());
  /* 点进来记当前这一页；后退前进进来按条目记的来处，条目没记（冷启动、深链）就沿用上一次记的。
     队列从详情里换条也以 push=false 进来（`queuePush`），来处已由 `openQueue` 定好，不在这里取。 */
  if(push)writeShell({detailReturnPath:location.pathname+location.search});
  else if(!queuePush)writeShell({detailReturnPath:takeOverlayReturn()||detailReturnPath});
  // 条目的背景另记：从页面点进来记这一页，从详情里点开另一条沿用上一条的背景，不嵌套。
  if(push)holdOverlayBackground();
  /* 换详情不进小窗；小窗里放着别的条目也让位（舞台岛判），两个播放器不同时出声。作品详情开着时
     （队列换卷、相关作品）舞台原地换条，不拆。 */
  if(stageApi()?.showing()!=='item')disposeStage(false,true,{miniplayer:false,preserveQueueRequest:queueRequest});
  writeShell({detailOriginAnchor:origin,detailOriginAbove:above,detailReturnNeedsRestore:needsReturnRestore});
  writeShell({detailReturnBarsContext:returnBars});
  writeShell({activeQueue:queue&&{kind:queue.kind,seedId:queue.seedId,playlistId:queue.playlistId,filterId:queue.filterId}});
  writeShell({pendingQueueRoute:queue&&queuePush
    ? `${queue.kind}=${queue.filterId??queue.playlistId??queue.seedId}`:null});
  if(push&&!queue)navigationState.route('/assets/'+id,false,overlayState('item'));
  const stage=await loadStage(mediaState.stageHost);
  if(queueRequest?.cancelled)return;
  const actions=queueRequest?{...mediaState.itemDetailActions,
    present:(item,queue)=>{if(!queueRequest.cancelled)mediaState.itemDetailActions.present(item,queue)},
    redirect:to=>{if(!queueRequest.cancelled)mediaState.itemDetailActions.redirect(to)},
  }:mediaState.itemDetailActions;
  await stage.open({kind:'item',
    id,queue,source:source??(anchor ? playbackSources.get(anchor) : undefined),relatedLimit:preferencesState.appSettings.relatedLimit>0?+preferencesState.appSettings.relatedLimit:0,
    helpers:mediaState.itemDetailHelpers,actions,
    grid:{helpers:catalogState.gridHelpers,actions:catalogState.gridActions},
    layout:catalogGridLayout(),selectMode,selected:new Set(selected),seekSeconds:preferencesState.appSettings.seekSeconds,
    resume:resume??(push||id==null?null:urlResume()),
    cardPoster,
  },returnPosition);
  scheduleStickySurfaces();
}

export async function closeItemDetail(){
  if(closeContent())return;
  const restore=entityState.cloneBarsContext(detailReturnBarsContext);
  const returnPath=detailReturnPath||'/',restoreSurface=detailReturnNeedsRestore;
  await stageExit();
  disposeStage(false,false,{miniplayer:false});writeShell({detailReturnBarsContext:null});clearOverlayBackground();
  writeShell({barsContext:restore||{type:'home',filters:state}});
  /* 下面没有那一屏、要照地址重建时，管理区不认领写地址、领一个页面打开序号重开，其余认领写地址后要路由树从头重开。 */
  if(restoreSurface&&navigationState.managedPagePath(new URL(returnPath,location.href).pathname)){navigationState.navigatePath(returnPath);return}
  navigationState.route(returnPath);
  if(restoreSurface)writeShell({pageOpens:pageOpens+1});
  // 播放列表保留页面，只刷新续播位置和详情里修改的列表内容。
  else{buildBars();if(location.pathname==='/playlists')rereadPlaylists()}
}

/** 库外作品在同一个详情舞台打开，来处与关闭行为跟随覆盖条目。 */
export async function openJavMovie(code,push=true){
  if(push){
    writeShell({detailReturnPath:location.pathname+location.search});
    requestOverlay('/works/'+encodeURIComponent(code),'jav',()=>openJavMovie(code,false));
    return;
  }
  const seq=peachHistory.navigation.seq;
  const restore=entityState.cloneBarsContext(currentBarsContext());
  const needsRestore=!hasReturnSurface();
  const returnPath=takeOverlayReturn()||(needsRestore?'/discover?tab=discover':detailReturnPath)||'/discover?tab=discover';
  if(stageApi()?.showing()!=='jav')disposeStage(false,true,{miniplayer:false});
  writeShell({detailReturnPath:returnPath,detailReturnBarsContext:restore,detailReturnNeedsRestore:needsRestore});
  releaseHoverPreviews();
  const [stage,runtime]=await Promise.all([loadStage(mediaState.stageHost),apiGet('/healthz')]);
  if(peachHistory.navigation.seq!==seq)return;
  await stage.open({kind:'jav',code,readOnly:!!runtime.ledger_read_only,
    actions:{close:()=>void closeItemDetail(),navigate:path=>navigationState.navigatePath(path),
      canonicalCode:canonical=>{
        if(peachHistory.navigation.seq!==seq||!canonical||canonical===code)return;
        shellNavigate('/works/'+encodeURIComponent(canonical)+location.search+location.hash,
          {replace:true,state:peachHistory.navigation.location.state});
        loadingState.syncPageTitle(location.href);
      },
      openTag:tag=>commitContextFilter(filters=>{filters.tag=tag}),
      receipt:message=>receiptsState.toast({text:message})}});
  scheduleStickySurfaces();
}

/** 进沉浸：从哪一页点进来就按哪一页的范围抽片（同播放墙，`pagePlaybackParams`），关掉回到那一页。
 *  每划一条都会用 `?id=` 改写地址，范围记在这里而不放进地址；直接打开 `/immerse` 时照旧用目录筛选。 */
export async function openTok(startId=null,push=true){
  if(push){
    if(location.pathname!=='/immerse'){
      mediaState.immerseScope=Object.fromEntries(pagePlaybackParams(undefined,pagePlaybackFilters()));
      mediaState.immerseReturn=location.pathname+location.search;
    }
    mediaState.requestedImmerseId=startId;navigationState.route('/immerse');return;
  }
  stageApi()?.closeMiniplayer();
  await (await loadImmerse(mediaState.immerseHost)).open(startId);
}

export function installMedia10() {
mediaState.total = 0;
mediaState.facets = null;
mediaState.stageHost = {
  player:{
    settings:()=>preferencesState.appSettings,saveSettings:()=>preferencesState.saveSettings(),
    subscribeSettings:listener=>preferencesState.settingsStore.subscribe(listener),
    toast:(text,options)=>receiptsState.toast({text},options),
    loadSourceStatus:()=>loadSourceStatus(),offlineReason:key=>preferencesState.offlineReason(key),
  },
  sourceOffline:key=>preferencesState.sourceOffline(key),
  /* 小窗里的「展开」：同一个播放器搬回这一条的详情，地址与来处照点卡片进来的那一条走。 */
  expand:(kind,id,mediaIndex)=>{if(kind==='follow')void openFollowDetail(id,true,mediaIndex);else void openItem(id,true)},
  openItem:id=>void openItem(id),
};
mediaState.stageOpen = ()=>!!stageApi()?.isOpen();
}

export function installMedia21() {
mediaState.itemDetailHelpers = {
  badgeHtml:(location,cost,cls)=>preferencesState.srcBadge(location,cost,cls),
  titleHtml:it=>javTitleHtml(it),
  displayName:it=>javDisplayName(it),
  javImage:()=>preferencesState.appSettings.javImage,
  tagLabel:tag=>tagLabel(tag),
  isDurationTag:tag=>DURATION_TAGS.has(tag),
  tagCandidates:()=>(mediaState.facets&&mediaState.facets.tags)||[],
  sourceOffline:key=>preferencesState.sourceOffline(key),
  offlineReason:key=>preferencesState.offlineReason(key),
  relatedSkeletonHtml:()=>pageSkeletonHtml(t('shell:skeleton.loadingRecommendations'),{cards:true,className:'related-skeleton'}),
  mixRelated:seedId=>mixRelated(seedId),
  wireDrag:el=>wireDrag(el),
};
mediaState.itemDetailActions = {
  close:()=>closeItemDetail(),
  /* 顶栏的实体上下文跟着画出来的这一条走；队列的地址也在这时推，停在哪一条要等岛定下来。 */
  present:item=>{
    writeShell({presentedItem:item});
    const returnBars=detailReturnBarsContext;
    writeShell({barsContext:{type:'item',id:item.id,filters:returnBars?.type==='entity'
      ? {...returnBars.filters}:entityState.emptyEntityFilters()}});
    if(pendingQueueRoute){navigationState.queueOpenRequest=null;navigationState.route(`/assets/${item.id}?${pendingQueueRoute}`,false,overlayState('item'));writeShell({pendingQueueRoute:null})}
    loadingState.syncPageTitle(location.href);
    buildBars();
  },
  /* 取数时发现要换去别处：保存过的在线作品转关注详情，队列取不到退回普通详情，播放列表空了
     回列表页，条目已不在就收起舞台。壳一换舞台，岛这一次挂载就作废。 */
  redirect:to=>{
    const push=!!pendingQueueRoute;
    if(to.kind==='follow'){
      navigationState.queueOpenRequest=null;
      writeShell({pendingQueueRoute:null,followDetailReturnPath:detailReturnPath||'/'});
      navigationState.route(`/posts/${to.id}`,!push,overlayState('follow'));
      void openFollowDetail(to.id,false,null,true);return;
    }
    if(to.kind==='item'){void openItem(to.id,true);return}
    if(to.kind==='filter-error')receiptsState.toast({text:to.message});
    // 队列地址还没推、人就停在播放列表页上：只重读那一页。
    if(to.kind==='playlists'){if(push||location.pathname!=='/playlists')openRoutedPage('/playlists');else rereadPlaylists();return}
    disposeStage(false);
  },
  openQueueItem:(queue,id,push=true)=>void openQueue(queue.kind,queue.filterId??queue.playlistId??queue.seedId,id,push,null,{autoplay:queue.autoplay}),
  // 盘回来了就按正常路径重开，不在半路挂播放器；开着的队列跟着留下。
  reopen:()=>{
    const it=presentedItem;
    if(!it)return;
    const queue=activeQueue;
    if(queue)void openQueue(queue.kind,queue.filterId??queue.playlistId??queue.seedId,it.id,false);
    else void openItem(it.id,false);
  },
  checkSource:async key=>(await loadSourceStatus(true))[key]??null,
  /* 直接进「已保存」这一档。关注页的筛选照地址推导，所以状态要先写进地址，光设全局会被推回未看。 */
  openSavedFollow:()=>{
    followState.followAuthors=new Set();followState.followProviders=new Set();followState.followTags=new Set();followState.followWorks=new Set();followState.followMediaView='videos';
    followState.followDurMin=followState.followDurMax=0;followState.followQuery='';followState.followFilter='saved';openRoutedPage(followViewPath())},
  openEntity:(kind,name)=>openEntity(kind,name),
  openUnowned:()=>goHome({owner:'none'}),
  openRegion:region=>goHome({region:region||'none'}),
  openTag:tag=>commitContextFilter(filters=>{filters.tag=tag}),
  addToPlaylist:item=>openAddToPlaylist(item),
  saveMix:options=>saveMixAsPlaylist(options),
  openPlaylists:()=>openRoutedPage('/playlists'),
  reveal:id=>revealForIsland(id),
  sync:id=>syncForIsland(id),
  switchItem:(id,autoplay,time=0)=>{
    navigationState.route('/assets/'+id,true,overlayState('item'));
    void openItem(id,false,null,null,false,null,null,{time,autoplay});
  },
  readOnly:signal=>apiGet('/healthz',signal),
  trashChanged:async(disposal,undo,id)=>{
    if(!undo&&presentedItem?.id===id)await closeItemDetail();
    if(!mediaState.stageOpen())await reloadCurrentSurface();
  },
  toast:(message,{undo}={})=>receiptsState.actionReceipt(message,{undo}),
  failure:(action,error)=>receiptsState.actionFailure(action,error),
};
mediaState.immerseHost = {
  filters:()=>mediaState.immerseScope??state,
  seekSeconds:()=>preferencesState.appSettings.seekSeconds,
  resumeRestartPercent:()=>preferencesState.appSettings.resumeRestartPercent,
  sourceOffline:key=>preferencesState.sourceOffline(key),
  displayName:it=>javDisplayName(it),
  /* 每换一条用 replace 写地址：每划一下都往历史里塞一条，后退键就废了。 */
  route:id=>navigationState.route('/immerse?id='+id,true),
  closed:()=>{
    const back=mediaState.immerseReturn;
    mediaState.immerseScope=null;mediaState.immerseReturn=null;
    if(back)navigationState.navigatePath(back);else goHome();
  },
  openItem:id=>void openItem(id),
  openEntity:(kind,name)=>openEntity(kind,name),
  openUnowned:()=>goHome({owner:'none'}),
  toast:(message,{undo}={})=>receiptsState.actionReceipt(message,{undo}),
  warn:message=>receiptsState.toast({text:message},{sound:'warning'}),
  failure:(action,error)=>receiptsState.actionFailure(action,error),
};
mediaState.immerseOpen = ()=>!!immerseApi()?.isOpen();
applicationEffects.handler($('#immerseBtn'), 'onclick', ()=>openTok());
}
