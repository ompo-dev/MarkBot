import {stat,readFile} from 'node:fs/promises';
const root='apps/web/dist';
for(const name of ['index.html','ui.js','style.css','build-version.json','markbot-icon.svg','markbot-logo.svg','assets/markbot-social-v1.png']){
 const file=await stat(root+'/'+name);
 if(!file.isFile()||file.size===0)throw Error('MISSING_BUILD_OUTPUT:'+name);
}
const html=await readFile(root+'/index.html','utf8');
const version=JSON.parse(await readFile(root+'/build-version.json','utf8')).version;
if(!/^[a-f0-9]{64}$/.test(version)||!html.includes('content="'+version+'"'))throw Error('INVALID_BUILD_VERSION');
console.log('Verified MarkBot web assets and build fingerprint');

const social=await readFile(root+'/assets/markbot-social-v1.png');
if(social.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||social.readUInt32BE(16)!==1200||social.readUInt32BE(20)!==630)throw Error('INVALID_SOCIAL_IMAGE');
for(const property of ['og:title','og:description','og:url','og:image','og:image:width','og:image:height'])if(!html.includes('property="'+property+'"'))throw Error('MISSING_SOCIAL_META:'+property);
if(!html.includes('content="https://markbot-one.vercel.app/assets/markbot-social-v1.png"')||!html.includes('name="twitter:card" content="summary_large_image"'))throw Error('INVALID_SOCIAL_META');
console.log('Verified MarkBot Open Graph and social card');
