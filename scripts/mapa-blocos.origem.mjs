// Como mapa-sp.js e mapa-mini.js foram gerados (referência). Precisa do pacote polygon-clipping e de uma cópia do mapa-sp.js antigo (5 blocos) como old-sp.mjs.
import pc from 'polygon-clipping';import {writeFileSync} from 'node:fs';
import {AREAS as OLD,DIVISAS,TEMPLO} from './old-sp.mjs';
const J=async u=>{const r=await fetch(u);if(!r.ok)throw Error(u+r.status);return r.json()};
const dist=await J('https://raw.githubusercontent.com/codigourbano/distritos-sp/master/distritos-sp.geojson');
const pairs=f=>{const l=[];for(let i=0;i<f.length;i+=2)l.push([f[i],f[i+1]]);return l};
const bb=p=>{let a=1e9,b=-1e9,c=1e9,d=-1e9;for(const[x,y]of p){a=Math.min(a,x);b=Math.max(b,x);c=Math.min(c,y);d=Math.max(d,y)}return[a,b,c,d]};
const geo=bb(dist.features.flatMap(f=>f.geometry.coordinates.flat(2))),km=bb(Object.values(OLD).flat().flatMap(pairs));
const sx=(km[1]-km[0])/(geo[1]-geo[0]),sy=(km[3]-km[2])/(geo[3]-geo[2]);console.log('km/grau',sx,sy);
const proj=([a,b])=>[km[0]+(a-geo[0])*sx,km[2]+(b-geo[2])*sy];
const mp=g=>(g.type==='Polygon'?[g.coordinates]:g.coordinates).map(p=>p.map(r=>r.map(proj)));
const round=m=>m.map(p=>p.map(r=>r.map(a=>a.map(v=>Math.round(v*1000)/1000))));
const mun=async id=>round(mp((await J('https://servicodados.ibge.gov.br/api/v3/malhas/municipios/'+id+'?formato=application/vnd.geo%2Bjson&qualidade=intermediaria')).features[0].geometry));
const old=k=>OLD[k].map(r=>[pairs(r)]);
const itaq=pc.union(...dist.features.filter(f=>f.properties.ds_subpref==='ITAQUERA').map(f=>round(mp(f.geometry))));
const ids={abc:[3547809,3548807,3529401,3543303,3544103],diadema:[3513801],guarulhos:[3518800],jundiai:[3525904],mogi:[3530607],osasco:[3534401],sbc:[3548708]};
const A={};await Promise.all(Object.entries(ids).map(async([k,l])=>{const m=await Promise.all(l.map(mun));A[k]=m.length>1?pc.union(...m):m[0]}));
A.itaquera=itaq;A.leste=pc.difference(old('leste'),itaq);for(const k of['norte','sul','templo'])A[k]=old(k);
const area=r=>{let a=0;r.forEach((p,i)=>{const q=r[(i+1)%r.length];a+=p[0]*q[1]-q[0]*p[1]});return Math.abs(a/2)};
function dp(p,t){if(p.length<3)return p;const[a,b]=[p[0],p.at(-1)],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1e-9;let m=0,k=0;for(let i=1;i<p.length-1;i++){const d=L<1e-6?Math.hypot(p[i][0]-a[0],p[i][1]-a[1]):Math.abs((b[0]-a[0])*(a[1]-p[i][1])-(a[0]-p[i][0])*(b[1]-a[1]))/L;if(d>m){m=d;k=i}}return m>t?[...dp(p.slice(0,k+1),t).slice(0,-1),...dp(p.slice(k),t)]:[a,b]}
const simp=(r,t)=>{const o=r.slice();if(o[0][0]===o.at(-1)[0]&&o[0][1]===o.at(-1)[1])o.pop();const h=o.length>>1;const x=[...dp(o.slice(0,h+1),t).slice(0,-1),...dp([...o.slice(h),o[0]],t).slice(0,-1)];return x};
const R={};for(const k in A)R[k]=A[k].map(p=>p[0]).filter(r=>area(r)>1.5).map(r=>simp(r,.13));
const neutro=OLD.oeste.map(pairs);
// Jundiaí e Mogi ficam longe: aproxima em linha reta até sobrar uma faixa de 2,5 km.
const gap=(p,q)=>{let m=1e9;for(const a of p)for(const b of q)m=Math.min(m,Math.hypot(a[0]-b[0],a[1]-b[1]));return m};
for(const[k,sc]of[['jundiai',.68],['mogi',.66]]){const pts=R[k].flat(),b=bb(pts),c=[(b[0]+b[1])/2,(b[2]+b[3])/2],L=Math.hypot(c[0],c[1]-14);const u=[c[0]/L,(c[1]-14)/L];const others=[...Object.entries(R).filter(([o])=>o!==k).flatMap(([,r])=>r.flat()),...neutro.flat()];
 const base=R[k].map(r=>r.map(p=>[(p[0]-c[0])*sc,(p[1]-c[1])*sc]));let d=L,best=R[k];for(;d>0;d-=.5){const cand=base.map(r=>r.map(p=>[p[0]+u[0]*d,p[1]+14+u[1]*d]));if(gap(cand.flat(),others)<2.5)break;best=cand}console.log(k,'de',L.toFixed(0),'para',d.toFixed(0));R[k]=best}
const order=['abc','diadema','guarulhos','itaquera','jundiai','mogi','osasco','sbc','templo','leste','norte','sul'];
const flat=rs=>rs.map(r=>r.flat().map(v=>Math.round(v*100)/100));
const out=Object.fromEntries(order.map(k=>[k,flat(R[k])]));
for(const k of order){const b=bb(R[k].flat());console.log(k,R[k].length,R[k].flat().length,b.map(v=>v.toFixed(1)).join(' '),'area',R[k].reduce((s,r)=>s+area(r),0).toFixed(0))}
const all=bb([...order.flatMap(k=>R[k].flat()),...neutro.flat()]);console.log('tudo',all);
writeFileSync('../lq/public/mapa-sp.js','// Contornos dos 12 blocos. Coordenadas em km, x para leste e y para norte.\n// Fontes: distritos de São Paulo em codigourbano/distritos-sp (GeoSampa) e municípios na API de malhas do IBGE.\n// ABC = Santo André, São Caetano, Mauá, Ribeirão Pires e Rio Grande da Serra (São Bernardo e Diadema são blocos próprios).\n// Itaquera = distritos da subprefeitura. Jundiaí e Mogi das Cruzes foram aproximados e reduzidos para caber no telão.\n// NEUTRO: zona oeste da capital, que não é bloco; aparece apagada só para o mapa não ter um buraco.\nexport const TEMPLO = '+JSON.stringify(TEMPLO)+';\nexport const AREAS = '+JSON.stringify(out)+';\nexport const HOLES = {"leste":"itaquera"};   // Itaquera fica dentro da Zona Leste\nexport const NEUTRO = '+JSON.stringify(flat(neutro))+';\nexport const DIVISAS = '+JSON.stringify(DIVISAS)+';\n');
const S=7,M=([x,y])=>Math.round((x-all[0])*S)+' '+Math.round((all[3]-y)*S);const path=rs=>rs.map(r=>'M'+simp([...r,r[0]],.35).map(M).join('L')+'Z').join('');
writeFileSync('../lq/public/mapa-mini.js','// Mapa leve para o celular (mesma origem de mapa-sp.js).\nexport const MINI_BOX = "0 0 '+Math.ceil((all[1]-all[0])*S)+' '+Math.ceil((all[3]-all[2])*S)+'";\nexport const MINI = '+JSON.stringify(Object.fromEntries(order.map(k=>[k,path(R[k])+(k==='leste'?path(R.itaquera):'')])))+';\nexport const MINI_NEUTRO = '+JSON.stringify(path(neutro))+';\n');

// Depois disto (24/12/2026): a zona oeste (NEUTRO) foi unida ao contorno de Osasco, em km e no mapa leve, e NEUTRO deixou de existir.
