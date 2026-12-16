/**
 * Zero-dependency Web Audio & HTMLAudioElement mock factories for `.github/validators/*.mjs`.
 */

export function createMockAudioClass(options = {}) {
  const { onPlay, onPause } = options;
  return class MockAudio {
    constructor(url) {
      this.src = url;
    }
    play() {
      if (typeof onPlay === "function") return onPlay(this);
      return Promise.resolve();
    }
    pause() {
      if (typeof onPause === "function") onPause(this);
    }
  };
}

export function createMockAudioContextClass(options = {}) {
  const { initialState, onResume, onOscillatorStart } = options;
  return class MockAudioContext {
    constructor() {
      if (initialState !== undefined) this.state = initialState;
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      if (typeof onResume === "function") onResume(this);
      if (this.state === "suspended") this.state = "running";
      return Promise.resolve();
    }
    createOscillator() {
      return {
        type: "sine",
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        start() {
          if (typeof onOscillatorStart === "function") onOscillatorStart();
        },
        stop() {}
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {}
        },
        connect() {}
      };
    }
  };
}
