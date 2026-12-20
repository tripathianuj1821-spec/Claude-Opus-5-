import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_COLOR_GRADE, type EditorProjectState, type VideoClip } from '../types';
import {
  applyEditorCommand,
  buildCssFilterString,
  findClipAtTime,
  formatTimecode,
  getCanvasDimensions,
  getClipDuration,
  getTotalTimelineDuration,
  moveClip,
  parseAiEditPrompt,
  sanitizeAiCommand,
  splitClipAtTime,
  trimClipBounds,
} from './editorMath';

function makeClip(overrides: Partial<VideoClip> = {}): VideoClip {
  return {
    id: overrides.id ?? 'c1',
    name: overrides.name ?? 'Scene 1',
    sourceType: overrides.sourceType ?? 'sample',
    sampleTheme: overrides.sampleTheme ?? 'sunset',
    duration: overrides.duration ?? 10,
    trimStart: overrides.trimStart ?? 0,
    trimEnd: overrides.trimEnd ?? 10,
    speed: overrides.speed ?? 1,
    volume: overrides.volume ?? 1,
    muted: overrides.muted ?? false,
    rotation: overrides.rotation ?? 0,
    flipH: overrides.flipH ?? false,
    flipV: overrides.flipV ?? false,
    zoom: overrides.zoom ?? 1,
    fadeIn: overrides.fadeIn ?? 0,
    fadeOut: overrides.fadeOut ?? 0,
    lookId: overrides.lookId ?? 'natural',
    grade: overrides.grade ?? { ...DEFAULT_COLOR_GRADE },
  };
}

test('getClipDuration and getTotalTimelineDuration respect trim and speed', () => {
  const c1 = makeClip({ trimStart: 2, trimEnd: 8, speed: 2 }); // 6s / 2 = 3s
  const c2 = makeClip({ id: 'c2', trimStart: 0, trimEnd: 5, speed: 0.5 }); // 5s / 0.5 = 10s
  assert.equal(getClipDuration(c1), 3);
  assert.equal(getClipDuration(c2), 10);
  assert.equal(getTotalTimelineDuration([c1, c2]), 13);
});

test('findClipAtTime maps timeline timestamps accurately into trimmed source time', () => {
  const clips = [
    makeClip({ id: 'a', trimStart: 1, trimEnd: 5, speed: 1 }), // 4s timeline
    makeClip({ id: 'b', trimStart: 2, trimEnd: 10, speed: 2 }), // 4s timeline
  ];
  const atStart = findClipAtTime(clips, 1.5);
  assert.equal(atStart?.clip.id, 'a');
  assert.equal(atStart?.sourceTime, 2.5);

  const inSecond = findClipAtTime(clips, 5.5);
  assert.equal(inSecond?.clip.id, 'b');
  assert.equal(inSecond?.localTime, 1.5);
  assert.equal(inSecond?.sourceTime, 5); // trimStart 2 + 1.5 * 2
});

test('trimClipBounds clamps invalid ranges to safe minimum duration', () => {
  const clip = makeClip({ duration: 10, trimStart: 0, trimEnd: 10 });
  const trimmed = trimClipBounds(clip, 9.95, 12);
  assert.ok(trimmed.trimEnd <= 10);
  assert.ok(trimmed.trimEnd - trimmed.trimStart >= 0.25);
});

test('splitClipAtTime cuts clip cleanly at playhead and rejects edge cuts', () => {
  const clips = [makeClip({ id: 'a', duration: 10, trimStart: 0, trimEnd: 10, speed: 1 })];
  const edge = splitClipAtTime(clips, 0.1, () => 'b');
  assert.equal(edge.splitClipId, null);
  assert.equal(edge.clips.length, 1);

  const split = splitClipAtTime(clips, 4, () => 'b');
  assert.equal(split.splitClipId, 'b');
  assert.equal(split.clips.length, 2);
  assert.equal(split.clips[0].trimEnd, 4);
  assert.equal(split.clips[1].trimStart, 4);
  assert.equal(getTotalTimelineDuration(split.clips), 10);
});

test('moveClip reorders safely and ignores out-of-range moves', () => {
  const clips = [makeClip({ id: '1' }), makeClip({ id: '2' }), makeClip({ id: '3' })];
  assert.deepEqual(
    moveClip(clips, 2, 0).map((c) => c.id),
    ['3', '1', '2']
  );
  assert.deepEqual(
    moveClip(clips, 0, 99).map((c) => c.id),
    ['1', '2', '3']
  );
});

test('getCanvasDimensions, buildCssFilterString, and formatTimecode produce valid outputs', () => {
  assert.deepEqual(getCanvasDimensions('9:16', '1080p'), { width: 1080, height: 1920 });
  assert.deepEqual(getCanvasDimensions('16:9', '720p'), { width: 1280, height: 720 });
  assert.equal(buildCssFilterString(DEFAULT_COLOR_GRADE), 'none');
  assert.equal(
    buildCssFilterString({ ...DEFAULT_COLOR_GRADE, contrast: 120, grayscale: 100 }),
    'contrast(120%) grayscale(100%)'
  );
  assert.equal(formatTimecode(65.42), '01:05.42');
});

test('parseAiEditPrompt and applyEditorCommand turn natural instructions into timeline edits', () => {
  const cmd = parseAiEditPrompt(
    'Make it cinematic 9:16 reel with slow motion and title "Summer Story"',
    8
  );
  assert.equal(cmd.aspectRatio, '9:16');
  assert.equal(cmd.lookId, 'cinema');
  assert.equal(cmd.speed, 0.5);
  assert.equal(cmd.addOverlay?.text, 'Summer Story');

  const initial: EditorProjectState = {
    clips: [makeClip()],
    overlays: [],
    aspectRatio: '16:9',
    fitMode: 'cover',
    quality: '720p',
    fps: 30,
  };
  const updated = applyEditorCommand(initial, cmd, () => 'txt-1');
  assert.equal(updated.aspectRatio, '9:16');
  assert.equal(updated.clips[0].lookId, 'cinema');
  assert.equal(updated.clips[0].grade.letterbox, true);
  assert.equal(updated.clips[0].speed, 0.5);
  assert.equal(updated.overlays.length, 1);
  assert.equal(updated.overlays[0].id, 'txt-1');
});

test('parseAiEditPrompt mute audio does not accidentally apply muted color look', () => {
  const cmd = parseAiEditPrompt('mute audio please', 8);
  assert.equal(cmd.muted, true);
  assert.equal(cmd.lookId, undefined);
});

test('sanitizeAiCommand validates and clamps untrusted AI JSON edit plans', () => {
  const fallback = parseAiEditPrompt('warm golden hour', 5);
  const sanitized = sanitizeAiCommand(
    {
      summary: '  Custom polish  ',
      aspectRatio: '21:9', // invalid -> fallback
      lookId: 'neon-cyber', // invalid -> fallback
      speed: 99, // clamped to 4
      fadeIn: -2, // clamped to 0
      fadeOut: 5, // clamped to 2
      gradePatch: { brightness: 999, contrast: 10, letterbox: true },
      addOverlay: { text: 'Hello', position: 'bottom', startTime: 20, duration: 40, color: 'red' },
    },
    fallback,
    5
  );

  assert.equal(sanitized.summary, 'Custom polish');
  assert.equal(sanitized.aspectRatio, undefined);
  assert.equal(sanitized.lookId, 'warm-gold');
  assert.equal(sanitized.speed, 4);
  assert.equal(sanitized.fadeIn, 0);
  assert.equal(sanitized.fadeOut, 2);
  assert.equal(sanitized.gradePatch?.brightness, 150);
  assert.equal(sanitized.gradePatch?.contrast, 50);
  assert.equal(sanitized.gradePatch?.letterbox, true);
  assert.equal(sanitized.addOverlay?.startTime, 4.5);
  assert.equal(sanitized.addOverlay?.duration, 5);
  assert.equal(sanitized.addOverlay?.color, '#FFFFFF');
});

test('applyEditorCommand clamps overlay startTime and duration to short timeline', () => {
  const initial: EditorProjectState = {
    clips: [makeClip({ duration: 2, trimStart: 0, trimEnd: 2 })],
    overlays: [],
    aspectRatio: '16:9',
    fitMode: 'cover',
    quality: '720p',
    fps: 30,
  };
  const updated = applyEditorCommand(
    initial,
    {
      summary: 'Add title',
      addOverlay: { text: 'Intro', startTime: 10, duration: 15 },
    },
    () => 'txt-short'
  );
  assert.equal(updated.overlays[0].startTime, 1.5);
  assert.equal(updated.overlays[0].duration, 2);
});
