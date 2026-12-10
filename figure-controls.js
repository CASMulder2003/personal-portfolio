/* Visible choices and searchable places, backed by the existing figure state. */
(() => {
  'use strict';
  const entries = [];
  const shortLabels = {
    'diagnostic-metric': {recall:'Recall',precision:'Precision',f1:'F1'},
    'network-strategy': {betweenness:'Betweenness',degree:'Degree',closeness:'Closeness'},
    'retail-map-view': {compare:'Both sites',A:'Emerson Park',B:'Near Elm Park',borough:'Whole borough'},
    'lighting-area': {all:'Full area',centre:'Canal district',north:'Amsterdam-Noord',southeast:'Bijlmer'},
  };
  function refresh(entry, force=false) {
    const {select,host,input}=entry;
    const signature=[...select.options].map(o=>`${o.value}:${o.textContent}:${o.disabled}`).join('|');
    if(signature!==entry.signature || force){
      entry.signature=signature;
      if(input){
        entry.list.replaceChildren(...[...select.options].filter(o=>o.value&&!o.disabled&&!/Loading|unavailable/.test(o.textContent)).map(o=>{
          const option=document.createElement('option');option.value=o.textContent.trim();return option;
        }));
      }else{
        host.replaceChildren(...[...select.options].map(o=>{
          const button=document.createElement('button');button.type='button';button.dataset.value=o.value;
          button.textContent=shortLabels[select.id]?.[o.value] || o.textContent;
          if(shortLabels[select.id]?.[o.value])button.title=o.textContent;
          button.addEventListener('click',()=>{
            if(select.disabled||o.disabled)return;
            select.value=o.value;select.dispatchEvent(new Event('change',{bubbles:true}));refresh(entry);
          });
          button.addEventListener('keydown',e=>{
            if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
            const buttons=[...host.querySelectorAll('button:not(:disabled)')];
            let i=buttons.indexOf(button);
            i=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
            e.preventDefault();buttons[i]?.focus();buttons[i]?.click();
          });
          return button;
        }));
      }
    }
    if(input){
      input.disabled=select.disabled;
      if(document.activeElement!==input){
        const o=select.selectedOptions[0];input.value=o&&!/Loading|Choose|unavailable/.test(o.textContent)?o.textContent.trim():'';
      }
    }else{
      [...host.children].forEach((b,i)=>{
        b.disabled=select.disabled||select.options[i].disabled;
        b.setAttribute('aria-pressed',String(select.value===b.dataset.value));
      });
    }
  }
  for(const select of document.querySelectorAll('select[data-figure-control]')){
    const label=select.closest('label')||document.querySelector(`label[for="${select.id}"]`);
    const name=select.getAttribute('aria-label')||label?.childNodes[0]?.textContent.trim()||'Figure options';
    if(label?.contains(select)){
      const wrapper=document.createElement('div');wrapper.className='figure-control-field';
      label.replaceWith(wrapper);wrapper.append(...label.childNodes);
    }
    const host=document.createElement('div');host.className='figure-choices';host.setAttribute('role','group');host.setAttribute('aria-label',name);
    select.before(host);select.hidden=true;select.setAttribute('aria-hidden','true');select.tabIndex=-1;
    const entry={select,host,signature:null};
    if(select.dataset.figureControl==='search'){
      host.className='figure-search';host.removeAttribute('role');
      const input=document.createElement('input'),list=document.createElement('datalist');
      input.type='search';input.id=select.id+'-search';list.id=input.id+'-list';
      input.setAttribute('list',list.id);input.setAttribute('aria-label',name);input.autocomplete='off';
      input.placeholder=select.dataset.placeholder||'Search by name';
      const apply=()=>{
        const option=[...select.options].find(o=>o.textContent.trim().toLowerCase()===input.value.trim().toLowerCase());
        if(option&&!option.disabled){select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));}
      };
      input.addEventListener('input',apply);input.addEventListener('change',apply);
      input.addEventListener('focus',()=>input.select());
      input.addEventListener('blur',()=>refresh(entry));
      host.append(input,list);Object.assign(entry,{input,list});
      if(label&&!label.contains(select))label.htmlFor=input.id;
    }else if(label){label.removeAttribute('for');}
    entries.push(entry);
    select.addEventListener('change',()=>refresh(entry));
    new MutationObserver(()=>refresh(entry)).observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','selected']});
    refresh(entry);
  }
  window.refreshFigureControls=()=>entries.forEach(entry=>refresh(entry));
  // Reset buttons and map shortcuts can change a backing value directly.
  document.addEventListener('click',window.refreshFigureControls);
  document.addEventListener('keyup',window.refreshFigureControls);
})();
