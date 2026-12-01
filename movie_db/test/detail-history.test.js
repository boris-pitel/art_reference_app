import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createDetailHistory} from '../public/detail-history.js';

test('nested similar films unwind to the exact saved views, and a new catalogue film starts a new trail',()=>{
 const history=createDetailHistory(),root=history.open(),rootNodes=[{selectedCountry:'Sweden',results:[3,4]}];
 const child=history.open({id:1,nodes:rootNodes}),childNodes=[{selectedCountry:'France',results:[5,6]}];
 history.open({id:3,nodes:childNodes});
 assert.equal(history.back().nodes,childNodes);assert.equal(history.request,child);
 const previous=history.back();assert.equal(previous.id,1);assert.equal(previous.nodes,rootNodes);assert.equal(history.request,root);
 assert.equal(history.canGoBack,false);
 history.open({id:1,nodes:rootNodes});history.open();
 assert.equal(history.canGoBack,false);assert.equal(history.back(),null);
});

test('a late response from an abandoned child cannot match a new child after returning to the list',async()=>{
 const history=createDetailHistory(),root=history.open();let resolveOld;
 const oldRequest=history.open({id:1}),oldResponse=new Promise(resolve=>resolveOld=resolve);let displayed='';
 const pending=oldResponse.then(value=>{if(history.request===oldRequest)displayed=value;});
 history.back();assert.equal(history.request,root);
 const newRequest=history.open({id:1});assert.ok(newRequest>oldRequest);
 resolveOld('wrong child');await pending;assert.equal(displayed,'');
 history.close();assert.equal(history.canGoBack,false);assert.ok(history.request>newRequest);
});

test('Escape restores the list, focus, URL and scroll; closing the root finally returns to the catalogue',()=>{
 const trail=createDetailHistory(),root=trail.open(),nodes=[{filter:'Sweden',results:['A','B']}];let focused=false,prevented=false;
 const child=trail.open({id:2248,nodes,scrollTop:620,mode:'themes',controller:null,trigger:{focus(options){focused=options.preventScroll;}}});
 const listeners={},dialog={open:true,scrollTop:0,addEventListener(type,handler){listeners[type]=handler;},close(){this.open=false;listeners.close();}},content={replaceChildren(...children){this.children=children;}},close={setAttribute(name,value){this[name]=value;}};
 const context={navigation:null,restoringView:false,detailHistory:trail,detailRequest:child,similarController:null,openMovieId:27911,similarityModePreference:'story',
  $:id=>({details:dialog,'detail-content':content,close})[id],URL,location:{href:'https://movies.painterreference.com/?movie=27911&country=Sweden'},
  history:{replaceState(_a,_b,url){context.location.href=new URL(url,context.location.href).href;}},requestAnimationFrame:callback=>callback()};
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const helpers=app.slice(app.indexOf('function updateDetailCloseButton'),app.indexOf('async function showDetails'));
 const start=app.indexOf("$('close').onclick = closeDetails;");
 const handlers=app.slice(start,app.indexOf('controls.filter(id=>',start));
 vm.runInNewContext(helpers+handlers,context);
 listeners.cancel({preventDefault(){prevented=true;}});
 assert.equal(prevented,true);assert.equal(dialog.open,true);assert.equal(context.openMovieId,2248);
 assert.equal(content.children[0],nodes[0]);assert.equal(dialog.scrollTop,620);assert.equal(focused,true);
 assert.equal(context.detailRequest,root);assert.equal(context.similarityModePreference,'themes');
 assert.equal(new URL(context.location.href).searchParams.get('movie'),'2248');
 close.onclick();assert.equal(dialog.open,false);assert.equal(context.openMovieId,null);
 assert.equal(new URL(context.location.href).searchParams.has('movie'),false);
 assert.equal(new URL(context.location.href).searchParams.get('country'),'Sweden');
});

test('saved detail trails restore their handlers while request numbers stay unique',()=>{const h=createDetailHistory(),root=h.open(),child=h.open({id:1}),saved=h.snapshot();h.close();const fresh=h.open();h.restore(saved);assert.equal(h.request,child);assert.equal(h.back().id,1);assert.equal(h.request,root);assert.ok(h.refresh()>fresh);});
