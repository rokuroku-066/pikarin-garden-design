// 観察に必要になった音だけを読み込む。再生位置は庭の tick とは独立。
export function createPlayer(onError) {
  const tracks = new Map();
  let context, suspendTimer;
  let playing = false;

  function playTrack(track) {
    if (!track.gain) {
      if (!track.buffer || !track.level) return;
      const source = context.createBufferSource();
      source.buffer = track.buffer;
      source.loop = true;
      const gain = context.createGain();
      track.gain = gain.gain;
      track.gain.value = 0;
      source.connect(gain).connect(context.destination);
      source.start();
    }
    track.gain.setTargetAtTime(track.level, context.currentTime, .55);
  }

  async function load(name, track) {
    try {
      const response = await fetch('/assets/audio/' + name + '.ogg');
      if (!response.ok) throw new Error(name + ' ' + response.status);
      track.buffer = await context.decodeAudioData(await response.arrayBuffer());
      // 読み込み中の消音・観察先の変更を反映した現在の音量を使う。
      playTrack(track);
    } catch (error) {
      if (!track.level) return tracks.delete(name);
      track.failed = true;
      onError(error);
    }
  }

  function update(levels) {
    try {
      if (!playing) {
        clearTimeout(suspendTimer);
        playing = true;
        context ??= new AudioContext();
        context.resume().catch(onError);
      }
      if (!context) return;
      for (const [name, level] of Object.entries(levels)) {
        const track = tracks.get(name);
        if (track) {
          if (track.level === level) continue;
          track.level = level;
          playTrack(track);
        } else if (level > 0) {
          const next = { level };
          tracks.set(name, next);
          load(name, next);
        }
      }
    } catch (error) {
      onError(error);
    }
  }

  function stop() {
    if (!playing) return;
    playing = false;
    if (!context) return;
    for (const [name, track] of tracks) {
      track.level = 0;
      track.gain?.setTargetAtTime(0, context.currentTime, .012);
      if (track.failed) tracks.delete(name);
    }
    // パチッと切れないように音を落としてから、全ループをまとめて休止する。
    suspendTimer = setTimeout(() => context.suspend().catch(onError), 160);
  }

  return { update, stop };
}
