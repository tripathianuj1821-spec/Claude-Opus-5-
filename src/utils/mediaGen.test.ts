import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeKenBurnsTransform,
  getImageDimensions,
  getVideoCanvasDimensions,
  normalizeVideoStoryboard,
  parseRetryAfterSeconds,
  sanitizeConversationsForStorage,
  sanitizeMediaPrompt,
  scrubUpstreamMediaNames,
} from './mediaGen';

test('getImageDimensions returns valid bounded sizes and defaults to 1:1', () => {
  assert.deepEqual(getImageDimensions('16:9'), { aspectRatio: '16:9', width: 896, height: 504 });
  assert.deepEqual(getImageDimensions('9:16'), { aspectRatio: '9:16', width: 504, height: 896 });
  assert.deepEqual(getImageDimensions('invalid'), { aspectRatio: '1:1', width: 768, height: 768 });
});

test('getVideoCanvasDimensions switches properly between landscape and portrait', () => {
  assert.deepEqual(getVideoCanvasDimensions('16:9'), { width: 960, height: 540 });
  assert.deepEqual(getVideoCanvasDimensions('9:16'), { width: 540, height: 960 });
});

test('sanitizeMediaPrompt trims control chars and enforces length limit', () => {
  const cleaned = sanitizeMediaPrompt('  sunset\n\tmountain\u0007   lake  ');
  assert.equal(cleaned, 'sunset mountain lake');
  assert.equal(sanitizeMediaPrompt('a'.repeat(900)).length, 600);
  assert.equal(sanitizeMediaPrompt(null), '');
});

test('parseRetryAfterSeconds parses Retry-After header and JSON text', () => {
  assert.equal(parseRetryAfterSeconds('', '25'), 25);
  assert.equal(
    parseRetryAfterSeconds('Free limit reached. Retry after 32s, or upgrade.'),
    32
  );
  assert.equal(parseRetryAfterSeconds('unknown limit'), 45);
});

test('normalizeVideoStoryboard parses fenced JSON and falls back cleanly on invalid input', () => {
  const parsed = normalizeVideoStoryboard(
    '```json\n{"title":"Neon Rain","scenePrompt":"Cyberpunk street in rain, cinematic glow","motion":"pan-right","mood":"cool","beats":["Midnight city","Rain reflections"]}\n```',
    'cyberpunk rain'
  );
  assert.equal(parsed.title, 'Neon Rain');
  assert.equal(parsed.motion, 'pan-right');
  assert.equal(parsed.mood, 'cool');
  assert.equal(parsed.beats.length, 2);
  assert.equal(parsed.beats[0].text, 'Midnight city');

  const fallback = normalizeVideoStoryboard('not json at all', 'mountain sunrise drone shot');
  assert.equal(fallback.motion, 'zoom-in');
  assert.ok(fallback.title.length > 0);
  assert.ok(fallback.beats.length >= 2);
});

test('computeKenBurnsTransform stays smooth and bounded', () => {
  const start = computeKenBurnsTransform(0, 'zoom-in');
  const end = computeKenBurnsTransform(1, 'zoom-in');
  assert.ok(end.scale > start.scale);
  assert.ok(start.scale >= 1.0 && end.scale <= 1.25);

  const leftStart = computeKenBurnsTransform(0, 'pan-left');
  const leftEnd = computeKenBurnsTransform(1, 'pan-left');
  assert.ok(leftStart.offsetX > leftEnd.offsetX);
});

test('scrubUpstreamMediaNames hides upstream provider names and URLs', () => {
  const scrubbed = scrubUpstreamMediaNames(
    'Pollinations API key limit reached at https://enter.pollinations.ai/?ref=image'
  );
  assert.ok(!/pollinations/i.test(scrubbed));
  assert.ok(!/api key/i.test(scrubbed));
});

test('sanitizeConversationsForStorage strips blob URLs and oversized data URLs', () => {
  const cleaned = sanitizeConversationsForStorage([
    {
      id: 'c1',
      title: 'Test',
      createdAt: 1,
      updatedAt: 2,
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          content: '',
          createdAt: 2,
          mediaType: 'video',
          mediaStatus: 'Rendering…',
          mediaProgress: 50,
          generatedVideo: {
            videoUrl: 'blob:http://localhost:3000/abc',
            posterUrl: 'data:image/jpeg;base64,' + 'a'.repeat(160_000),
            mimeType: 'video/webm',
            durationSec: 5,
            aspectRatio: '16:9',
            width: 960,
            height: 540,
            title: 'Test',
            motion: 'zoom-in',
            mood: 'cinematic',
            prompt: 'test',
            beats: [],
          },
        },
        {
          id: 'm2',
          role: 'assistant',
          content: '',
          createdAt: 3,
          mediaType: 'image',
          generatedImage: {
            dataUrl: 'data:image/jpeg;base64,' + 'b'.repeat(260_000),
            mimeType: 'image/jpeg',
            width: 768,
            height: 768,
            aspectRatio: '1:1',
            prompt: 'cat',
            seed: 42,
          },
        },
      ],
    },
  ]);

  assert.equal(cleaned[0].messages[0].generatedVideo?.videoUrl, '');
  assert.equal(cleaned[0].messages[0].generatedVideo?.posterUrl, '');
  assert.equal(cleaned[0].messages[0].mediaStatus, undefined);
  assert.equal(cleaned[0].messages[1].generatedImage?.dataUrl, '');
});
