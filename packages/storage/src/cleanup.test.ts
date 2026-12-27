import { DeleteObjectsCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { cleanupBucketByAge } from './cleanup.js';

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

type File = { Key: string; LastModified?: Date };

/** Stands in for the S3 client: serves one page of files per list call. */
function fakeClient(pages: File[][], failing = new Set<string>()) {
  const removed: string[] = [];
  const batches: number[] = [];
  let lists = 0;
  const client = {
    async send(command: unknown) {
      if (command instanceof ListObjectsV2Command) {
        const index = Number(command.input.ContinuationToken ?? 0);
        lists++;
        const more = index + 1 < pages.length;
        return {
          Contents: pages[index],
          IsTruncated: more,
          NextContinuationToken: more ? String(index + 1) : undefined,
        };
      }
      if (command instanceof DeleteObjectsCommand) {
        const keys = command.input.Delete!.Objects!.map((o) => o.Key!);
        batches.push(keys.length);
        removed.push(...keys.filter((k) => !failing.has(k)));
        return {
          Errors: keys.filter((k) => failing.has(k)).map((Key) => ({ Key, Message: 'denied' })),
        };
      }
      throw new Error('unexpected command');
    },
  };
  // The S3Client.send overloads cannot be satisfied by a hand-written fake.
  return { client: client as never, removed, batches, listCalls: () => lists };
}

describe('cleanupBucketByAge', () => {
  it('does nothing in an empty bucket', async () => {
    const f = fakeClient([[]]);
    expect(await cleanupBucketByAge('raw-images', 30 * DAY, f.client)).toMatchObject({
      scanned: 0,
      deleted: 0,
      errors: 0,
    });
    expect(f.batches).toEqual([]);
  });

  it('deletes only files past the retention window, in any folder', async () => {
    const f = fakeClient([
      [
        { Key: '91999/old.jpg', LastModified: daysAgo(45) },
        { Key: '91999/borderline.jpg', LastModified: daysAgo(29) },
        { Key: 'root-old.jpg', LastModified: daysAgo(365) },
      ],
    ]);
    const result = await cleanupBucketByAge('raw-images', 30 * DAY, f.client);
    expect(result).toMatchObject({ scanned: 3, deleted: 2, errors: 0 });
    expect(f.removed).toEqual(['91999/old.jpg', 'root-old.jpg']);
  });

  it('keeps files whose age is unknown', async () => {
    const f = fakeClient([[{ Key: 'no-date.jpg' }]]);
    expect(await cleanupBucketByAge('raw-images', 30 * DAY, f.client)).toMatchObject({
      skippedNoTimestamp: 1,
      deleted: 0,
    });
  });

  it('counts a rejected delete without losing the rest', async () => {
    const f = fakeClient(
      [
        [
          { Key: 'a', LastModified: daysAgo(60) },
          { Key: 'b', LastModified: daysAgo(60) },
        ],
      ],
      new Set(['a']),
    );
    expect(await cleanupBucketByAge('raw-images', 30 * DAY, f.client)).toMatchObject({
      deleted: 1,
      errors: 1,
    });
  });

  it('visits every page and deletes in batches of 1000', async () => {
    const files = Array.from({ length: 1500 }, (_, i) => ({
      Key: `f-${i}`,
      LastModified: daysAgo(60),
    }));
    const f = fakeClient([files.slice(0, 1000), files.slice(1000)]);
    expect(await cleanupBucketByAge('raw-images', 30 * DAY, f.client)).toMatchObject({
      scanned: 1500,
      deleted: 1500,
    });
    expect(f.listCalls()).toBe(2);
    expect(f.batches).toEqual([1000, 500]);
  });
});
