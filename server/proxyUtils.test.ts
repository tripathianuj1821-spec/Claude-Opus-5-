import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModelsEndpoint,
  buildProviderEndpoint,
  classifyUpstreamError,
  isBlockedIp,
  parseAnthropicSseLine,
  parseOpenAISseLine,
  pickBestChatModels,
  scrubApiKey,
} from './proxyUtils';

test('isBlockedIp blocks loopback, private, link-local, and mapped IPv4 addresses', () => {
  assert.equal(isBlockedIp('127.0.0.1'), true);
  assert.equal(isBlockedIp('10.0.0.5'), true);
  assert.equal(isBlockedIp('172.16.0.1'), true);
  assert.equal(isBlockedIp('192.168.1.1'), true);
  assert.equal(isBlockedIp('169.254.169.254'), true);
  assert.equal(isBlockedIp('::1'), true);
  assert.equal(isBlockedIp('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedIp('8.8.8.8'), false);
});

test('buildProviderEndpoint and buildModelsEndpoint normalize URLs without duplicate v1', () => {
  assert.equal(
    buildProviderEndpoint('anthropic', 'https://api.anthropic.com'),
    'https://api.anthropic.com/v1/messages'
  );
  assert.equal(
    buildProviderEndpoint('anthropic', 'https://api.anthropic.com/v1/'),
    'https://api.anthropic.com/v1/messages'
  );
  assert.equal(
    buildProviderEndpoint('openai', 'https://api.openai.com/v1'),
    'https://api.openai.com/v1/chat/completions'
  );
  assert.equal(
    buildProviderEndpoint('openrouter', 'https://openrouter.ai/api/v1'),
    'https://openrouter.ai/api/v1/chat/completions'
  );
  assert.equal(
    buildModelsEndpoint('anthropic', 'https://api.anthropic.com/v1/messages'),
    'https://api.anthropic.com/v1/models'
  );
  assert.equal(
    buildModelsEndpoint('openai', 'https://api.openai.com/v1/chat/completions'),
    'https://api.openai.com/v1/models'
  );
  assert.equal(
    buildModelsEndpoint('openrouter', 'https://openrouter.ai/api/v1'),
    'https://openrouter.ai/api/v1/models'
  );
});

test('pickBestChatModels filters out non-chat models and prioritizes strong chat models', () => {
  const picked = pickBestChatModels('openai', [
    'text-embedding-3-large',
    'whisper-1',
    'dall-e-3',
    'gpt-4o-mini',
    'gpt-4.1',
  ]);
  assert.equal(picked[0], 'gpt-4.1');
  assert.equal(picked.includes('whisper-1'), false);
  assert.equal(picked.includes('dall-e-3'), false);
});

test('classifyUpstreamError identifies exhaustion and scrubs leaked keys', () => {
  const key = 'sk-ant-api03-verysecretkeyvalue1234';
  const quota = classifyUpstreamError(
    402,
    JSON.stringify({ error: { message: `Billing error for ${key}` } }),
    key
  );
  assert.equal(quota.exhaustion, true);
  assert.equal(quota.message.includes(key), false);

  const auth = classifyUpstreamError(401, 'Invalid API key', key);
  assert.equal(auth.exhaustion, false);
  assert.equal(auth.code, 'auth_error');

  assert.equal(scrubApiKey(`bad ${key}`, key).includes(key), false);
});

test('SSE parsers extract text deltas and completion markers cleanly', () => {
  assert.deepEqual(
    parseOpenAISseLine('data: {"choices":[{"delta":{"content":"Hello"}}]}'),
    { text: 'Hello' }
  );
  assert.deepEqual(parseOpenAISseLine('data: [DONE]'), { done: true });
  assert.deepEqual(
    parseAnthropicSseLine(
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"World"}}'
    ),
    { text: 'World' }
  );
  assert.deepEqual(parseAnthropicSseLine('data: {"type":"message_stop"}'), { done: true });
});
