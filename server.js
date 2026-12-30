const http=require('http');
const WebSocket=require('ws');
const server=http.createServer((req,res)=>{res.end('GD Server OK')});
const wss=new WebSocket.Server({server});
let players=new Map(),rooms=new Map(),id=0;
function roomList(){
return [...rooms.entries()].map(([name,r])=>({name,count:r.players.size,hasPass:!!r.pass}));
}
wss.on('connection',ws=>{
ws.id=++id;
players.set(ws.id,{name:'Player'+ws.id,d:0,level:-1,room:null});
ws.send(JSON.stringify({type:'rooms',rooms:roomList()}));
ws.on('message',m=>{
try{let data=JSON.parse(m),me=players.get(ws.id);
if(data.type=='create'){
if(rooms.has(data.room)){ws.send(JSON.stringify({type:'error',msg:'Комната уже есть'}));return}
rooms.set(data.room,{pass:data.pass||'',players:new Set([ws.id])});
me.room=data.room;me.name=data.name;
ws.send(JSON.stringify({type:'joined',room:data.room}));
}
if(data.type=='join'){
let r=rooms.get(data.room);
if(!r){ws.send(JSON.stringify({type:'error',msg:'Комнаты нет'}));return}
if(r.pass&&r.pass!=data.pass){ws.send(JSON.stringify({type:'error',msg:'Неверный пароль комнаты'}));return}
r.players.add(ws.id);me.room=data.room;me.name=data.name;
ws.send(JSON.stringify({type:'joined',room:data.room}));
}
if(data.type=='progress'){me.name=data.name;me.d=data.d;me.level=data.level}
}catch(e){}});
ws.on('close',()=>{
let me=players.get(ws.id);
if(me&&me.room&&rooms.has(me.room)){
rooms.get(me.room).players.delete(ws.id);
if(rooms.get(me.room).players.size==0)rooms.delete(me.room);
}
players.delete(ws.id)});
});
setInterval(()=>{
let list=[...players.entries()].map(([i,p])=>({id:i,...p}));
wss.clients.forEach(ws=>{
if(ws.readyState==1)ws.send(JSON.stringify({type:'state',you:ws.id,players:list,rooms:roomList()}))});
},100);
server.listen(process.env.PORT||8080,()=>console.log('🌐 GD Server запущен'));
