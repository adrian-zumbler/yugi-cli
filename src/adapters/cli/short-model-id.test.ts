import { describe, expect, it } from 'vitest';
import { shortModelId } from './short-model-id.js';

describe('shortModelId', () => {
  it('drops the org prefix up to and including the first slash', () => {
    expect(shortModelId('Xenova/multilingual-e5-small')).toBe(
      'multilingual-e5-small',
    );
  });

  it('leaves a model id with no slash unchanged', () => {
    expect(shortModelId('multilingual-e5-small')).toBe('multilingual-e5-small');
  });

  it('only drops the first segment when there are multiple slashes', () => {
    expect(shortModelId('org/team/model')).toBe('team/model');
  });
});
