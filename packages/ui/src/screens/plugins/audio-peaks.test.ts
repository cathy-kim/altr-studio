import { expect, test } from 'vitest';
import { audioPeaks } from './audio-peaks.ts';

test('파형은 각 구간에서 좌우 채널의 실제 피크를 구한다', () => {
  const channels = [Float32Array.of(0, 0, 0.1, -0.2, 1, -1, 0, 0), Float32Array.of(0, 0, 0.4, 0.1, 0, 0, 0.3, -0.5)];
  const peaks = audioPeaks({ length: 8, numberOfChannels: 2, getChannelData: n => channels[n]! }, 4);
  expect(peaks).toHaveLength(4);
  for (const [i, expected] of [0, 0.4, 1, 0.5].entries()) expect(peaks[i]).toBeCloseTo(expected);
});
