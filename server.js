const http=require('http');
const WebSocket=require('ws');
const server=http.createServer((req,res)=>{res.end('GD Server OK')});
const wss=new WebSocket.Server({server});
let players=new Map(),id=0;
wss.on('connection',ws=>{
ws.id=++id;players.set(ws.id,{name:'Player'+ws.id,d:0,level:-1});
ws.on('message',m=>{try{let data=JSON.parse(m);
players.set(ws.id,{name:data.name||'Player'+ws.id,d:data.d||0,level:data.level})}catch(e){}});
ws.on('close',()=>players.delete(ws.id));
});
setInterval(()=>{
let list=[...players.entries()].map(([i,p])=>({id:i,...p}));
wss.clients.forEach(ws=>{if(ws.readyState==1)ws.send(JSON.stringify({you:ws.id,players:list}))});
},100);
server.listen(process.env.PORT||8080,()=>console.log('🌐 GD Server запущен'));
