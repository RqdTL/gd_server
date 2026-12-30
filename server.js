const http=require('http');
const WebSocket=require('ws');
const server=http.createServer((req,res)=>{res.end('GD Server OK')});
const wss=new WebSocket.Server({server});
let players=new Map(),rooms=new Map(),id=0;
function roomList(){return [...rooms.entries()].map(([name,r])=>({name,count:r.players.size,hasPass:!!r.pass,host:r.host}))}
function sendRoom(room,obj){let r=rooms.get(room);if(!r)return;
wss.clients.forEach(ws=>{if(r.players.has(ws.id)&&ws.readyState==1)ws.send(JSON.stringify(obj))})}
wss.on('connection',ws=>{
ws.id=++id;players.set(ws.id,{name:'Player'+ws.id,d:0,level:-1,room:null});
ws.send(JSON.stringify({type:'rooms',rooms:roomList()}));
ws.on('message',m=>{try{let data=JSON.parse(m),me=players.get(ws.id);
if(data.type=='create'){
if(rooms.has(data.room)){ws.send(JSON.stringify({type:'error',msg:'Комната уже есть'}));return}
rooms.set(data.room,{pass:data.pass||'',players:new Set([ws.id]),host:ws.id});
me.room=data.room;me.name=data.name;
ws.send(JSON.stringify({type:'joined',room:data.room,host:true}));
sendRoom(data.room,{type:'chat',name:'🤖',msg:data.name+' создал комнату'})}
if(data.type=='join'){let r=rooms.get(data.room);
if(!r){ws.send(JSON.stringify({type:'error',msg:'Комнаты нет'}));return}
if(r.pass&&r.pass!=data.pass){ws.send(JSON.stringify({type:'error',msg:'Неверный пароль комнаты'}));return}
r.players.add(ws.id);me.room=data.room;me.name=data.name;
ws.send(JSON.stringify({type:'joined',room:data.room,host:r.host==ws.id}));
sendRoom(data.room,{type:'chat',name:'🤖',msg:data.name+' зашёл в комнату'})}
if(data.type=='progress'){me.name=data.name;me.d=data.d;me.level=data.level}
if(data.type=='chat'&&me.room)sendRoom(me.room,{type:'chat',name:me.name,msg:String(data.msg).slice(0,100)});
if(data.type=='race'&&me.room)sendRoom(me.room,{type:'race',level:data.level,by:me.name});
if(data.type=='finish'&&me.room)sendRoom(me.room,{type:'chat',name:'🏆',msg:me.name+' прошёл уровень! '+data.p+'%'});
}catch(e){}});
ws.on('close',()=>{let me=players.get(ws.id);
if(me&&me.room&&rooms.has(me.room)){let r=rooms.get(me.room);r.players.delete(ws.id);
if(r.players.size==0)rooms.delete(me.room);
else if(r.host==ws.id)r.host=[...r.players][0]}
players.delete(ws.id)})});
setInterval(()=>{let list=[...players.entries()].map(([i,p])=>({id:i,...p}));
wss.clients.forEach(ws=>{if(ws.readyState==1)ws.send(JSON.stringify({type:'state',you:ws.id,players:list,rooms:roomList()}))})},100);
server.listen(process.env.PORT||8080,()=>console.log('🌐 GD Server запущен'));
