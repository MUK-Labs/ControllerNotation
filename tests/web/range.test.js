import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { buildRange, rangeValuesAt } from '../../web/core/range.js';
import { buildRangePackage } from '../../web/core/range-svg.js';
import { makeMeterLayout, parseMusicXML } from '../../web/core/musicxml.js';
import { parseMidi } from '../../web/core/midi.js';
import { makeZip } from '../../web/core/archive.js';
import { unzipSync, strFromU8 } from '../../web/vendor/fflate.js';

const stream=(points,cc=24,channel=1)=>({key:`${channel}:${cc}`,cc,channel,tracks:['Test'],events:points.map(([beat,value])=>({beat,tick:beat*480,value}))});
const low=stream([[0,20],[2,40],[4,10]]);
const high=stream([[0,80],[2,110],[4,100]],25,2);
const near=(actual,expected,tolerance=1e-6)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} should equal ${expected}`);
const parseSVG=svg=>{
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
  assert.equal(doc.documentElement.localName,'svg');
  assert.equal(doc.getElementsByTagName('parsererror').length,0);
  assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
  return doc;
};
const pathPoints=doc=>{
  const path=doc.getElementsByTagName('path')[0];
  assert.ok(path,'SVG contains the range artwork');
  const d=path.getAttribute('d');
  assert.match(d,/Z\s*$/i,'Band has a closed perimeter');
  assert.doesNotMatch(d,/[ACHQSTV]/i,'Export is the validated sampled polyline');
  const numbers=d.match(/-?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?/gi).map(Number);
  assert.equal(numbers.length%2,0);
  return Array.from({length:numbers.length/2},(_,i)=>[numbers[i*2],numbers[i*2+1]]);
};

test('Range boundaries retain independent CC channels and all asynchronous source times',()=>{
  const lower=stream([[0,0],[.3,20],[2,50]],24,1);
  const upper=stream([[0,60],[.7,90],[1,100]],25,3);
  const range=buildRange(lower,upper,{step:.5,mode:'linear'});
  assert.equal(range.lower.cc,24);assert.equal(range.lower.channel,1);
  assert.equal(range.upper.cc,25);assert.equal(range.upper.channel,3);
  assert.equal(range.start,0);assert.equal(range.end,2);
  for(const time of [0,.3,.5,.7,1,1.5,2])assert.ok(range.times.includes(time));
  assert.equal(range.lowerValues.length,range.times.length);
  assert.equal(range.upperValues.length,range.times.length);
  assert.equal(rangeValuesAt(range,.3).lower,20);
  assert.equal(rangeValuesAt(range,.7).upper,90);
  assert.equal(rangeValuesAt(range,2).upper,100,'A shorter stream retains its last value');
});

test('A stationary boundary supports singleton streams and explicit or flow-end duration',()=>{
  const lower=stream([[0,10]]),upper=stream([[0,90]],25);
  const fixed=buildRange(lower,high);
  assert.ok(fixed.lowerValues.every(v=>v===10));assert.equal(fixed.end,4);
  assert.equal(buildRange(lower,upper,{end:3}).end,3);
  assert.equal(buildRange(lower,upper,{endBeat:5}).end,5);
  assert.equal(buildRange(lower,upper,{layout:makeMeterLayout([],3)}).end,4);
  assert.throws(()=>buildRange(lower,upper),/end|duration|interval|passage/i);
});

test('Range start waits for both known values and never invents a lead-in',()=>{
  const upper=stream([[.3,100],[2,110]],25);
  const range=buildRange(low,upper,{step:.25});
  assert.equal(range.start,.5);
  assert.throws(()=>buildRange(low,upper,{start:0}),/before|known|first/i);
  assert.throws(()=>rangeValuesAt(range,.25),/outside/i);
  assert.throws(()=>rangeValuesAt(range,range.end+.1),/outside/i);
});

test('Crossings at off-grid source events and from smoothing are rejected without swapping roles',()=>{
  const lower=stream([[0,10],[.1,110],[1,10]]),upper=stream([[0,100],[1,100]],25);
  assert.throws(()=>buildRange(lower,upper,{step:1,mode:'linear'}),/cross.*0\.1.*CC24.*CC25/i);
  const risingLower=stream([[0,0],[1,50],[2,51]]),risingUpper=stream([[0,1],[1,50],[2,100]],25);
  assert.doesNotThrow(()=>buildRange(risingLower,risingUpper,{mode:'linear'}));
  assert.throws(()=>buildRange(risingLower,risingUpper,{mode:'smooth'}),/cross/i);
});

test('A zero-width range remains valid while same-channel CCs remain independently selectable',()=>{
  const lower=stream([[0,40],[1,80]]),upper=stream([[0,40],[1,80]],25);
  const range=buildRange(lower,upper);
  assert.deepEqual(range.lowerValues,range.upperValues);
  assert.doesNotThrow(()=>buildRangePackage(range));
});

test('Hold draws exact vertical transitions and validates simultaneous aggregate updates',()=>{
  const lower=stream([[0,10],[.3,80],[1,20]]),upper=stream([[0,50],[.3,100],[1,60]],25);
  const range=buildRange(lower,upper,{mode:'hold',step:.5});
  assert.equal(range.times.filter(t=>t===.3).length,2);
  assert.deepEqual(rangeValuesAt(range,.3,'left'),{lower:10,upper:50});
  assert.deepEqual(rangeValuesAt(range,.3,'right'),{lower:80,upper:100});
  assert.deepEqual(rangeValuesAt(range,.299),{lower:10,upper:50});
  assert.deepEqual(rangeValuesAt(range,.301),{lower:80,upper:100});
  assert.deepEqual(rangeValuesAt(range,1,'right'),{lower:20,upper:60});
  assert.throws(()=>buildRange(lower,stream([[0,50],[.4,100],[1,100]],25),{mode:'hold'}),/cross/i);
});

test('Invalid controller data, timing and overly dense ranges fail explicitly',()=>{
  for(const invalid of [null,stream([]),stream([[0,-1],[1,30]]),stream([[0,128],[1,30]]),stream([[0,NaN],[1,30]]),stream([[1,10],[0,20]]),stream([[0,10],[0,20]])]){
    assert.throws(()=>buildRange(invalid,high));
  }
  for(const options of [{step:.3},{mode:'unknown'},{start:NaN},{end:Infinity},{start:-1},{start:2,end:1},{start:.1},{end:.1},{end:100000}])assert.throws(()=>buildRange(low,high,options));
  const dense=stream(Array.from({length:20001},(_,i)=>[i/20000,10]));
  assert.throws(()=>buildRange(dense,high),/many|dense|20.?000|limit/i);
});

test('MusicXML keeps exact off-grid system breaks and requires repeat alignment',()=>{
  const layout={...makeMeterLayout([],4),totalBeats:4,breaks:[{beat:1.3,bar:'2',page:false}]};
  const range=buildRange(low,high,{layout,step:1});
  assert.ok(range.times.includes(1.3));
  assert.throws(()=>buildRange(low,high,{layout:{...layout,totalBeats:3}}),/beyond/i);
  assert.throws(()=>buildRange(low,high,{layout:{...layout,hasRepeats:true}}),/repeats/i);
  assert.doesNotThrow(()=>buildRange(low,high,{layout:{...layout,hasRepeats:true},alignmentConfirmed:true}));
});

test('SVG artwork is transparent, closed and uses one fixed vertical scale with safe stroke margins',()=>{
  const range=buildRange(low,high,{mode:'linear'});
  for(const style of ['outline','filled']){
    const kit=buildRangePackage(range,{style,widthMM:180,heightMM:35});
    const doc=parseSVG(kit.svg),root=doc.documentElement,path=doc.getElementsByTagName('path')[0];
    assert.equal(root.getAttribute('width'),'180mm');assert.equal(root.getAttribute('height'),'35mm');
    assert.deepEqual(root.getAttribute('viewBox').split(/\s+/).map(Number),[0,0,180,35]);
    assert.equal(path.getAttribute('fill'),style==='outline'?'none':'black');
    assert.equal(path.getAttribute('stroke'),'black');
    assert.equal(doc.getElementsByTagName('rect').length,0);
    assert.equal(doc.getElementsByTagName('text').length,0);
    assert.equal(doc.getElementsByTagName('image').length,0);
    const points=pathPoints(doc),halfStroke=Number(path.getAttribute('stroke-width'))/2;
    assert.ok(points.every(([x,y])=>x>=halfStroke&&x<=180-halfStroke&&y>=halfStroke&&y<=35-halfStroke));
    const left=points.filter(([x])=>Math.abs(x-kit.report.paddingMM)<1e-6).map(([,y])=>y).sort((a,b)=>a-b);
    const y=v=>kit.report.paddingMM+(127-v)/127*(35-2*kit.report.paddingMM);
    near(left[0],y(80));near(left.at(-1),y(20));
  }
});

test('Per-system SVGs clip at exact layout breaks with shared vertical coordinates and beat scale',()=>{
  const layout={...makeMeterLayout([],4),breaks:[{beat:1.3,bar:'2',page:false},{beat:3,bar:'3',page:true}]};
  const range=buildRange(low,high,{layout,mode:'linear'}),kit=buildRangePackage(range);
  assert.deepEqual(kit.systems.map(s=>[s.start,s.end]),[[0,1.3],[1.3,3],[3,4]]);
  const pad=kit.report.paddingMM,usableWidth=kit.report.widthMM-2*pad;
  for(const system of kit.systems){
    const doc=parseSVG(system.svg),width=parseFloat(doc.documentElement.getAttribute('width'));
    near(width-2*pad,usableWidth*(system.end-system.start)/(range.end-range.start),1e-5);
    const points=pathPoints(doc),expected=rangeValuesAt(range,system.start);
    const atStart=points.filter(([x])=>Math.abs(x-pad)<1e-6).map(([,y])=>y).sort((a,b)=>a-b);
    const y=v=>pad+(127-v)/127*(kit.report.heightMM-2*pad);
    near(atStart[0],y(expected.upper));near(atStart.at(-1),y(expected.lower));
    assert.equal(kit.files[system.filename],system.svg);
  }
});

test('System splits use the correct sides of a hold transition without a false wedge',()=>{
  const layout={...makeMeterLayout([],2),breaks:[{beat:1,bar:'2',page:false}]};
  const range=buildRange(stream([[0,10],[1,80],[2,20]]),stream([[0,50],[1,100],[2,60]],25),{layout,mode:'hold'});
  const kit=buildRangePackage(range),pad=kit.report.paddingMM,y=v=>pad+(127-v)/127*(kit.report.heightMM-2*pad);
  const before=parseSVG(kit.systems[0].svg),after=parseSVG(kit.systems[1].svg);
  const endX=parseFloat(before.documentElement.getAttribute('width'))-pad;
  const endValues=pathPoints(before).filter(([x])=>Math.abs(x-endX)<1e-5).map(([,v])=>v).sort((a,b)=>a-b);
  const startValues=pathPoints(after).filter(([x])=>Math.abs(x-pad)<1e-5).map(([,v])=>v).sort((a,b)=>a-b);
  near(endValues[0],y(50));near(endValues.at(-1),y(10));
  near(startValues[0],y(100));near(startValues.at(-1),y(80));
});

test('A cropped passage retains source system numbering and clips its first and last boundaries',()=>{
  const layout={...makeMeterLayout([],4),breaks:[{beat:1,bar:'2',page:false},{beat:3,bar:'3',page:false}]};
  const range=buildRange(low,high,{layout,mode:'linear',start:1.5,end:3.5});
  const kit=buildRangePackage(range);
  assert.deepEqual(kit.systems.map(s=>[s.number,s.start,s.end]),[[2,1.5,3],[3,3,3.5]]);
  assert.deepEqual(rangeValuesAt(range,1.5),{lower:35,upper:102.5});
  assert.deepEqual(rangeValuesAt(range,3.5),{lower:17.5,upper:102.5});
  const doc=parseSVG(kit.svg);
  assert.equal(doc.documentElement.getAttribute('data-start-beat'),'1.5');
  assert.equal(doc.documentElement.getAttribute('data-end-beat'),'3.5');
});

test('Export metadata escapes user filenames and ZIP preserves artwork and exact sample records',()=>{
  const range=buildRange(low,high),sourceName='score <draft> & "revision".mid',layoutName='part <A> & B.musicxml';
  const kit=buildRangePackage(range,{style:'filled',sourceName,layoutName}),doc=parseSVG(kit.svg);
  assert.match(doc.getElementsByTagName('desc')[0].textContent,/<draft>|CC24/);
  assert.doesNotMatch(kit.svg,/<draft>/);
  const zip=unzipSync(makeZip(kit.files));
  assert.equal(strFromU8(zip[kit.filename]),kit.svg);
  const report=JSON.parse(strFromU8(zip['report.json']));
  assert.equal(report.sourceName,sourceName);assert.equal(report.layoutName,layoutName);
  assert.equal(report.style,'filled');assert.equal(report.samples.length,range.times.length);
  assert.deepEqual(report.samples[0],{beat:range.start,lower:range.lowerValues[0],upper:range.upperValues[0]});
  const instructions=Object.entries(kit.files).find(([name])=>/\.txt$/i.test(name));
  assert.ok(instructions);assert.match(instructions[1],/uniform|proportional/i);assert.match(instructions[1],/manual|insert|import/i);
  assert.ok(!Object.keys(zip).some(name=>/\.lua$|\.musicxml$/.test(name)));
});

test('SVG export rejects invalid styles and nonfinite or unusable physical dimensions',()=>{
  const range=buildRange(low,high);
  for(const options of [{style:'hatched'},{widthMM:NaN},{heightMM:Infinity},{widthMM:0},{heightMM:-1},{widthMM:1001},{heightMM:201}])assert.throws(()=>buildRangePackage(range,options));
  assert.doesNotThrow(()=>buildRangePackage(range,{widthMM:20,heightMM:5}));
  assert.doesNotThrow(()=>buildRangePackage(range,{widthMM:1000,heightMM:200}));
});

test('Range demo produces a valid smooth band with the changing-meter system boundaries',()=>{
  const midi=parseMidi(readFileSync(new URL('../../web/demo/range.mid',import.meta.url)));
  const layout=parseMusicXML(readFileSync(new URL('../../web/demo/changing-meters.musicxml',import.meta.url),'utf8'),DOMParser);
  assert.deepEqual(midi.streams.map(s=>s.cc),[24,25]);
  assert.notEqual(midi.streams[0].channel,midi.streams[1].channel);
  const range=buildRange(midi.streams[0],midi.streams[1],{layout,endBeat:midi.endBeat});
  assert.equal(range.mode,'smooth');assert.equal(range.start,0);assert.equal(range.end,20);
  assert.ok(range.lowerValues.every((value,i)=>value<=range.upperValues[i]));
  const kit=buildRangePackage(range,{style:'filled'});
  assert.deepEqual(kit.systems.map(s=>[s.start,s.end]),[[0,5.5],[5.5,9],[9,14],[14,20]]);
  for(const s of kit.systems)parseSVG(s.svg);
});
