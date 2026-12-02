import test from "node:test";
import assert from "node:assert/strict";
import { MAPS } from '../public/world.js';
import { driveCourse } from './drive-course.js';

test("일반 레이스 18개의 전체 동선을 실제 물리로 완주할 수 있다",()=>{for(const m of MAPS.filter(m=>m.rules.includes("race")&&m.id!=='snow-jumps')){const r=driveCourse(m.id);assert.equal(r.finished,true,JSON.stringify(r));assert.ok(r.falls<=2,JSON.stringify(r));}});

test('강한 선풍기를 켜도 바람 골짜기와 카오스 크라운의 코스를 조작으로 완주한다',()=>{
  for(const id of ['wind-valley','chaos-crown']) {
    const r=driveCourse(id,{keepFans:true});assert.equal(r.finished,true,JSON.stringify(r));assert.equal(r.falls,0,JSON.stringify(r));
  }
});
