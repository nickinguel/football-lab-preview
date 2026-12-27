import * as THREE from '../vendor/three.module.min.js';
import { A, loadHuman, disposeHuman, humanAppearance } from './shared-runtime.js';
import { bodyPose } from './core-motion.js';
import { ballTexture } from './ball-visual.js';
import { categories, gestures, variants, findVariant, gestureFixture } from '../../motion/gesture-catalogue.js';
const $=id=>document.getElementById(id);
if(new URLSearchParams(location.search).get('from')==='core')$('home').href='./core-lab.html';
let renderer;
try{renderer=new THREE.WebGLRenderer({canvas:$('stage'),antialias:true,preserveDrawingBuffer:true});}
catch(e){$('loading').textContent='WebGL indisponible. Le catalogue ne pourra pas afficher les gestes.';throw e;}
renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));
renderer.outputColorSpace=THREE.SRGBColorSpace;
const scene=new THREE.Scene();scene.background=new THREE.Color(0x1b4736);
scene.add(new THREE.HemisphereLight(0xe9f9ff,0x254633,2.1));
const sun=new THREE.DirectionalLight(0xfff6dd,2.6);sun.position.set(3,6,5);scene.add(sun);
const plane=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshStandardMaterial({color:0x2c674b,roughness:1}));plane.rotation.x=-Math.PI/2;scene.add(plane);
const grid=new THREE.GridHelper(12,12,0x7ab18c,0x46755b);grid.position.y=.008;scene.add(grid);
const ball=new THREE.Mesh(new THREE.SphereGeometry(.11,24,18),new THREE.MeshStandardMaterial({map:ballTexture(),roughness:.55}));scene.add(ball);
const camera=new THREE.PerspectiveCamera(39,1,.03,110);
let actor=null,selected=variants[0],category=categories[0].id,time=0,playing=true,pending=false,loadRevision=0,last=performance.now();
const thumbs=new Map(),kit={shirt:0x46a7ce,shorts:0x142b42,socks:0x46a7ce,ink:'#eff7ff'};
const thumbnailQueue=new Set(variants.map(v=>v.id));
$('total').textContent=variants.length+' variantes exécutables';
function placeCamera(mode=$('camera').value){
	const positions={perspective:[3.4,2.25,4.3],side:[0,1.65,5.5],front:[5.5,1.65,0],back:[-5.5,1.65,0]};
	camera.position.set(...positions[mode]);camera.lookAt(0,.93,0);
}
function resize(){
	const w=$('stage').clientWidth,h=$('stage').clientHeight;if(!w||!h)return;
	renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe($('stage'));
function fixturePose(variant,t,foot=$('foot').value,showBall=$('ball').checked){
	const f=gestureFixture(variant.id,t,foot);
	actor.root.position.set(0,0,0);
	actor.root.rotation.y=f.player.facing+Math.PI/2;
	// Exact same pose evaluator and shared rig adapter as the Core viewer.
	A.applyPose(actor,bodyPose(f.player,f.ball,f.time),1,f.grounded);
	ball.visible=f.showBall&&showBall;ball.position.set(f.ball.x,f.ball.z,-f.ball.y);
}
function makeThumb(variant){
	if(!actor)return;
	const w=$('stage').clientWidth,h=$('stage').clientHeight;
	renderer.setSize(256,160,false);camera.aspect=256/160;camera.updateProjectionMatrix();placeCamera('perspective');
	fixturePose(variant,variant.preview,'R',true);renderer.render(scene,camera);
	const url=renderer.domElement.toDataURL('image/webp',.84);thumbs.set(variant.id,url);
	for(const button of $('cards').querySelectorAll('[data-variant]')){
		if(button.dataset.variant!==variant.id)continue;const old=button.querySelector('.thumb');
		if(old?.tagName==='IMG'){old.src=url;}else if(old){const im=document.createElement('img');im.className='thumb';im.alt='';im.src=url;old.replaceWith(im);}
	}
	renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();placeCamera();
}
let drawQueued=false;
function scheduleThumb(){
	if(drawQueued||!actor||pending||!thumbnailQueue.size)return;
	drawQueued=true;requestAnimationFrame(()=>{drawQueued=false;if(!actor||pending)return;const id=thumbnailQueue.values().next().value;if(id){thumbnailQueue.delete(id);makeThumb(findVariant(id));}scheduleThumb();});
}
function searchFilter(v,query){return (v.name+' '+v.gestureId+' '+categories.find(c=>c.id===v.category).name).toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu,'').includes(query);}
function drawCards(){
	const query=$('search').value.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu,'');
	$('cards').replaceChildren();
	for(const g of gestures){
		const shown=g.variants.filter(v=>(category==='all'||v.category===category||query)&&searchFilter(v,query));
		if(!shown.length)continue;
		const h=document.createElement('h3');h.className='group-title';h.textContent=g.name;$('cards').append(h);
		for(const v of shown){
			const button=document.createElement('button');button.className='card';button.dataset.variant=v.id;button.setAttribute('aria-pressed',String(v.id===selected.id));
			const thumb=thumbs.get(v.id);const img=thumb?document.createElement('img'):document.createElement('span');img.className=thumb?'thumb':'thumb thumb-placeholder';if(thumb){img.src=thumb;img.alt='';}else img.textContent='Vignette en cours';
			const label=document.createElement('span');label.className='card-label';label.textContent=v.name;
			button.append(img,label);button.onclick=()=>select(v);$('cards').append(button);
		}
	}
	if(!$('cards').children.length){const p=document.createElement('p');p.textContent='Aucun mouvement trouvé.';$('cards').append(p);}
}
function drawCategories(){
	$('categories').replaceChildren();
	for(const c of [{id:'all',name:'Tous'},...categories]){
		const button=document.createElement('button');button.textContent=c.name;button.dataset.category=c.id;button.setAttribute('aria-pressed',String(c.id===category));
		button.onclick=()=>{category=c.id;$('search').value='';drawCategories();drawCards();};$('categories').append(button);
	}
}
function syncTransport(){$('play').textContent=playing?'Pause':'Lire';$('timeline').value=time;$('time').textContent=time.toFixed(2).replace('.',',')+' s';}
function select(v){
	selected=v;time=0;playing=true;
	$('gesture-name').textContent=gestures.find(g=>g.id===v.gestureId).name;$('variant-name').textContent=v.name;
	$('timeline').max=v.duration;$('foot').disabled=!v.foot;$('ball').disabled=!v.ball;
	$('note').textContent=v.ball?'Pose Motion réellement exécutée avec un repère de ballon fixe. Le contact et la trajectoire physiques se testent dans le laboratoire Core. Capture vidéo affinée non intégrée.':'Pose Motion réellement exécutée. La gestuelle n’est pas encore validée visuellement ni affinée par la capture vidéo.';
	syncTransport();for(const b of $('cards').querySelectorAll('[data-variant]'))b.setAttribute('aria-pressed',String(b.dataset.variant===v.id));
}
async function changeModel(){
	const revision=++loadRevision;pending=true;$('loading').hidden=false;$('loading').textContent='Chargement du personnage…';
	try{
		const next=await loadHuman($('model').value,kit,humanAppearance(0));
		if(revision!==loadRevision){disposeHuman(next);return;}
		if(actor){scene.remove(actor.root);disposeHuman(actor);}
		actor=next;scene.add(actor.root);time=0;pending=false;$('loading').hidden=true;resize();scheduleThumb();
	}catch(e){if(revision===loadRevision){pending=false;$('loading').textContent='Impossible de charger le personnage : '+e.message;}}
}
$('search').oninput=drawCards;$('play').onclick=()=>{if(!playing&&time>=selected.duration)time=0;playing=!playing;syncTransport();};
$('reset').onclick=()=>{time=0;playing=true;syncTransport();};$('timeline').oninput=()=>{time=Number($('timeline').value);playing=false;syncTransport();};
$('camera').onchange=()=>placeCamera();$('model').onchange=changeModel;
drawCategories();drawCards();select(selected);placeCamera();changeModel();
function tick(now){
	requestAnimationFrame(tick);const dt=Math.min(.05,(now-last)/1000);last=now;if(!actor||pending)return;
	if(playing){time+=dt*Number($('rate').value);if(time>=selected.duration){if($('loop').checked)time%=selected.duration;else{time=selected.duration;playing=false;}}}
	fixturePose(selected,time);renderer.render(scene,camera);syncTransport();
}
requestAnimationFrame(tick);
window.__movementLibraryDiagnostics=()=>({id:selected.id,gestureId:selected.gestureId,variantCount:variants.length,time,playing,model:actor?.profile,ball:ball.visible,source:'bodyPose',thumbnails:thumbs.size});
