import { MAX_IMAGE_BYTES, MAX_STORY_VIDEO_BYTES } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import { followerShare, messagesLeft, storyFileKind, toFollowerPushInput } from './stories';

describe('storyFileKind', () => {
  it('takes photos and MP4 videos within their size limits', () => {
    expect(storyFileKind({ type: 'image/jpeg', size: 10 })).toEqual({ kind: 'image' });
    expect(storyFileKind({ type: 'video/mp4', size: MAX_STORY_VIDEO_BYTES })).toEqual({
      kind: 'video',
    });
    expect(storyFileKind({ type: 'image/png', size: MAX_IMAGE_BYTES + 1 })).toEqual({
      problem: 'tooLarge',
      maxBytes: MAX_IMAGE_BYTES,
    });
    expect(storyFileKind({ type: 'video/mp4', size: MAX_STORY_VIDEO_BYTES + 1 })).toMatchObject({
      problem: 'tooLarge',
    });
    expect(storyFileKind({ type: 'video/quicktime', size: 10 })).toEqual({ problem: 'type' });
    expect(storyFileKind({ type: 'image/gif', size: 10 })).toEqual({ problem: 'type' });
  });
});

describe('followerShare', () => {
  it('is the rounded share of viewers who follow, null with no views', () => {
    expect(followerShare({ viewCount: 0, followerViewCount: 0 })).toBeNull();
    expect(followerShare({ viewCount: 3, followerViewCount: 2 })).toBe(67);
  });
});

describe('messagesLeft', () => {
  it('never goes below zero', () => {
    const q = { followerCount: 5, perDay: 1, nextAt: null };
    expect(messagesLeft({ ...q, sentToday: 0 })).toBe(1);
    expect(messagesLeft({ ...q, perDay: 0, sentToday: 1 })).toBe(0);
  });
});

describe('toFollowerPushInput', () => {
  it('trims and checks both fields', () => {
    expect(toFollowerPushInput({ title: ' Hi ', body: ' Sale today ' })).toEqual({
      input: { title: 'Hi', body: 'Sale today' },
    });
    expect(toFollowerPushInput({ title: '  ', body: 'x' })).toEqual({ problem: 'title' });
    expect(toFollowerPushInput({ title: 'x'.repeat(61), body: 'x' })).toEqual({
      problem: 'title',
    });
    expect(toFollowerPushInput({ title: 'x', body: '' })).toEqual({ problem: 'body' });
  });
});
