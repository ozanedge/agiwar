import {build as bundle} from 'esbuild';
import {build as vite} from 'vite';
import {existsSync} from 'node:fs';
import {mkdir,readFile,readdir,writeFile,cp} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
const release = 'v39';
const page = async path => (await readFile(path,'utf8')).replaceAll('{{release}}',release);
const files = {};
await vite({root:'apps/web',logLevel:'error',build:{emptyOutDir:true}});
files['/play']=['text/html; charset=utf-8',await page('apps/web/dist/index.html')];
for (const dir of ['assets','units']) {
  for (const name of await readdir('apps/web/dist/'+dir)) {
    const path='/'+dir+'/'+name;
    const type={css:'text/css; charset=utf-8',js:'text/javascript',webp:'image/webp',json:'application/json'}[name.split('.').at(-1)];
    if (!type) throw Error('Missing media type '+path);
    files[path]=[type, await readFile('apps/web/dist'+path,type==='image/webp'?'base64':'utf8')];
  }
}
const engine=await bundle({entryPoints:['server/src/browser.ts'],bundle:true,platform:'browser',target:'es2022',define:{'process.env':'{}'},minify:true,write:false});
files['/battle.js']=['text/javascript',engine.outputFiles[0].text];
const invite=await page('worker/invite.html');
const src=await readFile('worker/index.js','utf8');
const worker=src+'\nexport default app('+JSON.stringify(files)+','+JSON.stringify(invite)+');\n';
await mkdir('dist/server',{recursive:true});
await writeFile('dist/server/index.js',worker);
// The Sites checkout supplies its project binding. Local builds need no account.
if (existsSync('.openai/hosting.json')) {
  await mkdir('dist/.openai',{recursive:true});
  await cp('.openai/hosting.json','dist/.openai/hosting.json');
}
await cp('drizzle','dist/drizzle',{recursive:true});
console.log('Worker bytes',worker.length,'gzip',gzipSync(worker).length);
