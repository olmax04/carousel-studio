import { readFile, writeFile, readdir } from "node:fs/promises";
import {createRequire} from "node:module";const sharp=createRequire(process.env.ROOT+"/package.json")("sharp");
const R=process.env.ROOT!; const imp=(p:string)=>import(R+"/src/server/"+p);
const {createServerApp}=await imp("app.ts"),{openDatabase}=await imp("db.ts"),{createLocalStorage}=await imp("storage/local.ts"),{seedThemes}=await imp("carousel/themes.ts"),{createPlaywrightRenderer}=await imp("render/playwright.ts");
const S=process.env.S!, U=R+"/uploads/";
const db=await openDatabase(":memory:");await seedThemes(db);
const storage=await createLocalStorage(S+"/uploads"),renderer=createPlaywrightRenderer({});
// Stand-in for the model: continues the top row as a gradient; matte = blue/bright from the top.
const editor={async edit({image,prompt}:any){const b=Buffer.from(image.bytes);
 if(!prompt.includes("matte")){const c=await sharp(b).extract({left:500,top:640,width:40,height:6}).resize(1,1).removeAlpha().raw().toBuffer();const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(${c[0]*.75},${c[1]*.8},${c[2]*.9})"/><stop offset=".48" stop-color="rgb(${c.join()})"/></linearGradient></defs><rect width="1080" height="1350" fill="url(#g)"/></svg>`;return {mime:"image/png",bytes:new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer())}}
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
const T:any={sk:{headline:"Vila s výhľadom na more",subline:"Vlastná záhrada a veľká terasa",price:"650 000 €",cta_title:"Dohodnite si obhliadku",cta_button:"Napíšte nám",highlights:"Výhľad na more\nZáhrada s kvetmi\nPodzemné parkovanie",region:"Pokojná prímorská štvrť pri Protarase s malými plážami a zátokami."},ru:{headline:"Вилла у моря",subline:"Свой сад и большая терраса",price:"650 000 €",cta_title:"Запишитесь на просмотр виллы",cta_button:"Напишите нам в Instagram",highlights:"Вид на море\nКрытая веранда\nПодземный паркинг",place:"Каппарис",region:"Тихий прибрежный район рядом с Протарасом, с небольшими пляжами и бухтами."}};
const app=createServerApp({db,storage,renderer,config:{},imageEditor:editor,stepGenerator:{photos:async()=>({cover:0,pairs:[[1,2],[3,4]],cta_photo:5,panorama:null,dropped:[],notes:[]}),texts:async()=>T.sk,caption:async()=>({caption:"x",hashtags:[],alt_texts:[]})}});
const call=async(m:string,p:string,b?:any)=>{const r=await app.request(p,{method:m,...(b instanceof FormData?{body:b}:b?{headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}:{})});const t=await r.text();if(!r.ok)throw Error(m+p+t);return JSON.parse(t)};
const files=(await readdir(U)).filter(f=>f.endsWith(".jpg")).sort();const photos=[];
for(const i of [15,19,9,8,2,17]){const f=new FormData();f.append("file",new File([await readFile(U+files[i])],i+".jpg",{type:"image/jpeg"}));photos.push((await call("POST","/api/uploads",f)).url)}
const themes=(await call("GET","/api/themes")).filter((t:any)=>t.id.startsWith("theme-concept"));
await Promise.all(themes.map(async(th:any)=>{const short=th.id.split("-").pop();
 const pv=await app.request(`/api/designs/${th.id}/render?max_size=700`);await writeFile(`${S}/out/${short}-preview.png`,Buffer.from(await pv.arrayBuffer()));
 const {id}=await call("POST","/api/offers",{kind:"sale",title:"Alabaster Villa",location:"Kapparis",price:650000,area_m2:234,rooms:4,contact:"+421 900 000 000",photos,languages:["sk","ru"],theme_design_id:th.id});
 const st=`/api/offers/${id}/steps/`;await call("POST",st+"object/approve");await call("PUT",st+"photos",{cover:0,pairs:[[1,2],[3,4]],cta_photo:5});await call("POST",st+"photos/approve");
 let s:any={status:"ready"};if(th.scene??th!=="skyline")await call("POST",`/api/offers/${id}/scene`);if(th.scene??th!=="skyline")do{await new Promise(r=>setTimeout(r,200));s=await call("GET",`/api/offers/${id}/scene`)}while(s.status==="generating");
 if(s.status!=="ready"){console.log(short,s.error);return}
 if(0)console.log(JSON.stringify(await db.query("select data from offer_scenes where offer_id=?",[id]))); await call("POST",st+"design/approve");
 for(const l of["sk","ru"]){await call("PUT",st+`texts?language=${l}`,T[l]);await call("POST",st+`texts/approve?language=${l}`);const b=await call("POST",st+`slides/generate?language=${l}`);if(0)console.log(JSON.stringify((JSON.parse((await db.query("select canvas_json from pages where design_id=? order by sort_order",[b.data.design_id]))[0].canvas_json).objects).find((o:any)=>o.fieldName==="status_word")));if(b.warnings.length)console.log(short,l,JSON.stringify(b.warnings));
  const im=[];for(const n of[1,2,3,4,5]){const r=await app.request(`/api/carousels/${b.data.carousel_id}/slides/${n}.png?max_size=900`);if(!r.ok)console.log(short,l,n,await r.text());else im.push({input:Buffer.from(await r.arrayBuffer()),left:im.length*730,top:0})}
  await sharp({create:{width:3640,height:900,channels:3,background:"#888"}}).composite(im).png().toFile(`${S}/out/${short}-${l}.png`)}
 console.log(short,"ok")}));
await renderer.close();await db.close();
