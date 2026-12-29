import {createServer} from 'node:http';
import {database} from './db.mjs';
import worker from '../dist/server/index.js';
const portArg=process.argv.indexOf('--port');
const port=Number(portArg===-1 ? (process.env.PORT||5173) : process.argv[portArg+1]);
const env={DB:database(),GAME_PASSWORD:'local-preview-only'};
createServer(async(req,res)=>{
  try {
    const origin=req.headers.origin || ('http://'+req.headers.host);
    const body=[];
    for await(const chunk of req) body.push(chunk);
    const request=new Request(new URL(req.url,origin),{headers:req.headers,method:req.method,body:body.length?Buffer.concat(body):null});
    const out=await worker.fetch(request,env);
    res.writeHead(out.status,Object.fromEntries(out.headers.entries()));
    res.end(Buffer.from(await out.arrayBuffer()));
  }catch(e){ console.error(e); res.writeHead(500).end(); }
}).listen(port,'0.0.0.0',()=>console.log('Preview port',port));
