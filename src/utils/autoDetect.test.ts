import test from 'node:test';
import assert from 'node:assert/strict';
import { detectProviderFromKey, isPlaceholderModelId } from './autoDetect';

test('detectProviderFromKey identifies major API key prefixes accurately', () => {
  assert.equal(detectProviderFromKey('sk-ant-api03-abc').provider, 'anthropic');
  assert.equal(detectProviderFromKey('sk-or-v1-abc').provider, 'openrouter');
  assert.equal(detectProviderFromKey('AIzaSyExampleKey').provider, 'gemini');
  assert.equal(detectProviderFromKey('gsk_example').baseUrl, 'https://api.groq.com/openai/v1');
  assert.equal(detectProviderFromKey('xai-example').baseUrl, 'https://api.x.ai/v1');
  assert.equal(detectProviderFromKey('sk-proj-example').provider, 'openai');
  assert.equal(detectProviderFromKey('unknown-token').detected, false);
});

test('isPlaceholderModelId flags blank and preset placeholder IDs', () => {
  assert.equal(isPlaceholderModelId(''), true);
  assert.equal(isPlaceholderModelId('   '), true);
  assert.equal(isPlaceholderModelId('claude-opus-5-5'), true);
  assert.equal(isPlaceholderModelId('fable-5'), true);
  assert.equal(isPlaceholderModelId('gpt-4.1'), false);
  assert.equal(isPlaceholderModelId('gemini-helium'), false);
});
