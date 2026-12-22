import { readFile, writeFile, readdir } from "node:fs/promises";
import {createRequire} from "node:module";const sharp=createRequire(process.env.ROOT+"/package.json")("sharp");
const R=process.env.ROOT!; const imp=(p:string)=>import(R+"/src/server/"+p);
const {createServerApp}=await imp("app.ts"),{openDatabase}=await imp("db.ts"),{createLocalStorage}=await imp("storage/local.ts"),{seedThemes}=await imp("carousel/themes.ts"),{createPlaywrightRenderer}=await imp("render/playwright.ts");
const S=process.env.S!, U=R+"/uploads/";
const db=await openDatabase(":memory:");await seedThemes(db);
const storage=await createLocalStorage(S+"/uploads"),renderer=createPlaywrightRenderer({});
// Stand-in for the model: continues the top row as a gradient; matte = blue/bright from the top.
const editor={async edit({image,prompt}:any){const b=Buffer.from(image.bytes);
 if(!prompt.includes("matte")){const raw=await sharp(b).removeAlpha().raw().toBuffer();const n=1080;const top=+(/(\d+)\s*%/.exec(prompt)?.[1]??40)*13.5;const med=[0,1,2].map(c=>{const v=[];for(let x=0;x<n;x++)v.push(raw[(Math.round(top+14)*n+x)*3+c]);return v.sort((a,b)=>a-b)[n>>1]});for(let y=0;y<top;y++){const k=Math.max(0,(y/top-.55)/.45)**1.6,g=.86+.14*y/top;for(let x=0;x<n;x++)for(let c=0;c<3;c++){const p=(y*n+x)*3+c;raw[p]=raw[p]*k+med[c]*g*(1-k)}}return {mime:"image/png",bytes:new Uint8Array(await sharp(raw,{raw:{width:n,height:1350,channels:3}}).png().toBuffer())}};
 const tmp=`${S}/m-${Math.random().toString(36).slice(2)}.png`;await writeFile(tmp,b);(await import("node:child_process")).execFileSync(S+"/mask",[tmp]);
 const {data,info}=await sharp(b).removeAlpha().raw().toBuffer({resolveWithObject:true});const W=info.width,H=info.height;let bld:any=null;try{bld=await sharp(await readFile(tmp+".mask.png")).resize(W,H,{fit:"fill"}).extractChannel(0).raw().toBuffer()}catch{}
 if(prompt.includes("main building")&&bld)return {mime:"image/png",bytes:new Uint8Array(await sharp(bld,{raw:{width:W,height:H,channels:1}}).png().toBuffer())};
 const m=Buffer.alloc(W*H,255),st:number[]=[];const cd=(p:number,q:number)=>Math.abs(data[p*3]-data[q*3])+Math.abs(data[p*3+1]-data[q*3+1])+Math.abs(data[p*3+2]-data[q*3+2]);
 const skyish=(p:number)=>{const[r,g,l]=[data[p*3],data[p*3+1],data[p*3+2]];return (l>g-4&&l>r-25&&l>60)||(r+g+l>420&&!(g>l+25&&g>r))};
 const go=(q:number,p:number)=>{if(!m[q]||(bld&&bld[q]>100)||!skyish(q)||q/W>H*.8||(p>=0&&cd(p,q)>=26))return;m[q]=0;st.push(q)};
 for(let x=0;x<W;x++)go(x,-1);while(st.length){const p=st.pop()!,x=p%W;if(x)go(p-1,p);if(x<W-1)go(p+1,p);if(p>=W)go(p-W,p);if(p+W<W*H)go(p+W,p)}
 // holes of sky seen through leaves
 for(let p=0;p<W*H*.7;p++)if(m[p]&&!(bld&&bld[p]>100)&&skyish(p)&&data[p*3+2]>150)m[p]=0;
 return {mime:"image/png",bytes:new Uint8Array(await sharp(m,{raw:{width:W,height:H,channels:1}}).median(3).png().toBuffer())}}};
const T:any={sk:{}};
const O:any={
moon:{lang:"ru",o:{title:"Moonstone Penthouse",location:"Larnaca",price:540000,area_m2:75,rooms:2,floor:"4"},p:[2,11,6,5,9,1],t:{headline:"Пентхаус у моря в Ларнаке",subline:"Открытый вид на Средиземное море",price:"540 000 €",cta_title:"Запишитесь на просмотр",cta_button:"Напишите нам в Instagram",highlights:"Вид на море\nСад на крыше\nКрытая парковка",place:"Ларнака",region:"Портовый город с набережной Финикудес и соляным озером."}},
tarr:{lang:"sk",o:{title:"Tarragon Residences",location:"Agioi Anargiroi",price:225000,area_m2:80,rooms:2},p:[9,4,12,14,3,8],t:{headline:"Nový byt neďaleko centra Larnaky",subline:"Terasa na večere vonku",price:"225 000 €",cta_title:"Dohodnite si obhliadku",cta_button:"Napíšte nám",highlights:"Priestranný balkón\nKryté parkovanie\nUzavretý areál",place:"Agioi Anargiroi",region:"Rezidenčná štvrť pri centre Larnaky, blízko obchodov a reštaurácií."}},
relax:{lang:"ru",o:{title:"Relax 2+1 Loft Penthouse",location:"esentepe",price:262500,currency:"GBP",area_m2:120,rooms:2},p:[1,4,0,6,5,2],t:{headline:"Пентхаус-лофт с террасой",subline:"Закрытый комплекс с садом",price:"262 500 £",cta_title:"Запишитесь на просмотр",cta_button:"Напишите нам в Instagram",highlights:"Два бассейна\nСпортзал и сауна\nОхрана",place:"Эсентепе",region:"Посёлок на северном побережье Кипра, между горами и морем."}},
perid:{lang:"sk",o:{title:"Peridot Residences",location:"Larnaca",price:null,area_m2:50,rooms:1},p:[5,2,3,11,13,8],t:{headline:"Byty so strešnou záhradou",subline:"Novostavba energetickej triedy A",price:"Cena na vyžiadanie",cta_title:"Opýtajte sa na voľné byty",cta_button:"Napíšte nám",highlights:"Strešná záhrada\nVeľký balkón\nKryté parkovanie",place:"Larnaka",region:"Prímorské mesto s promenádou Finikoudes a soľným jazerom."}},
seaside:{lang:"ru",o:{title:"Seaside Homes 4+1 Villa",location:"esentepe",price:1850000,currency:"GBP",area_m2:157,rooms:4},p:[1,4,0,2,3,5],t:{headline:"Вилла у моря в Эсентепе",subline:"Собственный бассейн у террасы",price:"1 850 000 £",cta_title:"Запишитесь на просмотр виллы",cta_button:"Напишите нам в Instagram",highlights:"Выход к пляжу",place:"Эсентепе",region:""}}};
const app=createServerApp({db,storage,renderer,config:{},imageEditor:editor,stepGenerator:{photos:async()=>({cover:0,pairs:[[1,2],[3,4]],cta_photo:5,panorama:null,dropped:[],notes:[]}),texts:async()=>T.sk,caption:async()=>({caption:"x",hashtags:[],alt_texts:[]})}});
const call=async(m:string,p:string,b?:any)=>{const r=await app.request(p,{method:m,...(b instanceof FormData?{body:b}:b?{headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}:{})});const t=await r.text();if(!r.ok)throw Error(m+p+t);return JSON.parse(t)};
const themes=(process.env.THEMES||"skyline,cream").split(",");
await Promise.all(Object.entries(O).map(async([k,{lang,o,p,t}]:any)=>{const photos:string[]=[];for(const i of p){const f=new FormData();f.append("file",new File([await readFile(`${S}/obj/${k}-${i}.jpg`)],i+".jpg",{type:"image/jpeg"}));photos.push((await call("POST","/api/uploads",f)).url)}
 for(const th of themes)try{const {id}=await call("POST","/api/offers",{kind:"sale",rooms_unit:"bedrooms",contact:"+421 900 000 000",photos,languages:[lang],theme_design_id:"theme-concept-"+th,...o});
 const st=`/api/offers/${id}/steps/`;await call("POST",st+"object/approve");await call("PUT",st+"photos",{cover:0,pairs:[[1,2],[3,4]],cta_photo:5});await call("POST",st+"photos/approve");
 let s:any={status:"ready"};if(th.scene??th!=="skyline")await call("POST",`/api/offers/${id}/scene`);if(th.scene??th!=="skyline")do{await new Promise(r=>setTimeout(r,200));s=await call("GET",`/api/offers/${id}/scene`)}while(s.status==="generating");
 if(s.status!=="ready"){console.log(k,th,"SCENE:",s.error);continue}
 await call("POST",st+"design/approve");await call("PUT",st+`texts?language=${lang}`,t);await call("POST",st+`texts/approve?language=${lang}`);const b=await call("POST",st+`slides/generate?language=${lang}`);if(b.warnings.length)console.log(k,th,JSON.stringify(b.warnings));
 const im:any[]=[];for(const n of[1,2,3,4,5]){const r=await app.request(`/api/carousels/${b.data.carousel_id}/slides/${n}.png?max_size=900`);if(!r.ok)console.log(k,n,await r.text());else im.push({input:Buffer.from(await r.arrayBuffer()),left:im.length*730,top:0})}
 await sharp({create:{width:3640,height:900,channels:3,background:"#888"}}).composite(im).png().toFile(`${S}/obj/out-${th}-${k}.png`);console.log(k,th,"ok")}catch(e:any){console.log(k,th,"ERR",e.message)}}));
await renderer.close();await db.close();
for(const th of themes){const im:any[]=[];for(const k of Object.keys(O))try{im.push({input:await sharp(`${S}/obj/out-${th}-${k}.png`).resize(2184).toBuffer(),left:0,top:im.length*560})}catch{}
 await sharp({create:{width:2184,height:im.length*560-20,channels:3,background:"#fff"}}).composite(im).jpeg({quality:88}).toFile(`${S}/obj/${th}.jpg`)}
