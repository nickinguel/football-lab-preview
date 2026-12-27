import * as THREE from '../vendor/three.module.min.js';
import { loadPlayerHuman, disposeHuman, A } from './shared-runtime.js';
import { interpolate, bodyPose, mix, clamp, carryContactFromFrame, carryVisualContact } from './core-motion.js';
import { ballTexture, rotateBall } from './ball-visual.js';

const $ = id => document.getElementById(id);
const canvas=$('pitch'), actors=new Map();
let renderer;
try {renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});}
catch(e){$('status').textContent='WebGL indisponible sur cet appareil.';throw e;}
renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));
renderer.outputColorSpace=THREE.SRGBColorSpace;
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x101925);
scene.add(new THREE.HemisphereLight(0xe7f1ff,0x28452d,1.8));
const sun=new THREE.DirectionalLight(0xffffff,2);
sun.position.set(-5,12,8);scene.add(sun);
const camera=new THREE.PerspectiveCamera(48,1,.1,260);
const target=new THREE.Vector3(), cameraOffset=new THREE.Vector3();
let zoom=20;
for(let i=0;i<18;i++){
	const grass=new THREE.Mesh(new THREE.PlaneGeometry(105/18,68),new THREE.MeshStandardMaterial({color:i%2?0x2d7c3e:0x328748,roughness:1}));
	grass.rotation.x=-Math.PI/2;grass.position.x=-52.5+(i+.5)*105/18;scene.add(grass);
}
const white=new THREE.LineBasicMaterial({color:0xf1f7f1,transparent:true,opacity:.86});
function line(pts){scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(([x,y])=>new THREE.Vector3(x,.015,-y))),white));}
line([[-52.5,-34],[52.5,-34],[52.5,34],[-52.5,34],[-52.5,-34]]);
line([[0,-34],[0,34]]);line(Array.from({length:97},(_,i)=>[9.15*Math.cos(i*Math.PI/48),9.15*Math.sin(i*Math.PI/48)]));
for(const side of [-1,1]){const x=side*52.5,e=x-side*16.5;line([[x,-20.16],[e,-20.16],[e,20.16],[x,20.16]]);}
const ballMesh=new THREE.Mesh(new THREE.SphereGeometry(.11,18,14),new THREE.MeshStandardMaterial({map:ballTexture(),roughness:.5}));
const shadow=new THREE.Mesh(new THREE.CircleGeometry(.17,18).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:.3,depthWrite:false}));
scene.add(ballMesh,shadow);
const kits={Home:{shirt:0x4fb3e8,shorts:0x10223a,socks:0x4fb3e8,ink:'#10223a'},Away:{shirt:0xe8452c,shorts:0x141414,socks:0xe8452c,ink:'#ffffff'}};
let session=null,chosen=2,chosenOpposed=false,chosenBallPhysics=false,generation=0,queue=[],time=0,playing=false,busy=null,ended=null,hasStarted=false,last=performance.now(),lastOverlay=-1,lastCarryContact=null,lastRenderTime=null;
const api=name=>new URL('../'+name,document.baseURI);
async function call(name,method='GET',data){
	const r=await fetch(api(name),{method,credentials:'same-origin',cache:'no-store',...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
	if(!r.ok)throw Error('HTTP '+r.status+(r.status===429?' · deux sessions maximum':''));
	return r.status===204?null:r.json();
}
async function prepareActors(players,gen){
	const results=await Promise.allSettled(players.map(async p=>[p.id,await loadPlayerHuman(p.id,kits[p.team],p.id+1)]));
	const ready=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
	const failed=results.find(r=>r.status==='rejected');
	if(gen!==generation||failed){
		for(const [,j] of ready)disposeHuman(j);
		if(failed&&gen===generation)throw failed.reason;
		return false;
	}
	for(const [id,j] of ready){scene.add(j.root);actors.set(id,j);}
	return true;
}
function clearActors(){for(const [,j] of actors){scene.remove(j.root);disposeHuman(j);}actors.clear();}
function resize(){const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe(canvas);
function setPending(pending){$('restart').disabled=pending;document.querySelectorAll('[data-players]').forEach(b=>b.disabled=pending);}
async function close(){
	generation++;const old=session;session=null;queue=[];playing=false;busy=null;ended=null;hasStarted=false;
	if(old)try{await call('sessions/'+old,'DELETE');}catch{}
}
async function start(n,opposed=false,ballPhysics=false){
	const gen=generation+1;
	setPending(true);
	await close();
	if(gen!==generation)return;
	chosen=n;chosenOpposed=opposed;chosenBallPhysics=ballPhysics;$('menu').hidden=true;$('exercise').hidden=false;$('scene-name').textContent=opposed?'3 contre 3':ballPhysics?'Physique du ballon':n===2?'Échanges à deux':n===3?'Échanges à trois':'Échanges à quatre';
	$('status').textContent='Création de la scène par Football-Core…';$('pause').textContent='Pause';$('pause').disabled=true;
	clearActors();resize();lastCarryContact=null;lastRenderTime=null;ballMesh.quaternion.identity();
	try{
		const seed=crypto.getRandomValues(new Uint32Array(1))[0];
		const data=await call('sessions','POST',{players:n,seed,opposed,ballPhysics});
		if(gen!==generation){await call('sessions/'+data.id,'DELETE');return;}
		session=data.id;
		$('status').textContent='Chargement des personnages articulés…';
		if(!await prepareActors(data.frame.players,gen))return;
		queue=[data.frame];time=data.frame.time;playing=true;lastOverlay=-1;
		target.set(data.frame.ball.x,0,-data.frame.ball.y);$('pause').disabled=false;
		$('source').textContent='Core · connecté';$('status').textContent=opposed?'Six joueurs actifs · conduite physique expérimentale.':ballPhysics?'Ballon libre · gravité, rebonds et frottement du Core.':n+' partenaires · 5 m minimum · conservation et passes calculées par le Core.';
	}catch(e){if(gen===generation){clearActors();const old=session;session=null;if(old)await call('sessions/'+old,'DELETE').catch(()=>{});$('status').textContent='Impossible de créer la scène : '+e.message;$('source').textContent='Core · erreur';}}
	finally{if(gen===generation)setPending(false);}
}
async function fill(){
	if(!session||busy||ended||!playing||!queue.length||queue.at(-1).time-time>1.1)return;
	const id=session,gen=generation;let task={};busy=task;
	try{
		const data=await call('sessions/'+id+'/step','POST',{ticks:30});
		if(gen!==generation)return;
		for(const f of data.frames)if(f.time>queue.at(-1).time)queue.push(f);
		ended=data.end;
		if(!data.frames.length&&!ended)throw Error('Aucune image reçue');
	}catch(e){if(gen===generation){playing=false;$('pause').textContent='Reprendre';$('status').textContent='Connexion interrompue : '+e.message;}}
	finally{if(busy===task)busy=null;}
}
function render(now){
	requestAnimationFrame(render);
	const dt=clamp((now-last)/1000,0,.05);last=now;
	if($('exercise').hidden||!queue.length)return;
	if(playing){
		fill();
		const horizon=queue.at(-1).time;
		if(horizon-time>=.35||ended)hasStarted=true;
		if(hasStarted)time=Math.min(horizon,time+dt*Number($('speed').value));
		if(ended&&time>=horizon){playing=false;$('pause').disabled=true;$('status').textContent='Fin de scène : '+ended+' · Relancer pour un autre essai.';}
	}
	// L'événement est lu dans les images du Core, y compris les images déjà
	// mises en tampon juste avant le contact. Jamais de cadence de touches fictive.
	let upcoming=null;
	for(const frame of queue){
		if(frame.time>time+.16)break;
		const c=carryContactFromFrame(frame);
		if(!c)continue;
		if(c.time<=time){if(!lastCarryContact||c.time>lastCarryContact.time)lastCarryContact=c;}
		else if(!upcoming||c.time<upcoming.time)upcoming=c;
	}
	while(queue.length>2&&queue[1].time<=time)queue.shift();
	const f=queue[0],g=queue[1]||f,a=g.time>f.time?clamp((time-f.time)/(g.time-f.time),0,1):0;
	const ball={...a<.5?f.ball:g.ball,x:mix(f.ball.x,g.ball.x,a),y:mix(f.ball.y,g.ball.y,a),z:mix(f.ball.z,g.ball.z,a)};
	for(const key of ['vx','vy','vz','spinX','spinY','spinZ'])ball[key]=mix(f.ball[key]??0,g.ball[key]??0,a);
	ball.carryContact=upcoming&&upcoming.time-time<=.12?upcoming:lastCarryContact;
	ballMesh.position.set(ball.x,ball.z,-ball.y);shadow.position.set(ball.x,.02,-ball.y);
	const height=Math.max(0,ball.z-.11);
	shadow.scale.setScalar(1+Math.min(1.5,height*.25));
	shadow.material.opacity=.45/(1+height*.4);
	rotateBall(ballMesh,ball,lastRenderTime===null?0:time-lastRenderTime);lastRenderTime=time;
	const visible=new Set();
	for(const p0 of f.players){
		const p1=g.players.find(p=>p.id===p0.id)||p0,p=interpolate(p0,p1,a),j=actors.get(p.id);if(!j)continue;visible.add(p.id);j.root.visible=true;
		j.root.position.set(p.x,0,-p.y);j.root.rotation.y=p.facing+Math.PI/2;
		// Les poses sont déjà interpolées sur le temps de simulation. Un deuxième
		// filtre temporel décalerait le pied par rapport au contact.
		const gesture=p.motion.gesture,active=gesture&&gesture.kind!=='None'&&gesture.stage!=='None';
		const airborne=active&&['Header','Volley','KeeperSave','KeeperCatch','KeeperPunch'].includes(gesture.kind)&&gesture.jumpHeight>.05;
		const contact=carryVisualContact(p,ball,time);
		const plantedCut=!active&&contact&&['Sole','Inside','Outside'].includes(contact.surface)&&contact.elapsed>=-.08&&contact.elapsed<=.12;
		const planted=!airborne&&(active||p.motion.stance!=='None'||plantedCut);
		A.applyPose(j,bodyPose(p,ball,time),1,planted);
		const pivot=!active&&p.motion.transition==='Cut'&&p.motion.technique==='Pivot';
		A.anchorSupport(j,plantedCut?(contact.foot==='L'?'R':'L'):pivot&&p.motion.stance==='Left'?'L':pivot&&p.motion.stance==='Right'?'R':null,
			plantedCut ? .85*contact.fitWeight : .75,.22);
		if(planted&&contact&&contact.fitWeight>0&&Number.isFinite(contact.z)){
			A.fitCarryContact(j,contact.foot,contact.surface,new THREE.Vector3(contact.x,contact.z,-contact.y),contact.fitWeight);
		}

	}
	for(const [id,j] of actors)if(!visible.has(id))j.root.visible=false;
	const active=(chosenOpposed||chosenBallPhysics)?f.players.filter(p=>Math.hypot(p.x-ball.x,p.y-ball.y)<18):f.players;
	const extent=Math.max(0,...active.map(p=>Math.hypot(p.x-ball.x,p.y-ball.y)));
	target.lerp(new THREE.Vector3(ball.x,.7,-ball.y),1-Math.exp(-dt*7));
	const distance=Math.max(zoom,extent*1.25);
	cameraOffset.set(0,distance*.68,distance*.87);camera.position.copy(target).add(cameraOffset);camera.lookAt(target);
	renderer.render(scene,camera);
	if(now-lastOverlay>180||lastOverlay<0){lastOverlay=now;$('clock').textContent=time.toFixed(1)+' s';const speed=Math.hypot(ball.vx,ball.vy);
		const state=ball.z>.14?(ball.vz>.12?'monte':ball.vz<-.12?'descend':'en vol'):ball.vz>.2?'rebond':speed>.15?'roule':'arrêté';
		$('ball-info').textContent='Ballon : '+ball.z.toFixed(2)+' m · '+state+' · '+speed.toFixed(1)+' m/s · '+(ball.carrier>=0?'J'+(ball.carrier+1):'libre')+(f.practice?.carrier>=0?' · conservation '+Math.max(0,f.practice.releaseAt-time).toFixed(1)+' s':'');
		$('players').replaceChildren(...f.players.map(p=>{const el=document.createElement('div');el.dataset.team=p.team;el.dataset.profile=actors.get(p.id)?.profile??'';el.textContent='J'+(p.id+1)+' · '+({lean:'mince',standard:'standard',power:'athlétique'}[el.dataset.profile]??'')+' · '+p.motion.gait+' · '+(p.motion.gesture.kind==='None'?p.action:p.motion.gesture.kind);return el;}));}
}
requestAnimationFrame(render);
document.querySelectorAll('[data-players]').forEach(b=>b.onclick=()=>start(Number(b.dataset.players),b.dataset.opposed==="true",b.dataset.ballPhysics==="true"));
$('back').onclick=async()=>{await close();clearActors();$('menu').hidden=false;$('exercise').hidden=true;setPending(false);$('status').textContent='Choisir une scène.';};
$('restart').onclick=()=>start(chosen,chosenOpposed,chosenBallPhysics);
$('pause').onclick=()=>{playing=!playing;$('pause').textContent=playing?'Pause':'Reprendre';};
$('zoom-in').onclick=()=>zoom=clamp(zoom-3,8,42);
$('zoom-out').onclick=()=>zoom=clamp(zoom+3,8,42);
window.addEventListener('pagehide',()=>{if(session)fetch(api('sessions/'+session),{method:'DELETE',credentials:'same-origin',keepalive:true}).catch(()=>{});});
call('health').then(()=>{$('source').textContent='Core · disponible';}).catch(e=>{$('source').textContent='Core · indisponible';$('status').textContent=e.message;});
