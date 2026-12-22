import {createRequire} from "node:module";const sharp=createRequire(process.cwd()+"/package.json")("sharp");const S=process.env.S,[th,o]=process.argv.slice(2);
const a=await sharp(S+`/out/${th}-ru.png`).resize(2184).toBuffer();const b=await sharp(S+`/obj/${th}.jpg`).toBuffer({resolveWithObject:true});
await sharp({create:{width:2184,height:560+b.info.height,channels:3,background:"#fff"}}).composite([{input:a,left:0,top:0},{input:b.data,left:0,top:560}]).jpeg({quality:88}).toFile(S+"/out/"+o)
