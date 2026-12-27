// Catalogue exécutable : références au contrat de pose réellement existant.
// Ce registre ne décide d'aucun mouvement sportif et ne contient aucune formule
// d'animation. Les fixtures d'inspection fournissent des entrées à bodyPose.
const group=(id,category,name,variants)=>({id,category,name,variants:variants.map(v=>({...v,gestureId:id,category,name:v.name,version:1,status:'existing-pose'}))});
const v=(id,name,kind,params={},options={})=>({id,name,kind,params,duration:1.5,preview:.7,...options});
export const categories=[
	{id:'locomotion',name:'Locomotion'},
	{id:'direction',name:'Changements de direction'},
	{id:'control',name:'Contrôle et réception'},
	{id:'carry',name:'Conduite et dribbles'},
	{id:'strike',name:'Passes et tirs'},
	{id:'defence',name:'Défense'},
];
export const gestures=[
	group('locomotion','locomotion','Déplacement',[
		v('locomotion.walk','Marche','gait',{speed:1.6},{preview:.3}),
		v('locomotion.jog','Trot','gait',{speed:3},{preview:.3}),
		v('locomotion.run','Course','gait',{speed:5},{preview:.3}),
		v('locomotion.sprint','Sprint','gait',{speed:8},{preview:.3}),
		v('locomotion.back','Course arrière','gait',{speed:3,direction:'Backward'},{preview:.3}),
		v('locomotion.side','Pas chassés','gait',{speed:2.5,direction:'Sideways'},{foot:true,preview:.3}),
	]),
	group('direction.cut','direction','Changement de direction',[
		v('direction.cut.side','Coupe latérale · 45°','cut',{angle:45,technique:'SideStep'},{foot:true,preview:.35}),
		v('direction.cut.cross','Pas croisé · 90°','cut',{angle:90,technique:'Crossover'},{foot:true,preview:.35}),
		v('direction.cut.pivot','Pivot · 180°','cut',{angle:180,technique:'Pivot'},{foot:true,preview:.35}),
	]),
	group('control.receive','control','Première touche',[
		v('control.receive.inside','Intérieur du pied','control',{surface:'Inside'},{foot:true,ball:true}),
		v('control.receive.outside','Extérieur du pied','control',{surface:'Outside'},{foot:true,ball:true}),
		v('control.receive.sole','Semelle','control',{surface:'Sole'},{foot:true,ball:true}),
		v('control.receive.thigh','Amorti de la cuisse','control',{surface:'Thigh',height:.8},{foot:true,ball:true}),
		v('control.receive.chest','Amorti de la poitrine','control',{surface:'Chest',height:1.35},{ball:true}),
	]),
	group('carry.touch','carry','Touche de conduite',[
		v('carry.touch.instep','Coup de pied','carry',{surface:'Instep'},{foot:true,ball:true}),
		v('carry.touch.inside','Coupe intérieure','carry',{surface:'Inside',angle:45},{foot:true,ball:true}),
		v('carry.touch.outside','Coupe extérieure','carry',{surface:'Outside',angle:45},{foot:true,ball:true}),
		v('carry.touch.sole','Demi-tour semelle','carry',{surface:'Sole',angle:180},{foot:true,ball:true}),
	]),
	group('carry.feint','carry','Feinte de corps',[
		v('carry.feint.body','Feinte latérale','gesture',{event:'Feint'},{foot:true,ball:true}),
	]),
	group('strike.pass','strike','Passe',[
		v('strike.pass.inside','Passe intérieure','gesture',{event:'Pass',surface:'Inside',ballSpeed:10},{foot:true,ball:true}),
		v('strike.pass.long','Passe longue','gesture',{event:'LongPass',surface:'Instep',ballSpeed:18},{foot:true,ball:true}),
	]),
	group('strike.shot','strike','Tir',[
		v('strike.shot.instep','Cou-de-pied','gesture',{event:'Shot',surface:'Instep',ballSpeed:24},{foot:true,ball:true}),
		v('strike.shot.volley','Volée','gesture',{event:'Volley',surface:'Instep',ballSpeed:21,height:.65},{foot:true,ball:true}),
	]),
	group('defence.tackle','defence','Tacle',[
		v('defence.tackle.stand','Tacle debout','gesture',{event:'Tackle'},{foot:true,ball:true}),
	]),
];
export const variants=gestures.flatMap(g=>g.variants);
export const findVariant=id=>variants.find(v=>v.id===id)??null;

// Entrées contrôlées du laboratoire, et non frames réellement émises par le
// Core. Un repère de ballon donne un contexte au geste, sans simuler de contact
// ou de possession. Le runtime normal ne consomme pas ces fixtures.
export function gestureFixture(id,time,foot='R') {
	const variant=findVariant(id);
	if(!variant||!Number.isFinite(time)||!['L','R'].includes(foot))throw Error('Geste ou contexte inconnu');
	const t=Math.max(0,Math.min(variant.duration,time)), p=variant.params;
	const sign=foot==='L'?1:-1, speed=p.speed??(variant.kind==='cut'?2.5:variant.kind==='carry'?2.2:0);
	const cadence=1.7+.32*speed, phase=(t*cadence/2)%1;
	const direction=p.direction??'Forward', angle=(p.angle??0)*Math.PI/180*sign;
	const vx=direction==='Backward'?-speed:direction==='Sideways'?0:speed;
	const vy=direction==='Sideways'?speed*sign:0;
	const none={kind:'None',stage:'None'};
	const motion={phase,cadence,stepLength:speed/cadence,contactTime:0,lean:0,pitch:0,
		acceleration:0,torsoYaw:0,headYaw:0,direction,transition:'None',technique:'None',stance:'Both',turnAngle:0,gesture:none};
	const player={id:0,x:0,y:0,vx,vy,facing:0,action:'Move',motion};
	const ball={x:.38,y:variant.foot?sign*.17:0,z:p.height??.11,carrier:-1};
	if(variant.kind==='cut')Object.assign(motion,{transition:'Cut',technique:p.technique,turnAngle:angle,stance:foot==='L'?'Right':'Left',phase:t/variant.duration});
	if(variant.kind==='carry'){
		ball.carrier=0;
		ball.carryContact={player:0,time:.7,x:ball.x,y:ball.y,z:ball.z,foot,surface:p.surface,turnAngle:angle};
	}
	if(variant.kind==='control'||variant.kind==='gesture'){
		motion.gesture={kind:variant.kind==='control'?'Control':p.event,stage:'Active',
			contactTime:.7,endTime:1.18,strikingFoot:foot==='L'?'Left':'Right',
			direction:{x:1,y:0},supportFootPosition:{x:0,y:-sign*.18},contactPoint:{x:ball.x,y:ball.y,z:ball.z},
			ballSpeed:p.ballSpeed??0,approachAngle:p.event==='Feint'?sign:0,surface:p.surface??'None',jumpHeight:0};
	}
	return {player,ball,time:t,showBall:!!variant.ball,grounded:true};
}
