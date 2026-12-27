import { beforeAll, describe, expect, it } from 'vitest';
import { getPublicUrl, isOwnStorageUrl, parseStorageUrl, signStorageUrl } from './url.js';

const BASE = 'https://br-test.storage.example.com';

beforeAll(() => {
  delete process.env['STORAGE_DRIVER'];
  process.env['AWS_ENDPOINT_URL_S3'] = `${BASE}/`;
  process.env['AWS_REGION'] = 'us-east-1';
  process.env['AWS_ACCESS_KEY_ID'] = 'test';
  process.env['AWS_SECRET_ACCESS_KEY'] = 'test';
});

describe('storage URLs', () => {
  it('round-trips a path with spaces', () => {
    const url = getPublicUrl('raw-images', '91999/my photo.jpg');
    expect(url).toBe(`${BASE}/raw-images/91999/my%20photo.jpg`);
    expect(parseStorageUrl(url)).toEqual({ bucket: 'raw-images', path: '91999/my photo.jpg' });
  });

  it('rejects other hosts, lookalike hosts and unknown buckets', () => {
    expect(isOwnStorageUrl(`${BASE}.evil.com/raw-images/a.jpg`)).toBe(false);
    expect(parseStorageUrl('https://fal.media/raw-images/a.jpg')).toBeNull();
    expect(parseStorageUrl(`${BASE}/someone-elses/a.jpg`)).toBeNull();
    expect(parseStorageUrl(`${BASE}/raw-images`)).toBeNull();
  });

  it('signs private files and leaves public ones alone', async () => {
    const pub = getPublicUrl('processed-images', 'o/1.jpg');
    expect(await signStorageUrl(pub, 60)).toBe(pub);
    const signed = await signStorageUrl(getPublicUrl('refund-reasons', '91999/1.ogg'), 60);
    expect(signed).toContain('X-Amz-Signature=');
    expect(signed).toContain('X-Amz-Expires=60');
  });
});
