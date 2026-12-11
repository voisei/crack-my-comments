// ==UserScript==
// @name         크랙 내 댓글 모아보기
// @namespace    crack-my-comments
// @version      0.1.0
// @description  열람한 댓글 응답에서 내 댓글만 브라우저에 저장하고 검색합니다.
// @match        https://crack.wrtn.ai/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
(() => {
  'use strict';
  const KEY = 'crack-my-comments:v1';
  let storageError = false;
  let active = '';
  let refresh = () => {};
  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; }
    catch { storageError = true; return {}; }
  };
  function target(raw) {
    try {
      const u = new URL(raw, location.href);
      if (u.origin !== 'https://crack-api.wrtn.ai') return null;
      const m = u.pathname.match(/^\/crack-api\/(feeds|stories|visual-novels)\/([^/]+)\/comments(?:\/[^/]+)?\/?$/);
      return m && { kind:m[1], id:m[2] };
    } catch { return null; }
  }
  function capture(raw, json, page) {
    const t = target(raw);
    if (!t || json?.result !== 'SUCCESS') return;
    const found = [];
    function visit(x, depth = 0) {
      if (!x || typeof x !== 'object' || depth > 12) return;
      if (x.isOwner === true && typeof x.content === 'string' && x._id && x.writer?.userId) {
        found.push(x);
      }
      if (Array.isArray(x)) x.forEach(v => visit(v, depth+1));
      else for (const [k,v] of Object.entries(x)) {
        if (k !== 'writer') visit(v, depth+1);
      }
    }
    visit(json.data);
    if (!found.length) return;
    const db = read();
    for (const c of found) {
      const owner = String(c.writer.userId);
      if (!/^[a-zA-Z0-9_-]+$/.test(owner) || owner === '__proto__' || owner === 'constructor') continue;
      const group = db[owner] ||= {nickname:'', comments:{}};
      group.nickname = String(c.writer.nickname || group.nickname || '내 계정');
      const key = t.kind + ':' + t.id + ':' + c._id;
      const old = group.comments[key];
      let link = old?.link || '';
      try {
        const p = new URL(page);
        if (p.origin === location.origin && p.pathname.split('/').includes(t.id)) link = p.origin+p.pathname;
      } catch {}
      group.comments[key] = {
        content:c.content, createdAt:c.createdAt || '', updatedAt:c.updatedAt || '',
        likes:Number(c.likeCount || 0), kind:t.kind, parentId:c.parentId || '', link
      };
      active = owner;
    }
    try { localStorage.setItem(KEY, JSON.stringify(db)); storageError = false; }
    catch { storageError = true; }
    refresh();
  }
  // Observe existing requests only. Never send a new API request.
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = function(input, ...args) {
      const url = typeof input === 'string' ? input : input?.url || String(input);
      const page = location.href;
      const promise = originalFetch.call(this,input,...args);
      if (target(url)) promise.then(r => {
        if (r.ok) r.clone().json().then(j=>capture(url,j,page)).catch(()=>{});
      }).catch(()=>{});
      return promise;
    };
  }
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  const meta = new WeakMap();
  XMLHttpRequest.prototype.open = function(method,url,...args) {
    meta.set(this, {url:String(url), page:location.href});
    return open.call(this,method,url,...args);
  };
  XMLHttpRequest.prototype.send = function(...args) {
    const m = meta.get(this);
    if (m && target(m.url)) this.addEventListener('load', () => {
      try {
        if (this.status >= 200 && this.status < 300) {
          const j = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);
          capture(m.url,j,m.page);
        }
      } catch {}
    },{once:true});
    return send.apply(this,args);
  };
  function ui() {
    if (!document.body || document.getElementById('cmc-host')) return;
    const host = document.createElement('div');
    host.id = 'cmc-host';
    host.style.cssText='position:fixed;bottom:20px;right:20px;z-index:2147483647';
    const root = host.attachShadow({mode:'open'});
    root.innerHTML = `<style>
      *{box-sizing:border-box} :host{font:14px system-ui,sans-serif;color:#25222b}
      button,input,select{font:inherit} button{cursor:pointer;border:0;border-radius:9px;padding:9px 12px;background:#eeeaf7;color:#35264e}
      #toggle{background:#7654bb;color:white;font-weight:700;box-shadow:0 4px 18px #0003}
      #panel{width:min(380px,calc(100vw - 40px));max-height:75vh;overflow:auto;background:white;border:1px solid #e0dbe8;border-radius:14px;padding:14px;margin-bottom:10px;box-shadow:0 6px 30px #0003}
      #panel[hidden]{display:none} header{display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:16px}
      input,select{width:100%;border:1px solid #ddd;border-radius:8px;padding:9px;margin-top:8px;background:white;color:#222}
      #status,small{color:#6d6479;font-size:12px;line-height:1.5} article{padding:12px 0;border-top:1px solid #eee;overflow-wrap:anywhere} p{margin:5px 0;white-space:pre-wrap} a{color:#7654bb} footer{display:flex;gap:6px;margin-top:10px}
    </style><section id="panel" hidden><header>💬 내 댓글 모아보기<button id="close">닫기</button></header>
    <select id="account" aria-label="저장 계정"></select><input id="query" placeholder="댓글 내용 검색">
    <select id="kind" aria-label="댓글 종류"><option value="">전체 종류</option><option value="stories">스토리</option><option value="feeds">피드</option><option value="visual-novels">비주얼 노벨</option></select>
    <select id="order" aria-label="정렬"><option value="new">최신순</option><option value="old">오래된순</option></select>
    <p id="status"></p><div id="list"></div><footer><button id="more" hidden>더 보기</button><button id="export">내보내기</button><button id="clear">저장 삭제</button></footer>
    <small>열람한 댓글 응답에서 확인된 내 댓글만 저장됩니다. 과거 전체 이력이 아닙니다.</small></section><button id="toggle">💬 내 댓글</button>`;
    document.body.appendChild(host);
    const $=id=>root.getElementById(id);
    let limit=100;
    const labels={feeds:'피드',stories:'스토리','visual-novels':'비주얼 노벨'};
    const selected=()=>read()[$('account').value]?.comments || {};
    function render() {
      if ($('panel').hidden) return;
      const db=read(); const prev=$('account').value;
      $('account').replaceChildren();
      const keys=Object.keys(db);
      if (!keys.length) $('account').add(new Option('수집된 계정 없음',''));
      for (const id of keys) $('account').add(new Option(db[id].nickname,id));
      $('account').value=keys.includes(prev)?prev:keys.includes(active)?active:keys[0]||'';
      const all=Object.values(db[$('account').value]?.comments||{});
      const q=$('query').value.trim().toLowerCase(), kind=$('kind').value;
      const items=all.filter(c=>(!kind||c.kind===kind)&&c.content.toLowerCase().includes(q))
        .sort((a,b)=>($('order').value==='new'?-1:1)*String(a.createdAt).localeCompare(String(b.createdAt)));
      $('status').textContent=(storageError?'저장 오류 · ':'')+'저장 '+all.length+'개 · 검색 '+items.length+'개';
      $('list').replaceChildren();
      for(const c of items.slice(0,limit)) {
        const a=document.createElement('article'), info=document.createElement('small'), p=document.createElement('p');
        const d=new Date(c.createdAt);
        info.textContent=(labels[c.kind]||c.kind)+(c.parentId?' · 대댓글':'')+' · '+(Number.isNaN(+d)?'날짜 미확인':d.toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+' · 좋아요 '+c.likes;
        p.textContent=c.content; a.append(info,p);
        if(c.link) {try {const u=new URL(c.link); if(u.origin===location.origin){const l=document.createElement('a');l.href=u.href;l.textContent='원래 페이지 열기';l.target='_blank';l.rel='noopener noreferrer';a.append(l);}}catch{}}
        $('list').append(a);
      }
      if(!items.length) $('list').textContent='검색 결과가 없습니다. 크랙에서 댓글 목록을 열어보세요.';
      $('more').hidden=items.length<=limit;
    }
    refresh=render;
    $('toggle').onclick=()=>{$('panel').hidden=!$('panel').hidden;render();};
    $('close').onclick=()=>{$('panel').hidden=true;};
    for(const id of ['account','query','kind','order']) $(id).addEventListener(id==='query'?'input':'change',()=>{limit=100;render();});
    $('more').onclick=()=>{limit+=100;render();};
    $('export').onclick=()=>{
      const b=new Blob([JSON.stringify(Object.values(selected()),null,2)],{type:'application/json'});
      const url=URL.createObjectURL(b), a=document.createElement('a');a.href=url;a.download='crack-my-comments.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    $('clear').onclick=()=>{
      const id=$('account').value;if(!id||!confirm('선택한 계정의 브라우저 저장 기록만 삭제할까요? 실제 댓글은 삭제되지 않습니다.'))return;
      const db=read();delete db[id];try{localStorage.setItem(KEY,JSON.stringify(db));}catch{storageError=true;}render();
    };
    window.addEventListener('storage',e=>{if(e.key===KEY)render();});
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',ui,{once:true});else ui();
})();
