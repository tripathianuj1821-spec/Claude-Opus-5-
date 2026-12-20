import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMarkdownBlocks,
  sanitizeHref,
  tokenizeCodeLine,
  tokenizeInline,
} from './markdown';

test('parseMarkdownBlocks handles headings, fenced code, lists, and streaming unclosed code', () => {
  const input = [
    '## Overview',
    '',
    'Some **bold** text.',
    '',
    '```ts',
    'const total = 42;',
    '```',
    '',
    '- First item',
    '- Second item',
  ].join('\n');

  const blocks = parseMarkdownBlocks(input);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'code');
  if (blocks[2].type === 'code') {
    assert.equal(blocks[2].language, 'ts');
    assert.equal(blocks[2].code, 'const total = 42;');
  }
  assert.equal(blocks[3].type, 'list');

  // Streaming unclosed fence
  const streaming = parseMarkdownBlocks('```python\nprint("hi")');
  assert.equal(streaming.length, 1);
  assert.equal(streaming[0].type, 'code');
});

test('sanitizeHref blocks javascript and data URLs while allowing https and mailto', () => {
  assert.equal(sanitizeHref('https://anthropic.com'), 'https://anthropic.com');
  assert.equal(sanitizeHref('mailto:hello@example.com'), 'mailto:hello@example.com');
  assert.equal(sanitizeHref('javascript:alert(1)'), null);
  assert.equal(sanitizeHref('data:text/html,<script>alert(1)</script>'), null);
});

test('tokenizeInline neutralizes unsafe links and parses formatting', () => {
  const tokens = tokenizeInline('See [safe](https://example.com) and [bad](javascript:alert(1)) plus `code`.');
  const linkTokens = tokens.filter((t) => t.type === 'link');
  assert.equal(linkTokens.length, 1);
  assert.equal(linkTokens[0].href, 'https://example.com');
  assert.equal(tokens.some((t) => t.type === 'code' && t.value === 'code'), true);
});

test('tokenizeCodeLine identifies keywords, strings, and numbers', () => {
  const spans = tokenizeCodeLine('const count = 42; // answer', 'typescript');
  assert.equal(spans.some((s) => s.kind === 'keyword' && s.value === 'const'), true);
  assert.equal(spans.some((s) => s.kind === 'number' && s.value === '42'), true);
  assert.equal(spans.some((s) => s.kind === 'comment'), true);
});
