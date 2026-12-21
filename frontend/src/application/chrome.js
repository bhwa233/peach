/* chrome 域控制器：本域状态与动作，启动由 Application 的生命周期统一安装。 */
import { applicationEffects } from './effects';
import { closeAnchoredMenu, wireAnchoredMenu } from '../ui-kit';
import { narrowShell, openDrawer, openSettings } from './layout.js';
import { openConfigurationSection } from './playlists.js';
import { preferencesState } from './preferences.js';
import { applyTheme } from './../appearance/theme';
import { sidebarFootSkeletonHtml } from './../sidebar-skeleton';
import { t } from '../i18n';
export const chromeState = {  };



export function installChrome25() {
(()=>{
const effects=applicationEffects;
const nativeNodes=['#brandHome','#filterBtn','#settingsBtn'].map(selector=>{
  const node=document.querySelector(selector);
  return {node,parent:node.parentNode,next:node.nextSibling};
});
const drawer=document.querySelector('#drawer'),drawerInert=drawer.inert;
const previousPlace=preferencesState.placeSidebarHead;
const nativeBrand=nativeNodes[0].node;
const brandAttributes=['aria-label','aria-haspopup','aria-controls','aria-expanded'].map(name=>[name,nativeBrand.getAttribute(name)]);
effects.own(()=>{
  for(const {node,parent,next} of [...nativeNodes].reverse()){
    const target=parent.isConnected?parent:document.querySelector('.top');
    target.insertBefore(node,next?.parentNode===target?next:null);
  }
  for(const [name,value] of brandAttributes){if(value===null)nativeBrand.removeAttribute(name);else nativeBrand.setAttribute(name,value)}
  drawer.inert=drawerInert;
  if(preferencesState.placeSidebarHead===placeBrand)preferencesState.placeSidebarHead=previousPlace;
});
/* Board 外壳：媒体库选择、侧栏底部、玻璃折射。 */
document.documentElement.classList.toggle('board-high-contrast',localStorage.getItem('peach.high-contrast')==='true');
const boardBrand=document.querySelector('#brandHome');
boardBrand.setAttribute('aria-label',t('shell:libraryPicker.choose'));
const libraryPicker=document.createElement('div');libraryPicker.className='board-library-menu';libraryPicker.id='boardLibraryMenu';libraryPicker.hidden=true;libraryPicker.setAttribute('popover','manual');libraryPicker.setAttribute('role','dialog');libraryPicker.setAttribute('aria-label',t('shell:shared.library'));
document.body.append(libraryPicker);
effects.own(()=>libraryPicker.remove());
boardBrand.setAttribute('aria-haspopup','dialog');boardBrand.setAttribute('aria-controls',libraryPicker.id);
if(!boardBrand.querySelector('.board-library-chevron')){
  boardBrand.insertAdjacentHTML('beforeend','<svg class="board-library-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m5 6 3-3 3 3M5 10l3 3 3-3"/></svg>');
  const brandChevron=boardBrand.lastElementChild;effects.own(()=>brandChevron.remove());
}
effects.handler(boardBrand, 'onclick', event=>{event.preventDefault()});
const libraryFloating=wireAnchoredMenu(document.querySelector('#drawer'),boardBrand,libraryPicker,{side:true});
effects.own(libraryFloating.dispose);
/* 弹层里的内容（媒体库那一列、玻璃滑块、「管理媒体库」）与品牌键上的名字、记号归侧栏组件
   （`react/sidebar/sidebar-chrome.tsx`）；这里只留外壳、锚定与 Esc。 */
effects.listen(libraryPicker, 'keydown', event=>{if(event.key==='Escape'){event.stopPropagation();libraryFloating.setOpen(false);boardBrand.focus()}});
const boardToggle=document.querySelector('#filterBtn'),toggleHome=document.createComment('sidebar toggle');
(document.querySelector('.top')||boardToggle.closest('header')).prepend(toggleHome);
effects.own(()=>toggleHome.remove());
/* 底栏：明暗两档、配色钮与设置钮。组件（`react/sidebar/sidebar-chrome.tsx`）接管前先同步写一份同结构的
   骨架，抽屉第一次露出就是完整的底栏；组件画上后撤掉骨架、把设置钮挪进它自己的那一组，尺寸不变。 */
const boardFoot=document.createElement('div');boardFoot.className='board-sidebar-foot';boardFoot.dataset.sidebarFoot='';
effects.own(()=>boardFoot.remove());
boardFoot.innerHTML=sidebarFootSkeletonHtml(document.documentElement.classList.contains('dark'));
boardFoot.querySelector('[data-sidebar-foot-actions]').append(document.querySelector('#settingsBtn'));
document.querySelector('#drawer').append(boardFoot);
applyTheme();
/* 侧栏组件要用的那几样壳节点与动作：组件挂上时外壳已经装好。 */
const previousChrome=preferencesState.sidebarChrome;
preferencesState.sidebarChrome={foot:boardFoot,settings:document.querySelector('#settingsBtn'),libraryMenu:libraryPicker,brand:boardBrand,
  closeLibraryMenu:()=>libraryFloating.setOpen(false),
  manageLibraries:()=>{libraryFloating.setOpen(false);openDrawer(false);openConfigurationSection('library')},
  setTheme:mode=>{preferencesState.appSettings.theme=mode;preferencesState.saveSettings();applyTheme()}};
effects.own(()=>{preferencesState.sidebarChrome=previousChrome});
/* 品牌（媒体库选择）与开合键是壳里浮层的锚点，挪进侧栏标题行那个空槽：骨架画好时一次，路由树画上
   侧栏、换掉骨架时（`attached`）再一次。手机上抽屉收着时开合键回到顶栏原位，抽屉整块不可聚焦。 */
function placeBrand(){
  if(!effects.isActive)return;
  const head=document.querySelector('#drawerScroll > [data-sidebar-head]'),drawer=document.querySelector('#drawer');
  if(!head)return;
  boardBrand.setAttribute('aria-label',t('shell:libraryPicker.choose'));
  if(boardBrand.parentElement!==head)head.prepend(boardBrand);
  const expanded=drawer.classList.contains('open'),desktop=!narrowShell();
  if(desktop||expanded){if(boardToggle.parentElement!==head)head.append(boardToggle)}else if(boardToggle.parentElement!==toggleHome.parentElement)toggleHome.after(boardToggle);
  drawer.inert=!desktop&&!expanded;
}
preferencesState.placeSidebarHead=placeBrand;
placeBrand();
effects.listen(document, 'board:sidebar', placeBrand);
effects.listen.bind(applicationEffects, window)('resize',placeBrand);

let floatingScheduled=false;
function updateFloating(){
  floatingScheduled=false;
  document.body.classList.toggle('board-scrolled',scrollY>8);
}
effects.listen.bind(applicationEffects, window)('scroll',()=>{if(!floatingScheduled){floatingScheduled=true;effects.frame(updateFloating)}},{passive:true});effects.listen.bind(applicationEffects, window)('resize',updateFloating);updateFloating();

})();
openDrawer(!narrowShell()&&sessionStorage.getItem('board.sidebar')!=='closed');
}
