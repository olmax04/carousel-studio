import {createRequire} from "node:module";import {writeFileSync,readFileSync,readdirSync} from "node:fs";
const sharp=createRequire(process.cwd()+"/package.json")("sharp");const S=process.env.S;let act=0;const q=[];const slot=async f=>{if(act>=4)await new Promise(r=>q.push(r));act++;try{for(let n=0;;n++)try{return await f()}catch(e){if(n>2)throw e}}finally{act--;q.shift()?.()}};
const l=await (await fetch(process.env.VIDORO_API_URL.replace(/\/$/,"")+"/offers")).json();const all=Array.isArray(l)?l:l.data||l.items||l.offers;
const want={moon:"Moonstone Penthouse",tarr:"Tarragon Residences – Apartment 201",relax:"Relax 2+1 Loft Penthouse",perid:"Peridot Residences"};
const url=p=>new URL(typeof p==="string"?p:p.url||p.src,"https://cms.cyprusglobal.eu").href;
await Promise.all(Object.entries(want).map(async([k,t])=>{const o=all.find(o=>o.title===t);
 console.log(k,JSON.stringify({loc:o.location,type:o.type,price:o.priceAmount,cur:o.priceCurrency,area:o.area,m2:o.areaM2,beds:o.beds,features:o.features}).slice(0,60),"\n  D:",(o.description||"").replace(/\s+/g," ").slice(0,40));
 const ph=o.photos.slice(0,16).map(url);if(ph.some(u=>!u.startsWith("https:")))throw 1;
 const im=await Promise.all(ph.map(async(u,i)=>{const b=await slot(async()=>{const r=await fetch(u,{signal:AbortSignal.timeout(20000)});return r.ok?Buffer.from(await r.arrayBuffer()):null});if(!b)return null;const j=await sharp(b).rotate().resize({width:1800,withoutEnlargement:true}).jpeg({quality:90}).toBuffer();writeFileSync(`${S}/obj/${k}-${i}.jpg`,j);return j}));
 await sheet(k,im.filter(Boolean))}));
async function sheet(k,im){const c=await Promise.all(im.map(async(b,i)=>({input:await sharp(await sharp(b).rotate().resize(300,220,{fit:"cover"}).toBuffer()).composite([{input:Buffer.from(`<svg width="60" height="40"><rect width="60" height="40"/><text x="8" y="30" font-size="28" fill="#fff">${i}</text></svg>`),left:0,top:0}]).toBuffer(),left:(i%8)*304,top:Math.floor(i/8)*224})));
 await sharp({create:{width:2432,height:Math.ceil(im.length/8)*224,channels:3,background:"#fff"}}).composite(c).jpeg().toFile(`${S}/obj/sheet-${k}.jpg`)}
const {DatabaseSync}=await import("node:sqlite");const R=process.env.ROOT+"/";const d=new DatabaseSync(R+"data.db",{readOnly:true});
for(const [k,id] of [["bratislava","d63e86ad"],["seaside","19a108f1"]]){const o=d.prepare("select photos from offers where id like ?").get(id+"%");const im=JSON.parse(o.photos).map(p=>readFileSync(R+"uploads/"+p.split("/").pop()));im.forEach((b,i)=>writeFileSync(`${S}/obj/${k}-${i}.jpg`,b));await sheet(k,im)}
const m=await Promise.all(["moon","tarr","relax","perid","bratislava","seaside"].map(async k=>sharp(await sharp(`${S}/obj/sheet-${k}.jpg`).extend({bottom:20,background:"#f0f"}).toBuffer()).toBuffer({resolveWithObject:true})));
let y=0;const c=m.map(x=>{const r={input:x.data,left:0,top:y};y+=x.info.height;return r});await sharp({create:{width:2432,height:y,channels:3,background:"#fff"}}).composite(c).jpeg({quality:80}).toFile(S+"/obj/all.jpg");
