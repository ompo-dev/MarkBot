import {stat,readFile} from 'node:fs/promises';
const root='apps/web/dist';
for(const name of ['index.html','ui.js','style.css','build-version.json','markbot-icon.svg','markbot-logo.svg']){
 const file=await stat(root+'/'+name);
 if(!file.isFile()||file.size===0)throw Error('MISSING_BUILD_OUTPUT:'+name);
}
const html=await readFile(root+'/index.html','utf8');
const version=JSON.parse(await readFile(root+'/build-version.json','utf8')).version;
if(!/^[a-f0-9]{64}$/.test(version)||!html.includes('content="'+version+'"'))throw Error('INVALID_BUILD_VERSION');
console.log('Verified MarkBot web assets and build fingerprint');
