import { parseMidi } from './core/midi.js';
import { parseMusicXML, makeMeterLayout } from './core/musicxml.js';
import { buildContour, formatBeat } from './core/contour.js';
import { buildPackage } from './core/generate.js';
import { readMusicXML, makeZip } from './core/archive.js';
import { buildKnobs, pointer, UNITS } from './core/knobs.js';
import { buildRange } from './core/range.js';
import { buildRangePackage } from './core/range-svg.js';

const $=id=>document.getElementById(id);
const state={midi:null,layout:null,midiName:'',layoutName:null,kit:null,errors:{midi:null,xml:null},version:{midi:0,xml:0},pending:new Set()};
const text=(id,s)=>{$(id).textContent=s;};
function resetRange(){for(const id of ['start','end'])$(id).value='';$('alignment').checked=false;}
function setMidi(midi,name){
  state.midi=midi;state.midiName=name;text('midi-name',name);
  $('stream').replaceChildren(...midi.streams.map(s=>new Option(`CC${s.cc} · Channel ${s.channel} · ${s.events.length.toLocaleString()} events`,s.key)));
  $('stream').value=midi.streams.reduce((best,s)=>s.events.length>best.events.length?s:best).key;
  $('knob-stream').replaceChildren(...midi.streams.map(s=>new Option(`CC${s.cc} · Channel ${s.channel} · ${s.events.length.toLocaleString()} events`,s.key)));
  $('knob-stream').value=midi.streams.find(s=>s.key!==$('stream').value)?.key||$('stream').value;
  for(const id of ['lower-stream','upper-stream'])$(id).replaceChildren(...midi.streams.map(s=>new Option(`CC${s.cc} · Channel ${s.channel} · ${s.events.length.toLocaleString()} events`,s.key)));
  const ranked=[...midi.streams].sort((a,b)=>a.events.reduce((n,e)=>n+e.value,0)/a.events.length-b.events.reduce((n,e)=>n+e.value,0)/b.events.length);
  $('lower-stream').value=ranked[0].key;$('upper-stream').value=ranked.at(-1).key;
  $('knobs-enabled').checked=false;
}
async function importFile(kind,file){
  if(!file)return;
  const revision=++state.version[kind];state.pending.add(kind);state.errors[kind]=null;render();
  try{
    if(file.size>20*1024*1024)throw new Error('Choose an export smaller than 20 MB.');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const data=kind==='midi'?parseMidi(bytes):parseMusicXML(readMusicXML(bytes));
    if(revision!==state.version[kind])return;
    if(kind==='midi')setMidi(data,file.name);else{state.layout=data;state.layoutName=file.name;text('xml-name',file.name);}
    resetRange();
  }catch(error){if(revision===state.version[kind])state.errors[kind]=error.message;}
  finally{if(revision===state.version[kind]){state.pending.delete(kind);render();}}
}
for(const [kind,input,zone] of [['midi','midi-file','midi-drop'],['xml','xml-file','xml-drop']]){
  $(input).addEventListener('change',event=>{importFile(kind,event.target.files[0]);event.target.value='';});
  $(zone).addEventListener('dragover',event=>{event.preventDefault();$(zone).classList.add('drag');});
  $(zone).addEventListener('dragleave',()=>$(zone).classList.remove('drag'));
  $(zone).addEventListener('drop',event=>{event.preventDefault();$(zone).classList.remove('drag');importFile(kind,event.dataTransfer.files[0]);});
}
$('remove-layout').addEventListener('click',()=>{
  state.version.xml++;state.pending.delete('xml');state.errors.xml=null;state.layout=null;state.layoutName=null;
  text('xml-name','.musicxml, .xml or compressed .mxl');resetRange();render();
});
async function loadDemo(range=false){
  const revisions={midi:++state.version.midi,xml:++state.version.xml};
  state.pending.add('midi');state.pending.add('xml');state.errors={midi:null,xml:null};render();
  try{
    const results=await Promise.all([range?'./demo/range.mid':'./demo/controller.mid','./demo/changing-meters.musicxml'].map(async url=>{
      const response=await fetch(url);if(!response.ok)throw new Error('The example could not be loaded. Try importing your own exports.');return new Uint8Array(await response.arrayBuffer());
    }));
    if(revisions.midi!==state.version.midi||revisions.xml!==state.version.xml)return;
    const midi=parseMidi(results[0]),layout=parseMusicXML(readMusicXML(results[1]));
    setMidi(midi,range?'Example · CC24 lower + CC25 upper':'Example · CC24 contour + CC25 knobs');$('notation').value=range?'range':'contour';$('knobs-enabled').checked=!range;state.layout=layout;state.layoutName='Example · Dorico changing-meter layout';text('xml-name',state.layoutName);resetRange();
  }catch(error){if(revisions.midi===state.version.midi)state.errors.midi=error.message;}
  finally{for(const kind of ['midi','xml'])if(revisions[kind]===state.version[kind])state.pending.delete(kind);render();}
}
$('demo').addEventListener('click',()=>loadDemo());
$('range-demo').addEventListener('click',()=>loadDemo(true));
$('settings').addEventListener('input',event=>{
  if(['stream','lower-stream','upper-stream','notation'].includes(event.target.id))resetRange();
  if(event.target.id==='knob-unit'){const u=UNITS[$('knob-unit').value];$('knob-min').value=u.min;$('knob-max').value=u.max;}
  render();
});

function render(){
  state.kit=null;$('download').disabled=true;$('download-svg').disabled=true;text('download-status','');text('build-error','');$('build-error').hidden=true;
  const isRange=$('notation').value==='range';
  for(const id of ['contour-controls','contour-height','knob-settings','engraving-controls','contour-legend','contour-handoff'])$(id).hidden=isRange;
  for(const id of ['range-controls','range-legend','range-handoff','download-svg'])$(id).hidden=!isRange;
  text('grid-label',isRange?'Sampling grid':'Anchor grid');
  $('mode').querySelector('[value="hold"]').textContent=isRange?'Hold · exact steps':'Hold · sampled steps';
  text('preview-title',isRange?'A range, shaped in time.':'A gesture, anchored in time.');
  text('download-label',isRange?'Download SVG kit (ZIP)':'Download Dorico kit');
  text('takeaway-description',isRange?'Export a transparent range band for insertion into your score. The kit also includes system strips and a placement report.':'Download a guide score and short scripts that draw native lines. A few setup steps happen inside Dorico.');
  text('chart-caption',isRange?'Shared MIDI scale, 0–127. SVGs contain only the black band on a transparent background. Preview and export use uniform beat spacing.':'Quarter-note beats from flow start. Preview spacing is uniform; Dorico uses the score’s rhythmic spacing.');
  text('height-value',`${$('height').value} staff spaces`);
  $('knob-controls').hidden=!$('knobs-enabled').checked;$('custom-unit-field').hidden=$('knob-unit').value!=='custom';
  const errors=Object.values(state.errors).filter(Boolean);text('file-error',errors.join(' '));$('file-error').hidden=!errors.length;
  $('settings').disabled=!state.midi||!!state.pending.size;$('demo').disabled=!!state.pending.size;$('range-demo').disabled=!!state.pending.size;
  $('remove-layout').hidden=!state.layout&&!state.errors.xml;$('repeat-check').hidden=!state.layout?.hasRepeats;
  text('import-status',state.pending.size?'Reading your exports…':state.midi?`${state.midi.streams.length} controller stream${state.midi.streams.length===1?'':'s'} · ${state.midi.ppqn} ticks per quarter note${!state.midi.meters.length&&!state.layout?' · no MIDI meter; using fallback':''}`:'');
  $('preview-content').hidden=true;$('preview-empty').hidden=false;$('warnings').replaceChildren();
  text('preview-badge',state.midi?'Ready to shape':'Waiting for MIDI');
  text('start-location','The kit identifies the exact guide note.');text('download-detail',isRange?'Complete SVG · system strips · placement report':'MusicXML guide · Lua scripts · step-by-step instructions');
  const layoutText=state.layout?`${state.layout.bars.length} bars · ${state.layout.breaks.length+1} systems · MusicXML layout snapshot`:isRange?'No MusicXML: export the complete passage as one strip.':'No MusicXML: system endings need a manual check in Dorico.';
  $('layout-status').lastElementChild.textContent=layoutText;$('layout-status').firstElementChild.classList.toggle('muted-dot',!state.layout);
  if(!state.midi||state.pending.size||errors.length)return;
  try{
    if(isRange){renderRange();return;}
    if(!$('end-dx').value||!$('system-dx').value)throw new Error('Enter both engraving offsets, or use the defaults 1.125 and 0.7.');
    const stream=state.midi.streams.find(s=>s.key===$('stream').value);
    const contour=buildContour(stream,{step:Number($('grid').value),mode:$('mode').value,height:Number($('height').value),
      start:$('start').value===''?undefined:Number($('start').value),end:$('end').value===''?undefined:Number($('end').value),layout:state.layout,alignmentConfirmed:$('alignment').checked});
    if($('knobs-enabled').checked&&(!$('knob-min').value||!$('knob-max').value))throw new Error('Enter both knob range endpoints.');
    const knobs=$('knobs-enabled').checked?buildKnobs(state.midi.streams.find(s=>s.key===$('knob-stream').value),contour,
      {unit:$('knob-unit').value,min:Number($('knob-min').value),max:Number($('knob-max').value),decimals:Number($('knob-decimals').value),customUnit:$('knob-custom').value}):null;
    const kit=buildPackage(contour,{meters:state.midi.meters,fallback:$('meter').value,endDX:Number($('end-dx').value),systemEndDX:Number($('system-dx').value),sourceName:state.midiName,layoutName:state.layoutName,knobs});
    state.kit=kit;$('download').disabled=false;$('preview-content').hidden=false;$('preview-empty').hidden=true;
    text('preview-badge',`CC${contour.cc} · Channel ${contour.channel}`);
    text('start-location',`Start at ${kit.startDescription}.`);
    text('download-detail',`${contour.count} lines · ${kit.chunks.length} short scripts${knobs?` · ${knobs.markers.length} knob SVG instructions (manual placement)`:''}`);
    drawChart(contour,stream,kit.layout,knobs);
    $('stats').replaceChildren(...[[contour.count,'native segments'],[contour.systemEnds.length,'mapped system endings'],[contour.error.max.toFixed(1),'max. error / 127 CC']].map(([value,label])=>{
      const div=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=value;small.textContent=label;div.append(strong,small);return div;
    }));
    const warnings=[...contour.warnings,...(knobs?.warnings||[])];
    if(state.layout)warnings.push('Breaks mapped automatically. Keep this destination layout’s breaks and check the calibrated end offsets in Dorico.');
    if(kit.layout.appended)warnings.push('A guide-only bar was added for the final anchor. Check the last line when transferring to the end of a flow.');
    if(contour.error.max>8)warnings.push('Some source events differ noticeably from the sampled line. Try a finer grid or inspect the fast transitions.');
    if(contour.count>512)warnings.push('This is a long drawing operation. Consider a shorter passage and save between script chunks.');
    $('warnings').replaceChildren(...warnings.map(w=>{const p=document.createElement('p');p.textContent=w;return p;}));
  }catch(error){text('build-error',error.message);$('build-error').hidden=false;text('preview-badge','Check settings');}
}

function renderRange(){
  const lower=state.midi.streams.find(s=>s.key===$('lower-stream').value),upper=state.midi.streams.find(s=>s.key===$('upper-stream').value);
  const range=buildRange(lower,upper,{step:Number($('grid').value),mode:$('mode').value,
    start:$('start').value===''?undefined:Number($('start').value),end:$('end').value===''?undefined:Number($('end').value),
    layout:state.layout,alignmentConfirmed:$('alignment').checked,endBeat:state.midi.endBeat});
  const kit=buildRangePackage(range,{style:$('band-style').value,widthMM:Number($('svg-width').value),heightMM:Number($('svg-height').value),sourceName:state.midiName,layoutName:state.layoutName});
  const layout=state.layout||makeMeterLayout(state.midi.meters,range.end,$('meter').value);
  state.kit={...kit,notation:'range'};$('download').disabled=false;$('download-svg').disabled=false;
  $('preview-content').hidden=false;$('preview-empty').hidden=true;
  text('preview-badge','Range notation');
  text('lower-legend',`Lower: CC${range.lower.cc} · Ch ${range.lower.channel}`);
  text('upper-legend',`Upper: CC${range.upper.cc} · Ch ${range.upper.channel}`);
  text('download-detail',`Complete SVG · ${kit.systems.length} system strip${kit.systems.length===1?'':'s'} · report and instructions`);
  drawRangeChart(range,layout,$('band-style').value);
  $('stats').replaceChildren(...[[formatBeat(range.end-range.start),'quarter-note beats'],[kit.systems.length,'SVG system strips'],[`${range.lower.cc} / ${range.upper.cc}`,'lower / upper CC']].map(([value,label])=>{
    const div=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=value;small.textContent=label;div.append(strong,small);return div;
  }));
  $('warnings').replaceChildren(...[...new Set([...range.warnings,...kit.warnings])].map(w=>{const p=document.createElement('p');p.textContent=w;return p;}));
}

function drawRangeChart(range,layout,style){
  const svg=$('chart'),ns='http://www.w3.org/2000/svg';svg.replaceChildren();
  const add=(name,attrs={},content)=>{const e=document.createElementNS(ns,name);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(content!==undefined)e.textContent=content;svg.append(e);return e;};
  add('title',{id:'chart-title'},`Range between lower CC${range.lower.cc} channel ${range.lower.channel} and upper CC${range.upper.cc} channel ${range.upper.channel}`);
  add('desc',{id:'chart-desc'},`${style==='filled'?'Filled':'Outline'} band from beat ${formatBeat(range.start)} to ${formatBeat(range.end)} on a shared 0–127 MIDI scale. Time is proportional to quarter-note beats.`);
  const x=t=>46+(t-range.start)/(range.end-range.start)*690,y=v=>220-v/127*159;
  for(const v of [0,32,64,96,127]){add('line',{x1:46,x2:736,y1:y(v),y2:y(v),class:'grid-line'});add('text',{x:32,y:y(v)+4,'text-anchor':'end'},v);}
  const visible=layout.bars.filter(b=>b.start>=range.start&&b.start<=range.end),stride=Math.max(1,Math.ceil(visible.length/12));
  visible.forEach((bar,i)=>{const xx=x(bar.start);add('line',{x1:xx,x2:xx,y1:51,y2:230,class:'bar-line'});if(i%stride===0&&xx<710){add('text',{x:xx+4,y:26},`m.${bar.number}`);add('text',{x:xx+4,y:42,class:'chart-meter'},bar.meter.label);}});
  const forward=range.times.map((t,i)=>`${i?'L':'M'}${x(t).toFixed(3)},${y(range.upperValues[i]).toFixed(3)}`).join('');
  const back=range.times.map((_,i)=>range.times.length-1-i).map(i=>`L${x(range.times[i]).toFixed(3)},${y(range.lowerValues[i]).toFixed(3)}`).join('');
  add('path',{d:forward+back+'Z',class:`range-band ${style}`});
  for(const b of layout.breaks)if(b.beat>range.start&&b.beat<range.end){const xx=x(b.beat);add('line',{x1:xx,x2:xx,y1:49,y2:232,class:'system-line'});}
  for(let i=0;i<=6;i++){const t=range.start+i*(range.end-range.start)/6;add('text',{x:x(t),y:251,'text-anchor':'middle'},Number(t.toFixed(2)));}
  add('text',{x:391,y:277,'text-anchor':'middle'},'Quarter-note beats');
}

function drawChart(c,stream,layout,knobs){
  const svg=$('chart'),ns='http://www.w3.org/2000/svg';svg.replaceChildren();
  const add=(name,attrs={},content)=>{const e=document.createElementNS(ns,name);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(content!==undefined)e.textContent=content;svg.append(e);return e;};
  add('title',{id:'chart-title'},`CC${c.cc}, ${c.count} native segments${knobs?`, ${knobs.markers.length} knobs from CC${knobs.cc}`:''}`);
  add('desc',{id:'chart-desc'},`Quarter-note beats ${formatBeat(c.start)} to ${formatBeat(c.end)}. ${c.systemEnds.length} system endings mapped from MusicXML. Maximum source event error ${c.error.max.toFixed(1)} CC units.`);
  const low=Math.max(0,c.start-c.step*2),high=c.end+c.step*2,x=t=>46+(t-low)/(high-low)*690,y=v=>220-v/127*(knobs?135:159);
  for(const v of [0,32,64,96,127]){add('line',{x1:46,x2:736,y1:y(v),y2:y(v),class:'grid-line'});add('text',{x:32,y:y(v)+4,'text-anchor':'end'},v);}
  const visible=layout.bars.filter(b=>b.start+b.duration>=low&&b.start<=high),stride=Math.max(1,Math.ceil(visible.length/16));
  visible.forEach((bar,i)=>{
    if(bar.start<low||bar.start>high)return;
    const xx=x(bar.start);add('line',{x1:xx,x2:xx,y1:51,y2:230,class:'bar-line'});
    if(i%stride===0){add('text',{x:xx+5,y:26},`m.${bar.number}`);add('text',{x:xx+5,y:42,class:'chart-meter'},bar.meter.label);}
  });
  for(const b of layout.breaks)if(b.beat>=low&&b.beat<=high){const xx=x(b.beat);add('line',{x1:xx,x2:xx,y1:49,y2:232,class:'system-line'});}
  const raw=stream.events.filter(e=>e.beat>=low&&e.beat<=high),rawStride=Math.max(1,Math.ceil(raw.length/5000));
  const path=points=>points.map(([a,b],i)=>`${i?'L':'M'}${x(a).toFixed(2)},${y(b).toFixed(2)}`).join('');
  add('path',{d:path(raw.filter((e,i)=>i%rawStride===0||i===raw.length-1).map(e=>[e.beat,e.value])),class:'source-path'});
  add('path',{d:path(c.times.map((t,i)=>[t,c.values[i]])),class:'contour-path'});
  if(c.count<220)for(let i=0;i<c.times.length;i++)add('circle',{cx:x(c.times[i]),cy:y(c.values[i]),r:1.65,class:'contour-dot'});
  for(const m of knobs?.markers||[]){
    const xx=x(m.beat),yy=y(m.contourValue),p=pointer(m.value,9);
    const g=add('g',{'class':'knob-marker','data-beat':m.beat,'data-cc':m.value});
    const child=(name,attrs,content)=>{const e=add(name,attrs,content);g.append(e);};
    child('title',{},`${m.label} · CC${knobs.cc} value ${m.value} · beat ${formatBeat(m.beat)}`);
    child('circle',{cx:xx,cy:yy,r:13,fill:'white',stroke:'#20332f','stroke-width':1.6});
    child('path',{d:`M${xx},${yy}l${p.x},${p.y}`,stroke:'#20332f','stroke-width':2,'stroke-linecap':'round',fill:'none'});
    child('text',{x:xx,y:yy-20,'text-anchor':'middle',class:'knob-label'},m.label);
  }
  for(let i=0;i<=6;i++){const t=c.start+i*(c.end-c.start)/6;add('text',{x:x(t),y:251,'text-anchor':'middle'},Number(t.toFixed(2)));}
  add('text',{x:391,y:277,'text-anchor':'middle'},'Quarter-note beats');
}

function downloadBlob(blob,filename){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
$('download-svg').addEventListener('click',()=>{
  if(state.kit?.notation!=='range')return;
  try{downloadBlob(new Blob([state.kit.svg],{type:'image/svg+xml;charset=utf-8'}),state.kit.filename);text('download-status','SVG prepared. Insert and scale it in your score.');}
  catch(error){text('build-error',`Could not export SVG: ${error.message}`);$('build-error').hidden=false;}
});
$('download').addEventListener('click',()=>{
  if(!state.kit)return;
  try{
    downloadBlob(new Blob([makeZip(state.kit.files)],{type:'application/zip'}),state.kit.notation==='range'?'controller-notation-range.zip':`controller-notation-cc${state.kit.report.cc}.zip`);
    text('download-status','Kit prepared. Open START-HERE.txt after unzipping it.');
  }catch(error){text('build-error',`Could not build the download: ${error.message}`);$('build-error').hidden=false;}
});
render();
