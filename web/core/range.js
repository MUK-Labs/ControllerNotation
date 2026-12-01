import { EPS, formatBeat, sampleCC } from './contour.js';

const MAX_SOURCE_EVENTS = 20000;
const MAX_VERTICES = 16384;

function checkedStream(stream, role) {
  if (!stream || !Array.isArray(stream.events) || !stream.events.length) {
    throw new Error(`Choose a MIDI controller for the ${role} boundary.`);
  }
  if (!Number.isInteger(stream.cc) || stream.cc < 0 || stream.cc > 127 ||
      !Number.isInteger(stream.channel) || stream.channel < 1 || stream.channel > 16) {
    throw new Error(`The ${role} boundary needs a valid CC number and MIDI channel.`);
  }
  let previous = -Infinity;
  for (const event of stream.events) {
    if (!Number.isFinite(event.beat) || event.beat < 0 || event.beat <= previous) {
      throw new Error(`The ${role} boundary event times must increase and be finite, nonnegative quarter-note beats.`);
    }
    if (!Number.isInteger(event.value) || event.value < 0 || event.value > 127) {
      throw new Error(`The ${role} boundary CC values must be whole numbers from 0–127.`);
    }
    previous = event.beat;
  }
  return stream;
}

// MIDI values persist until the next update. A single event is a valid constant
// boundary, and the last value remains available beyond the last recorded event.
function continuousValues(events, times, mode) {
  if (events.length === 1) return times.map(() => events[0].value);
  const first = events[0].beat, last = events.at(-1).beat;
  return sampleCC(events, times.map(t => Math.max(first, Math.min(last, t))), mode);
}

function heldValue(events, beat, side) {
  let lo = 0, hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].beat < beat || (side === 'right' && events[mid].beat === beat)) lo = mid + 1;
    else hi = mid;
  }
  // A left limit is only requested after the selected start. The clamp also
  // accommodates a grid boundary within numerical tolerance of its first event.
  return events[Math.max(0, lo - 1)].value;
}

/** Build a band as two boundaries on one shared musical timeline and CC scale. */
export function buildRange(lowerStream, upperStream, {
  step = 0.125, mode = 'smooth', start, end, layout = null,
  alignmentConfirmed = false, endBeat,
} = {}) {
  const lower = checkedStream(lowerStream, 'lower');
  const upper = checkedStream(upperStream, 'upper');
  if (lower.events.length + upper.events.length > MAX_SOURCE_EVENTS) {
    throw new Error('These boundaries contain too many source events. Export a shorter MIDI passage (at most 20,000 events across both boundaries).');
  }
  if (![1, 0.5, 0.25, 0.125].includes(step)) {
    throw new Error('Choose a quarter, eighth, sixteenth or thirty-second note grid.');
  }
  if (!['smooth', 'linear', 'hold'].includes(mode)) throw new Error('Unknown range interpolation.');

  const first = Math.max(lower.events[0].beat, upper.events[0].beat);
  const last = Math.max(lower.events.at(-1).beat, upper.events.at(-1).beat);
  start = start == null ? Math.ceil((first - EPS) / step) * step : Number(start);
  if (start === 0) start = 0; // Keep zero stable through JSON reports and geometry comparisons.
  if (end == null) {
    end = Math.floor((last + EPS) / step) * step;
    if (end <= start) {
      const fallback = [layout?.totalBeats, endBeat].find(t => Number.isFinite(t) && t > start);
      if (fallback !== undefined) end = Math.floor((fallback + EPS) / step) * step;
    }
  } else end = Number(end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    throw new Error('There is no complete grid interval for this range. Choose a finer grid or enter an End beat after Start; constant boundaries need a passage duration.');
  }
  const onGrid = t => Math.abs(t / step - Math.round(t / step)) < EPS;
  if (!onGrid(start) || !onGrid(end)) {
    throw new Error('Start and end must fall on the chosen note grid. Values are quarter-note beats from flow start.');
  }
  for (const [role, stream] of [['lower', lower], ['upper', upper]]) {
    if (start < stream.events[0].beat - EPS) {
      throw new Error(`Start beat ${formatBeat(start)} is before the ${role} boundary CC${stream.cc} (channel ${stream.channel}) first known value at beat ${formatBeat(stream.events[0].beat)}. Set an initial MIDI value or choose a later Start.`);
    }
  }
  if (layout) {
    if (!Number.isFinite(layout.totalBeats) || layout.totalBeats <= 0) throw new Error('The MusicXML layout has no valid duration.');
    if (end > layout.totalBeats + EPS) {
      throw new Error('The range extends beyond this MusicXML layout. Check that both exports contain the same flow.');
    }
    if (layout.hasRepeats && !alignmentConfirmed) {
      throw new Error('This layout contains repeats or playback jumps. Confirm that the MIDI follows the written timeline before continuing.');
    }
    if ((layout.breaks || []).some(b => !Number.isFinite(b.beat) || b.beat < 0)) {
      throw new Error('The MusicXML layout has an invalid system break.');
    }
  }

  const intervals = Math.round((end - start) / step);
  if (intervals + 1 > MAX_VERTICES) {
    throw new Error('This range needs too many vertices. Choose a shorter passage or a coarser grid (maximum 16,384 vertices).');
  }
  const points = new Set(Array.from({ length: intervals + 1 }, (_, i) => start + i * step));
  points.add(start); points.add(end);
  for (const stream of [lower, upper]) {
    for (const event of stream.events) if (event.beat > start && event.beat < end) points.add(event.beat);
  }
  for (const br of layout?.breaks || []) if (br.beat > start && br.beat < end) points.add(br.beat);
  const anchors = [...points].sort((a, b) => a - b);
  if (anchors.length > MAX_VERTICES) {
    throw new Error('This range needs too many vertices after preserving its MIDI events. Choose a shorter passage (maximum 16,384 vertices).');
  }

  let times, lowerValues, upperValues;
  if (mode === 'hold') {
    times = []; lowerValues = []; upperValues = [];
    const push = (time, low, high) => { times.push(time); lowerValues.push(low); upperValues.push(high); };
    for (let i = 0; i < anchors.length; i++) {
      const time = anchors[i];
      const low = heldValue(lower.events, time, 'right'), high = heldValue(upper.events, time, 'right');
      if (i) {
        const beforeLow = heldValue(lower.events, time, 'left'), beforeHigh = heldValue(upper.events, time, 'left');
        // Simultaneous updates are one pair of states, never an artificial
        // intermediate state with only one of the two controllers updated.
        if (beforeLow !== low || beforeHigh !== high) push(time, beforeLow, beforeHigh);
      }
      push(time, low, high);
    }
  } else {
    times = anchors;
    lowerValues = continuousValues(lower.events, times, mode);
    upperValues = continuousValues(upper.events, times, mode);
  }
  if (times.length > MAX_VERTICES) {
    throw new Error('This range needs too many vertices including its exact MIDI steps. Choose a shorter passage (maximum 16,384 vertices).');
  }
  for (let i = 0; i < times.length; i++) {
    if (lowerValues[i] > upperValues[i] + EPS) {
      throw new Error(`Range boundaries cross at beat ${formatBeat(times[i])}: lower CC${lower.cc} (channel ${lower.channel}) is ${formatBeat(lowerValues[i])}, above upper CC${upper.cc} (channel ${upper.channel}) at ${formatBeat(upperValues[i])}. Correct the MIDI values or boundary selection.`);
    }
  }

  const warnings = [];
  if (start > first + EPS || end < last - EPS) {
    warnings.push(`The selected passage draws ${formatBeat(start)}–${formatBeat(end)} beats; boundary events outside it are omitted from the graphic.`);
  }
  for (const [role, stream] of [['Lower', lower], ['Upper', upper]]) {
    if (end > stream.events.at(-1).beat + EPS) warnings.push(`${role} CC${stream.cc} holds its last value from beat ${formatBeat(stream.events.at(-1).beat)} to the passage end.`);
    if ((stream.tracks || []).length > 1) warnings.push(`${role} CC${stream.cc} (channel ${stream.channel}) occurs on multiple tracks. Events are merged; the later track wins at equal times.`);
  }
  return {
    lower: { cc: lower.cc, channel: lower.channel }, upper: { cc: upper.cc, channel: upper.channel },
    start, end, step, mode, times, lowerValues, upperValues, count: times.length - 1, warnings, layout,
  };
}

/** Read the rendered piecewise-linear geometry, including either side of a step. */
export function rangeValuesAt(range, beat, side = 'right') {
  if (!['left', 'right'].includes(side)) throw new Error('Choose the left or right side of a range boundary.');
  if (!Number.isFinite(beat) || beat < range.start - EPS || beat > range.end + EPS) {
    throw new Error('This beat is outside the rendered range.');
  }
  beat = Math.max(range.start, Math.min(range.end, beat));
  const times = range.times;
  let lo = 0, hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < beat || (side === 'right' && times[mid] === beat)) lo = mid + 1;
    else hi = mid;
  }
  if (side === 'left' && times[lo] === beat) return { lower: range.lowerValues[lo], upper: range.upperValues[lo] };
  const index = Math.max(0, lo - 1);
  if (times[index] === beat || index === times.length - 1) {
    return { lower: range.lowerValues[index], upper: range.upperValues[index] };
  }
  const fraction = (beat - times[index]) / (times[index + 1] - times[index]);
  return {
    lower: range.lowerValues[index] + fraction * (range.lowerValues[index + 1] - range.lowerValues[index]),
    upper: range.upperValues[index] + fraction * (range.upperValues[index + 1] - range.upperValues[index]),
  };
}
