/* Business rules shared by the demo and the automated unit tests. */
(function (root) {
  const species = [
    {name:'Perche', fields:[]}, {name:'Féra', fields:['count','large','bottom']},
    {name:'Truite', fields:['count']}, {name:'Omble', fields:['count','bottom']},
    {name:'Lotte', fields:[]}, {name:'Gardon', fields:[]},
    {name:'Écrevisse', fields:[]}, {name:'Brochet', fields:['count']},
    {name:'Silure', fields:['count']}, {name:'Autres', fields:[]}
  ];
  // Date simulée : la démonstration se comporte comme si l'on était le 24 septembre 2026.
  const DEMO_TODAY = '2026-09-24';
  // Seuil de simple demande de confirmation (oubli de virgule). Hypothèse à valider avec les pêcheurs.
  const UNUSUAL_KG = 300;
  const clean = v => String(v ?? '').replace(/\s/g, '');
  const number = v => { const t = clean(v); return /^-?\d+([.,]\d*)?$/.test(t) ? Number(t.replace(',', '.')) : NaN; };
  const round = v => Math.round(v * 100) / 100;
  const iso = (month, day) => month + '-' + String(day).padStart(2,'0');
  function daysIn(month) { const [y,m] = month.split('-').map(Number); return new Date(y,m,0).getDate(); }
  const DATE = /^(\d{4}-(?:0[1-9]|1[0-2]))-(\d{2})$/;
  // Jour réel au format AAAA-MM-JJ, jamais après `today` : sert à la saisie rétroactive.
  function pastDate(date, today) {
    const [,month,day] = DATE.exec(String(date ?? '')) || [];
    return Boolean(month && +day >= 1 && +day <= daysIn(month) && date <= today);
  }
  function shiftDay(date, delta) {
    const [y,m,d] = date.split('-').map(Number), t = new Date(y,m-1,d+delta);
    return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');
  }
  // Poids par espèce d'une journée, du plus lourd au plus léger. Une journée vide donne une liste vide, pas un zéro.
  function speciesTotals(entry) {
    const t = {};
    for (const c of entry?.captures || []) t[c.species] = round((t[c.species] || 0) + c.kg);
    return Object.entries(t).sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
  }
  // Journées avec au moins une capture, de la plus récente à la plus ancienne.
  // Ni les journées vides ni les sorties « sans capture » n'y figurent.
  function catchDays(data) {
    return Object.keys(data).filter(d => data[d]?.captures?.length).sort().reverse();
  }
  function shiftMonth(month, delta) {
    const [y,m] = month.split('-').map(Number), d = new Date(y,m-1+delta,1);
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
  }
  function validate(raw) {
    const spec = species.find(s=>s.name===raw.species), errors = {};
    if(!spec) errors.species='Choisissez une espèce.';
    const kg = number(raw.kg), decimals = (clean(raw.kg).split(/[.,]/)[1] || '').length;
    if(!clean(raw.kg)) errors.kg='Saisissez le poids, par exemple 12,5.';
    else if(!Number.isFinite(kg)) errors.kg='Saisissez uniquement un nombre, par exemple 12,5.';
    else if(kg<=0) errors.kg='Le poids doit être supérieur à 0.';
    else if(decimals>2) errors.kg='Deux chiffres maximum après la virgule, par exemple 12,55.';
    else if(kg>99999) errors.kg='Ce poids est trop élevé. Vérifiez la saisie.';
    const capture = {species:raw.species,kg:round(kg)};
    for (const f of spec?.fields||[]) {
      const v=number(raw[f]);
      if(!clean(raw[f])) errors[f]=f==='count'?'Saisissez le nombre de poissons.':'Saisissez un nombre. Indiquez 0 si aucun.';
      else if(!Number.isInteger(v) || v<0 || v>99999) errors[f]='Saisissez un nombre entier, sans virgule ni signe moins.';
      capture[f]=v;
    }
    return {errors,capture};
  }
  // Avec `today`, les jours futurs vides sont « à venir » et non manquants.
  function summary(data,month,filter='Toutes les espèces',today='9999-12-31') {
    const bySpecies={}, count={filled:0,zero:0,missing:0,upcoming:0}; let total=0;
    for(let i=1;i<=daysIn(month);i++){
      const entry=data[iso(month,i)];
      if(!entry||(!entry.zero&&!entry.captures?.length)) {iso(month,i)>today?count.upcoming++:count.missing++;continue;}
      if(entry.zero){count.zero++;count.filled++;continue;}
      count.filled++;
      for(const c of entry.captures) {
        if(filter!=='Toutes les espèces' && filter!==c.species)continue;
        total+=c.kg;bySpecies[c.species]=round((bySpecies[c.species]||0)+c.kg);
      }
    }
    return {...count,total:round(total),bySpecies};
  }
  function saveCapture(data,date,raw,id) {
    const v=validate(raw); if(Object.keys(v.errors).length)return v;
    const e=data[date]||{zero:false,captures:[]};
    const capture={...v.capture,id:id||globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random()};
    if(id&&!e.captures.some(c=>c.id===id))return {errors:{form:'Capture introuvable.'}};
    data[date]={zero:false,captures:id?e.captures.map(c=>c.id===id?capture:c):[...e.captures,capture]};
    return {errors:{},capture};
  }
  function removeCapture(data,date,id) {
    const e=data[date];if(!e)return false;
    const next=e.captures.filter(c=>c.id!==id);
    if(next.length===e.captures.length)return false;
    if(next.length)data[date]={zero:false,captures:next};else delete data[date];
    return true;
  }
  function markZero(data,date) {
    if(data[date]?.captures?.length)return false;
    data[date]={zero:true,captures:[]};return true;
  }
  function missingDays(data,month,today='9999-12-31') {
    return Array.from({length:daysIn(month)},(_,i)=>iso(month,i+1)).filter(d=>d<=today&&!data[d]);
  }
  // Relit des données stockées : conserve ce qui est valide, compte ce qui est écarté.
  function restore(raw) {
    const data={};let dropped=0;
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
    for(const [date,e] of Object.entries(raw)) {
      const [,month,day]=DATE.exec(date)||[];
      if(!month||+day<1||+day>daysIn(month)||!e||typeof e!=='object'){dropped++;continue;}
      const captures=[];
      for(const c of Array.isArray(e.captures)?e.captures:[]) {
        const v=c&&typeof c==='object'?validate(c):null;
        if(!v||Object.keys(v.errors).length||typeof c.id!=='string'){dropped++;continue;}
        captures.push({...v.capture,id:c.id});
      }
      if(captures.length)data[date]={zero:false,captures};
      else if(e.zero===true)data[date]={zero:true,captures:[]};
      else if(!e.captures?.length)dropped++;
    }
    return {data,dropped};
  }
  // Empreinte courte : sert à signaler qu'un mois a changé depuis son export.
  function fingerprint(text) {
    let h=5381;for(const ch of text)h=(h*33^ch.codePointAt(0))>>>0;return h.toString(36);
  }
  function demoData(){
    const d={};let id=0;
    function add(month,day,name,kg,extra={}){const date=iso(month,day);d[date]??={zero:false,captures:[]};d[date].captures.push({id:'demo-'+(++id),species:name,kg,...extra});}
    for(const [day,kg] of [[2,47],[4,55],[8,62],[10,47],[14,63],[18,70],[21,65],[23,61]])add('2026-09',day,'Perche',kg);
    add('2026-09',24,'Perche',28);add('2026-09',24,'Écrevisse',8);
    for(const day of [5,12,19])markZero(d,iso('2026-09',day));
    for(const [month,total] of [['2026-06',598],['2026-07',520],['2026-08',259],['2025-06',550],['2025-07',480],['2025-08',300],['2025-09',470]]) {
      for(let i=0;i<4;i++)add(month,2+i*6,'Perche',i===3?total-3*Math.floor(total/4):Math.floor(total/4));
    }
    // Août : chaque journée sans prise est notée « sans capture » (exemple de sorties notées à 0).
    for(const day of missingDays(d,'2026-08'))markZero(d,day);
    return d;
  }
  // Statuts du CSV : « Non renseigné » (aucune saisie, ce n'est pas un zéro), « Sans capture » (sortie notée à 0),
  // « À venir », « Renseigné ». Aucun n'impose de remplir chaque journée.
  function csv(data,month,today='9999-12-31') {
    const header=['Date','Espèce','Poids (kg)','Nombre','Grands pics','Pics de fond','Statut'];
    const rows=[header];
    for(let i=1;i<=daysIn(month);i++){
      const date=iso(month,i),e=data[date];
      if(!e)rows.push([date,'','','','','',date>today?'À venir':'Non renseigné']);
      else if(e.zero)rows.push([date,'','0','','','','Sans capture']);
      else for(const c of e.captures)rows.push([date,c.species,String(c.kg).replace('.',','),c.count??'',c.large??'',c.bottom??'','Renseigné']);
    }
    return '\ufeff'+rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
  }
  const api={DEMO_TODAY,UNUSUAL_KG,species,number,missingDays,pastDate,shiftDay,speciesTotals,catchDays,restore,fingerprint,daysIn,shiftMonth,iso,validate,summary,saveCapture,removeCapture,markZero,demoData,csv};
  if(typeof module!=='undefined')module.exports=api;else root.CarnetModel=api;
})(globalThis);
