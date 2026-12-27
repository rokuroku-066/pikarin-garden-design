// 観察に必要になった音だけを読み込む。再生位置は庭の tick とは独立。
export function createPlayer(onError) {
  const tracks = new Map();
  let context, suspendTimer, effect;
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
    const fade = track.name === 'fire' ? (track.level ? .24 : .06) : .55;
    track.gain.setTargetAtTime(track.level, context.currentTime, fade);
  }

  function stopEffect() {
    if (!effect) return;
    effect.gain.setTargetAtTime(0, context.currentTime, .012);
    effect.source.stop(context.currentTime + .08);
    effect = null;
  }

  function playEffect(buffer, cue, volume) {
    if (!cue) return;
    stopEffect();
    if (cue.stop || !buffer) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.value = volume * cue.gain;
    source.connect(gain).connect(context.destination);
    source.onended = () => {
      if (effect?.source === source) effect = null;
    };
    source.start(0, cue.offset, 1);
    effect = { source, gain: gain.gain };
  }

  async function load(name, track) {
    try {
      const response = await fetch('/assets/audio/' + name + '.ogg');
      if (!response.ok) throw new Error(name + ' ' + response.status);
      track.buffer = await context.decodeAudioData(await response.arrayBuffer());
      // 環境音だけ現在の音量で立ち上げる。読み込み前の動作は鳴らさない。
      if (track.loop) playTrack(track);
    } catch (error) {
      if (!track.level) return tracks.delete(name);
      track.failed = true;
      onError(error);
    }
  }

  function updateTrack(name, level, loop) {
    let track = tracks.get(name);
    if (!track && level > 0) {
      track = { name, level, loop };
      tracks.set(name, track);
      load(name, track);
    } else if (track && track.level !== level) {
      track.level = level;
      if (loop) playTrack(track);
    }
    return track;
  }

  function update(levels, cue, volume) {
    try {
      if (!playing) {
        clearTimeout(suspendTimer);
        playing = true;
        context ??= new AudioContext();
        context.resume().catch(onError);
      }
      if (!context) return;
      for (const [name, level] of Object.entries(levels)) updateTrack(name, level, true);
      const actions = updateTrack('actions', volume, false);
      playEffect(actions?.buffer, cue, volume);
    } catch (error) {
      onError(error);
    }
  }

  function stop() {
    if (!playing) return;
    playing = false;
    if (!context) return;
    stopEffect();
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
