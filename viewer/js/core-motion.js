// Presentation only: all movement, possession and gesture decisions come from the Core.
import * as A from '../../motion/poses.js';
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const mix = (a, b, t) => a + (b - a) * t;
export function angle(a, b, t) {
	return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
}
export function interpolate(a, b, t) {
	const near = t < .5 ? a : b;
	const phase = (a.motion.phase + (((b.motion.phase - a.motion.phase + 1.5) % 1) - .5) * t + 1) % 1;
	return {...near, x:mix(a.x,b.x,t), y:mix(a.y,b.y,t), vx:mix(a.vx,b.vx,t), vy:mix(a.vy,b.vy,t), facing:angle(a.facing,b.facing,t),
		motion:{...near.motion,phase,
			cadence:mix(a.motion.cadence??0,b.motion.cadence??0,t),stepLength:mix(a.motion.stepLength??0,b.motion.stepLength??0,t),contactTime:mix(a.motion.contactTime??0,b.motion.contactTime??0,t),lean:mix(a.motion.lean,b.motion.lean,t),pitch:mix(a.motion.pitch,b.motion.pitch,t),
			acceleration:mix(a.motion.acceleration,b.motion.acceleration,t),
			torsoYaw:angle(a.motion.torsoYaw,b.motion.torsoYaw,t),headYaw:angle(a.motion.headYaw,b.motion.headYaw,t),
			turnAngle:mix(a.motion.turnAngle,b.motion.turnAngle,t)}};
}
// Actual Core carry touch; source frames, not estimated ball arrivals.
export function carryContactFromFrame(frame) {
	const ball=frame.ball,c=ball.carryContact;
	// No invented foot or contact for legacy/receive-only frames.
	if(!c||c.player!==ball.carrier||!Number.isFinite(c.time)||c.time<0||
		frame.time-c.time<-.000001||frame.time-c.time>.12||
		!['Left','Right'].includes(c.foot)||!['Sole','Instep','Inside','Outside'].includes(c.surface)||
		![c.point?.x,c.point?.y,c.point?.z].every(Number.isFinite))return null;
	const partial=c.surface==='Inside'||c.surface==='Outside';
	if(partial&&(!Number.isFinite(c.turnAngle)||Math.abs(c.turnAngle)>Math.PI||Math.abs(c.turnAngle)<Math.PI/9))return null;
	return {time:c.time,player:c.player,x:c.point.x,y:c.point.y,z:c.point.z,foot:c.foot==='Left'?'L':'R',surface:c.surface,
		turnAngle:Number.isFinite(c.turnAngle)?c.turnAngle:0};
}
// A buffered, actual Core contact, never a contact invented by the viewer.
export function carryVisualContact(p, ball, time) {
	const g=p.motion.gesture,e=ball.carryContact;
	if(ball.carrier!==p.id||!e||e.player!==p.id||(g&&g.kind!=='None'&&g.stage!=='None')||
		Math.hypot(e.x-p.x,e.y-p.y)>=1.15)return null;
	const elapsed=time-e.time;
	if(elapsed<-.12||elapsed>.17)return null;
	const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
	// Fit the real contact point only near impact; avoid dragging a foot after the ball has left.
	return {...e,elapsed,fitWeight:smooth((elapsed+.12)/.12)*(1-smooth(elapsed/.085))};
}
export function bodyPose(p, ball, time) {
	const m = p.motion, g = m.gesture;
	const speed = Math.hypot(p.vx,p.vy), fa=p.facing;
	let fw = speed>.1?(p.vx*Math.cos(fa)+p.vy*Math.sin(fa))/speed:1;
	let lat = speed>.1?(-p.vx*Math.sin(fa)+p.vy*Math.cos(fa))/speed:0;
	if (m.direction==='Backward') {fw=-1;lat=0;}
	if (m.direction==='Sideways') {fw=0;lat=lat>=0?1:-1;}
	const carrier=ball.carrier===p.id;
	let pose=A.locomotion(2*Math.PI*m.phase+Math.PI/2,speed,fw,lat,0,0,carrier);
	const share=m.contactTime>0&&m.cadence>0?m.contactTime*m.cadence/2:mix(.62,.32,clamp((speed-1.2)/5,0,1));
	pose=A.timedStride(pose,m.phase,speed,m.stepLength||speed/(1.7+.32*speed),share,fw);
	if(speed<.25 && m.transition==='None'){
		pose=A.blend(pose,A.activeReady(time+p.id*.71,.18,0),1-clamp(speed/.25,0,1));
	}
	if(m.transition==='Cut') pose=A.cut(pose,m.turnAngle,['None','SideStep','Crossover','Pivot'].indexOf(m.technique),m.phase,['Both','Left','Right','None'].indexOf(m.stance),speed);
	else if(m.transition==='Braking') pose=A.braking(pose,m.brakeStepsLeft,m.intenseBraking,m.phase);
	if(carrier&&p.action==='Shield') pose=A.shield(pose,lat>=0?'L':'R');
	const e=carryVisualContact(p,ball,time);
	if(e){
		const dx=e.x-p.x,dy=e.y-p.y;
		const lateral=-Math.sin(fa)*dx+Math.cos(fa)*dy,forward=Math.cos(fa)*dx+Math.sin(fa)*dy;
		if(Math.hypot(dx,dy)<1.15)pose=A.carryTouch(pose,time-e.time,e.foot,lateral,forward,e.surface,e.turnAngle);
	}
	if(g && g.kind!=='None' && g.stage!=='None'){
		const anticipation=({Control:.22,ThrowIn:.72,Header:.24,Tackle:.24,Interception:.20,Feint:.14}[g.kind]??clamp(.32+Math.abs(g.approachAngle||0)*.18,.28,.68));
		const follow=({Pass:.18,LongPass:.24,Cross:.24,Shot:.26,Control:.18,ThrowIn:.42,Header:.24,Tackle:.3}[g.kind]||.22);
		const start=g.contactTime-anticipation,end=Math.max(g.endTime,g.contactTime+follow);
		if(time>=start&&time<=end){
			const u=clamp((time-start)/(end-start),0,1), c=clamp(anticipation/(end-start),.05,.95);
			const side=-Math.sin(fa)*(ball.x-p.x)+Math.cos(fa)*(ball.y-p.y);
			const foot=g.strikingFoot==='Left'?'L':g.strikingFoot==='Right'?'R':side>=0?'L':'R';
			const delta=angle(0,Math.atan2(g.direction.y,g.direction.x)-fa,1);
			const support=angle(0,Math.atan2(g.supportFootPosition.y-p.y,g.supportFootPosition.x-p.x)-fa,1);
			const height=g.contactPoint.z??ball.z;
			let q=A.ready(A.zero());
			if(['Pass','LongPass','Cross','Shot','Volley','Clearance','KeeperKick'].includes(g.kind)) q=A.kick(q,u,c,foot,clamp(g.ballSpeed/24,.35,1),g.surface==='Inside',g.kind==='Volley'||height>.45,support,g.approachAngle);
			else if(g.kind==='Control'||g.kind==='Interception') {
				q=A.control(q,u,c,foot,height,delta,g.surface==='None'?null:g.surface);
				if(height<.45&&Math.abs(delta)>.3){
					const rotateU=u<c?.65*u/c:.65+.35*(u-c)/(1-c),turn=A.turningReceive(time,rotateU,delta,foot);
					const blend=A.blend(q,turn,clamp(Math.abs(delta)*.65,0,.8));
					for(const key of ['thigh'+foot,'shin'+foot,'foot'+foot])blend[key]=q[key];
					q=blend;
				}
			}
			else if(g.kind==='Header') q=A.header(q,u,c,g.jumpHeight>.05);
			else if(g.kind==='ThrowIn') q=A.throwIn(q,u,c);
			else if(g.kind==='Tackle') q=A.lunge(q,u,c,foot,1);
			else if(g.kind==='Feint') q=A.feint(pose,u,c,Math.sign(g.approachAngle)||1);
			else q=pose;
			pose=A.blend(pose,q,A.gestureWeight(u,c));
		}
	}
	pose.spine[1]=clamp(pose.spine[1]+angle(0,m.torsoYaw-fa,1),-.55,.55);
	pose.head[1]+=clamp(angle(0,m.headYaw-m.torsoYaw,1),-1.3,1.3);
	// The Core pitch already describes acceleration: do not add it twice.
	// Ordinary locomotion uses a small torso lean, not a rigid whole-body tilt.
	const ordinary=!g||g.kind==='None'||g.stage==='None';
	if(ordinary){
		const moving=clamp(speed/2,0,1);
		pose.body[2]=0;
		pose.spine[2]=clamp(pose.spine[2]-clamp(m.lean,-.18,.18)*moving,-.20,.20);
		pose.spine[0]=clamp(pose.spine[0]+clamp(m.pitch,-.10,.16)*moving,-.07,.32);
		pose.head[0]=clamp(-pose.spine[0]*.65,-.22,.12);
	}

	return pose;
}
