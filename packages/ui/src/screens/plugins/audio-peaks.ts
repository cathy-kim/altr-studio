export function audioPeaks(buffer: Pick<AudioBuffer, 'length' | 'numberOfChannels' | 'getChannelData'>, width = 120) {
  const count = Math.min(buffer.length, width);
  const peaks = Array<number>(count).fill(0);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let bin = 0; bin < count; bin++) {
      const start = Math.floor(bin * channel.length / count);
      const end = Math.floor((bin + 1) * channel.length / count);
      let max = peaks[bin]!;
      for (let i = start; i < end; i++) max = Math.max(max, Math.abs(channel[i]!));
      peaks[bin] = max;
    }
  }
  return peaks;
}

let previousDecode: Promise<void> = Promise.resolve();
export function readPeaks(load: () => Promise<ArrayBuffer>, signal: AbortSignal) {
  const task = previousDecode.then(async () => {
    signal.throwIfAborted();
    const bytes = await load();
    signal.throwIfAborted();
    const decoder = new OfflineAudioContext(1, 1, 8000);
    return audioPeaks(await decoder.decodeAudioData(bytes));
  });
  previousDecode = task.then(() => {}, () => {});
  return task;
}
