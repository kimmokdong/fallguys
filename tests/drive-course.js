import { createCourse,createRacer,stepPlayers,platformPose,platformActive,supportAt,conveyorVelocity,beltReversal,BELT_COOLDOWN,turnDoorState,DOOR_LOCKOUT,crownBridgeState } from '../public/world.js';

export function driveCourse(id, { keepFans = false, keepObstacles = false, pressButton = false, doorRoute = 'left', crownRoute = 'stairs', startAt = 0, fromLastFlag = false } = {}) {
  const c=createCourse(id);
  if (!keepObstacles) c.obstacles=keepFans?c.obstacles.filter(o=>o.type==='fan'):[];
  const p=Object.assign(createRacer(0,30,c.spawnY||0),{x:0,z:6});
  let points=c.waypoints||c.path.slice(1);
  const door = c.door, switchPad = door && c.platforms.find(pad => pad.id === door.switchIds[0]);
  const button=c.platforms.find(t=>t.type==='button');
  const initialPress=c.collapsed[button?.id];
  // 뒤처진 주자가 첫 자동 작동의 쿨다운이 끝날 무렵 버튼으로 향합니다.
  let start=pressButton?initialPress+BELT_COOLDOWN:startAt;
  const takeBridge = c.crownBridge && crownRoute === 'bridge';
  if (takeBridge) points = c.bridgeWaypoints;
  if (fromLastFlag) {
    const flag = c.checkpoints.at(-1);
    Object.assign(p, {x:flag.x, y:flag.y, z:flag.z, checkpoint:flag.index});
    points = points.slice(c.checkpoints.length);
  }
  if (pressButton) points.unshift({x:0,z:27},button);
  if (door && doorRoute !== 'left') {
    const [split,,,join,finish] = c.waypoints;
    points = [split, join, finish];
    if (doorRoute === 'switch' || doorRoute === 'alley') {
      // 이미 가운데 길이 닫힌 뒤에 도착한 주자입니다.
      const previous = Object.assign(createRacer(), {x: switchPad.x, y: switchPad.y, z: switchPad.z});
      stepPlayers([previous], [{}], c, 1, 1/90);
      start = 1 + DOOR_LOCKOUT;
      if (doorRoute === 'switch') points.splice(1,0,switchPad,{x:switchPad.x,z:47});
      else points.splice(1,0,{x:0,z:38.5},{x:-18,z:38.5},{x:-18,z:51});
    }
  }
  let goal=0,frame=0,firstBeltAt=null,pressedAt=null,reversedAfterPress=false;
  let branchAt=null,waitFrames=0,rodeBridge=false,committed=false;
  const floor=(x,z,time)=>c.platforms.some(t=>{const q=platformPose(t,time),dx=x-q.x,dz=z-q.z,cos=Math.cos(q.rotation||0),sin=Math.sin(q.rotation||0);return Math.abs(dx*cos-dz*sin)<q.w/2 && Math.abs(dx*sin+dz*cos)<q.d/2 && Math.abs(q.y-p.y)<3 && platformActive(q,time,c.collapsed)});
  for(;frame<18000&&!p.finished;frame++) {
    const target=points[goal]; const dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz),nx=dx/(d||1),nz=dz/(d||1),time=start+frame/90;
    const onTarget=d<(id==='neon-factory'?3.2:.9) && Math.abs(p.y-(target.y||0))<.7;
    const reached=target===button?pressedAt!==null:target===switchPad?
      onTarget && pressedAt!==null && turnDoorState(door,time,c.collapsed).rotation===Math.PI/2:onTarget;
    if(reached && goal<points.length-1) {goal++;continue;}
    let x=nx,z=nz,jump=false;
    if(d<5) {x=dx*.4-p.vx*.18;z=dz*.4-p.vz*.18;}
    // 강한 벨트 위에서는 자동 주행도 바닥 이동을 거슬러 조향해야 합니다.
    const surface=p.grounded?supportAt(c,p.x,p.z,time,p.y+.1):null;
    const ahead=supportAt(c,p.x+nx*1.1,p.z+nz*1.1,time);
    if(p.grounded && ahead && ahead.y-p.y>.2) jump=true;
    if(surface?.type==='conveyor') {const drift=conveyorVelocity(surface,time,c.collapsed);x-=drift.x/10;z-=drift.z/10;}
    if(p.grounded&&!floor(p.x+nx*1.1,p.z+nz*1.1,time)) {
      if(floor(p.x+nx*6,p.z+nz*6,time+.6)||floor(p.x+nx*7.5,p.z+nz*7.5,time+.75)) {jump=true;x=nx;z=nz;}
      else {x=0;z=0;}
    }
    if (takeBridge && goal === points.length - 1 && !committed) {
      const link = crownBridgeState(time);
      if (link.toSummit && link.remaining >= 2) committed = true;
      else { x = z = 0; jump = false; waitFrames++; }
    }
    const falls = p.fallCount;
    stepPlayers([p],[{x,z,jump}],c,time,1/90);
    if (c.crownBridge) {
      if (p.checkpoint === c.checkpoints.length - 1) branchAt ??= time;
      if (p.grounded && p.supportId === c.crownBridge.id) rodeBridge = true;
      if (p.fallCount !== falls && p.checkpoint === c.checkpoints.length - 1) {
        goal = fromLastFlag ? 0 : c.checkpoints.length;
        committed = false;
      }
    }
    if (doorRoute === 'switch' && c.collapsed[door.pivotId] === 2) pressedAt = c.collapsed[switchPad.id];
    if (button) {
      if (c.collapsed[button.id]!==initialPress) pressedAt=c.collapsed[button.id];
      const landed=p.grounded && c.platforms.find(t=>t.id===p.supportId);
      if (landed?.reverseBy) {
        firstBeltAt ??= time;
        if (pressedAt!==null && beltReversal(landed,time,c.collapsed).reversed) reversedAfterPress=true;
      }
    }
  }
  const crown = c.crownBridge ? { finalLeg: p.finished ? p.finishTime - branchAt : null, wait:waitFrames/90, rodeBridge, jumps:p.jumpCount } : {};
  return {id,finished:p.finished,time:(frame/90).toFixed(1),falls:p.fallCount,goal,checkpoint:p.checkpoint,position:[p.x,p.y,p.z].map(n=>n.toFixed(1)),firstBeltAt,pressedAt,reversedAfterPress,...crown};
}
