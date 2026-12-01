import { EPS, formatBeat } from './contour.js';
import { rangeValuesAt } from './range.js';

const PADDING = 0.3, STROKE = 0.25;
const number = value => Number(value.toFixed(6)).toString();
const xml = value => String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '\ufffd')
  .replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));

function validateRange(range) {
  if (!range || !Number.isFinite(range.start) || !Number.isFinite(range.end) || range.start < 0 || range.end <= range.start)
    throw new Error('Choose a nonempty range before exporting SVG artwork.');
  const { times, lowerValues, upperValues } = range;
  if (!Array.isArray(times) || !Array.isArray(lowerValues) || !Array.isArray(upperValues) || times.length < 2 ||
      times.length > 40000 || lowerValues.length !== times.length || upperValues.length !== times.length)
    throw new Error('The range has invalid or excessive SVG sample data.');
  for (const stream of [range.lower, range.upper]) {
    if (!stream || !Number.isInteger(stream.cc) || stream.cc < 0 || stream.cc > 127 ||
        !Number.isInteger(stream.channel) || stream.channel < 1 || stream.channel > 16)
      throw new Error('Choose valid lower and upper CC streams before exporting.');
  }
  times.forEach((time, i) => {
    if (![time, lowerValues[i], upperValues[i]].every(Number.isFinite) || time < range.start-EPS || time > range.end+EPS ||
        (i && time < times[i-1]) || lowerValues[i] < -EPS || upperValues[i] > 127+EPS || lowerValues[i] > upperValues[i]+EPS)
      throw new Error('The range contains invalid or crossed SVG boundaries.');
  });
  if (Math.abs(times[0]-range.start) > EPS || Math.abs(times.at(-1)-range.end) > EPS)
    throw new Error('The SVG samples must cover the entire selected range.');
}

// Clip the rendered polyline, preserving both vertices of internal hold jumps.
// A split uses the pre-jump value at the old system's end and the post-jump
// value at the new system's start. Keep any jump at the full passage's end.
function clipPoints(range, start, end) {
  const point = (beat, side) => ({ beat, ...rangeValuesAt(range, beat, side) });
  const points = [point(start, 'right')];
  for (let i = 0; i < range.times.length; i++) {
    const beat = range.times[i];
    if (beat > start && beat < end)
      points.push({ beat, lower:range.lowerValues[i], upper:range.upperValues[i] });
  }
  if (end === range.end) {
    for (let i = 0; i < range.times.length; i++) if (range.times[i] === end)
      points.push({ beat:end, lower:range.lowerValues[i], upper:range.upperValues[i] });
  } else points.push(point(end, 'left'));
  return points;
}

function artwork(range, points, { start, end, widthMM, heightMM, style, sourceName }) {
  const x = beat => PADDING+(beat-start)/(end-start)*(widthMM-2*PADDING);
  const y = value => PADDING+(127-value)/127*(heightMM-2*PADDING);
  const upper = points.map(p => [x(p.beat), y(p.upper)]);
  const lower = points.map(p => [x(p.beat), y(p.lower)]).reverse();
  const path = [...upper,...lower].map(([px,py],i) => `${i?'L':'M'}${number(px)} ${number(py)}`).join(' ')+' Z';
  const title = `Range notation: lower CC${range.lower.cc}, channel ${range.lower.channel}; upper CC${range.upper.cc}, channel ${range.upper.channel}`;
  const description = `${sourceName ? `${sourceName}. ` : ''}Quarter-note beats ${formatBeat(start)} to ${formatBeat(end)}. ${style==='filled'?'Filled':'Outline'} band. Shared MIDI value scale 0–127; uniform beat spacing. Transparent artwork for manual score placement.`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${number(widthMM)}mm" height="${number(heightMM)}mm" viewBox="0 0 ${number(widthMM)} ${number(heightMM)}" role="img" aria-labelledby="range-title range-desc" data-start-beat="${number(start)}" data-end-beat="${number(end)}">
<title id="range-title">${xml(title)}</title>
<desc id="range-desc">${xml(description)}</desc>
<path d="${path}" fill="${style==='filled'?'black':'none'}" stroke="black" stroke-width="${STROKE}" stroke-linejoin="round" stroke-linecap="round"/>
</svg>
`;
}

export function buildRangePackage(range, { style='outline', widthMM=180, heightMM=35, sourceName='', layoutName=null }={}) {
  validateRange(range);
  if (!['outline','filled'].includes(style)) throw new Error('Choose outline or filled range artwork.');
  if (!Number.isFinite(widthMM) || widthMM < 20 || widthMM > 1000)
    throw new Error('SVG width must be between 20 and 1000 mm.');
  if (!Number.isFinite(heightMM) || heightMM < 5 || heightMM > 200)
    throw new Error('SVG height must be between 5 and 200 mm.');

  const breaks = [...new Set((range.layout?.breaks || []).map(b => b.beat))].sort((a,b) => a-b);
  if (breaks.some(beat => !Number.isFinite(beat) || beat < 0)) throw new Error('Invalid MusicXML system break.');
  const internal = breaks.filter(beat => beat > range.start+EPS && beat < range.end-EPS);
  if (internal.length > 255) throw new Error('This passage spans more than 256 systems. Export a shorter passage.');
  const boundaries = [range.start,...internal,range.end];
  const firstSystem = 1+breaks.filter(beat => beat <= range.start+EPS).length;
  const common = { style, widthMM, heightMM, sourceName:String(sourceName) };
  const filename = 'range.svg';
  const svg = artwork(range, clipPoints(range,range.start,range.end), { ...common, start:range.start, end:range.end });
  const files = { [filename]:svg };
  const systems = boundaries.slice(0,-1).map((start,i) => {
    const end = boundaries[i+1], systemNumber = firstSystem+i;
    const systemWidth = 2*PADDING+(widthMM-2*PADDING)*(end-start)/(range.end-range.start);
    const systemFilename = `systems/system-${String(systemNumber).padStart(3,'0')}.svg`;
    const systemSVG = artwork(range, clipPoints(range,start,end), { ...common, start, end, widthMM:systemWidth });
    files[systemFilename] = systemSVG;
    return { start,end,number:systemNumber,filename:systemFilename,svg:systemSVG,widthMM:systemWidth,heightMM };
  });
  const warnings = [...new Set([
    ...(range.warnings || []),
    'SVG spacing is uniform in quarter-note beats, not Dorico’s engraved note spacing. Import, size and position the artwork manually; check its alignment with the score.',
    ...(range.layout ? ['System SVGs follow the supplied MusicXML layout snapshot. Regenerate them if the score’s system breaks change.'] : ['No MusicXML layout was supplied. The export contains one continuous band; split or position it manually for your score.']),
    ...(systems.some(s => s.widthMM-2*PADDING < 2) ? ['One or more system slices are narrower than 2 mm at this scale. Increase the export width or adjust their size when placing them.'] : []),
  ])];
  const report = {
    version:1,notation:'range',sourceName:String(sourceName),layoutName,
    lower:{cc:range.lower.cc,channel:range.lower.channel},upper:{cc:range.upper.cc,channel:range.upper.channel},
    style,interpolation:range.mode,gridQuarterBeats:range.step,
    startQuarterBeat:range.start,endQuarterBeat:range.end,widthMM,heightMM,paddingMM:PADDING,strokeWidthMM:STROKE,
    verticalScale:'linear MIDI CC 0–127',horizontalSpacing:'uniform quarter-note beats',
    samples:range.times.map((beat,i) => ({beat,lower:range.lowerValues[i],upper:range.upperValues[i]})),
    systems:systems.map(s => ({number:s.number,startQuarterBeat:s.start,endQuarterBeat:s.end,file:s.filename,widthMM:s.widthMM,heightMM:s.heightMM})),
    warnings,
  };
  files['report.json'] = JSON.stringify(report,null,2)+'\n';
  files['START-HERE.txt'] = `RANGE NOTATION — SVG ARTWORK

Lower boundary: CC${range.lower.cc}, channel ${range.lower.channel}.
Upper boundary: CC${range.upper.cc}, channel ${range.upper.channel}.
Source MIDI: ${String(sourceName) || 'not named'}
MusicXML layout: ${layoutName == null ? 'not supplied' : String(layoutName)}
Passage: quarter-note beats ${formatBeat(range.start)}–${formatBeat(range.end)} from flow start.
Appearance: ${style}. Interpolation: ${range.mode}.

FILES
range.svg is the complete selected passage, ${widthMM} × ${heightMM} mm.
systems/ contains ${systems.length} SVG${systems.length===1?'':'s'} split at the supplied system breaks.
report.json records the selected streams, sample values, dimensions and timings.

INSERT INTO YOUR SCORE
Import the SVG as graphic artwork in your notation or page-layout application.
For a multi-system passage, use one systems/ SVG per listed score system.
Position and size each graphic manually against the corresponding musical time.
The artwork uses transparent surroundings and black ink, with no printed axes,
labels or barlines. Add a legend in your score defining the meaning of the range.
This export does not create Dorico line objects, playing techniques or playback.

SCALE AND SYSTEM EDGES
Both boundaries share a fixed linear MIDI scale: 0 at the bottom, 127 at the top.
The ${heightMM} mm height includes ${PADDING} mm transparent margins on each side.
Boundary strokes are ${STROKE} mm wide and stay inside those margins.
Horizontal spacing is uniform in quarter-note beats. It does not reproduce the
score's engraved note spacing; check alignment within every system after import.
System artwork widths are proportional to their beat spans, plus the same
${PADDING} mm left and right margins. Resize widths as needed for your actual layout.
The bands have vertical end caps. Smooth and linear curves are sampled into
connected straight edges; hold mode retains exact vertical changes.
At a system break, the previous system ends at the left-hand value and the next
starts at the right-hand value. A hold jump at that break therefore stays on
the correct side. Genuine continuous boundaries meet at the same height.

SYSTEM SLICES
${systems.map(s => `${s.filename}: beats ${formatBeat(s.start)}–${formatBeat(s.end)}, ${number(s.widthMM)} × ${heightMM} mm`).join('\n')}

NOTES
${warnings.join('\n')}
`;
  return {files,svg,filename,systems,report,warnings};
}
