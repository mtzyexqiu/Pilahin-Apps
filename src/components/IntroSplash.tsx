import React, { useEffect } from 'react';

interface IntroSplashProps {
  onFinish: () => void;
}

const LETTERS = ['P', 'i', 'l', 'a', 'h', 'i', 'n'];
// kemiringan tiap huruf saat jatuh ke dalam dus
const TILTS = [-18, 14, -10, 22, -14, 16, -8];
const TOTAL_MS = 4250;

/**
 * Dus dipecah jadi 2 lapis supaya huruf PASTI tertutup dinding depan:
 *  - back  : dasar, dinding belakang & kiri, katup kiri/kanan/belakang (di bawah huruf)
 *  - front : dinding depan & kanan, katup depan, lakban (di atas huruf)
 */
const BoxLayer: React.FC<{ side: 'back' | 'front' }> = ({ side }) => (
  <div className="pilahin-intro-scene">
    <div className="pilahin-intro-rig">
      <div className="pilahin-intro-box">
        {side === 'back' ? (
          <>
            <div className="pilahin-intro-face pilahin-intro-bottom" />
            <div className="pilahin-intro-face pilahin-intro-back" />
            <div className="pilahin-intro-face pilahin-intro-left" />
            <div className="pilahin-intro-face pilahin-intro-flap pilahin-intro-flap-left" />
            <div className="pilahin-intro-face pilahin-intro-flap pilahin-intro-flap-right" />
            <div className="pilahin-intro-face pilahin-intro-flap pilahin-intro-flap-back" />
          </>
        ) : (
          <>
            <div className="pilahin-intro-face pilahin-intro-front" />
            <div className="pilahin-intro-face pilahin-intro-right">
              <span className="pilahin-intro-tape-side" />
            </div>
            <div className="pilahin-intro-face pilahin-intro-flap pilahin-intro-flap-front" />
            <span className="pilahin-intro-tape-top" />
          </>
        )}
      </div>
    </div>
  </div>
);

const IntroSplash: React.FC<IntroSplashProps> = ({ onFinish }) => {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onFinish();
    }, TOTAL_MS);

    return () => window.clearTimeout(timer);
  }, [onFinish]);

  return (
    <div className="pilahin-intro-screen" aria-label="Animasi pembuka Pilahin">
      <button type="button" className="pilahin-intro-skip" onClick={onFinish}>
        Lewati
      </button>

      <div className="pilahin-intro-mover">
        <div className="pilahin-intro-stage">
          <div className="pilahin-intro-shadow" />

          {/* Lapis 1: bagian belakang dus */}
          <BoxLayer side="back" />

          {/* Lapis 2: teks (naik, merenggang, lalu jatuh ke dalam dus) */}
          <div className="pilahin-intro-word-layer">
            <div className="pilahin-intro-word" aria-label="Pilahin">
              {LETTERS.map((char, idx) => (
                <span
                  key={idx}
                  className="pilahin-intro-letter"
                  style={
                    {
                      '--i': idx,
                      '--sx': `${(idx - 3) * 7}px`,
                      '--rot': `${TILTS[idx]}deg`,
                      '--drop-delay': `${(1.2 + idx * 0.08).toFixed(2)}s`,
                    } as React.CSSProperties
                  }
                >
                  <span className="pilahin-intro-glyph">{char}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Lapis 3: bagian depan dus (menutup huruf yang sudah masuk) */}
          <BoxLayer side="front" />
        </div>
      </div>
    </div>
  );
};

export default IntroSplash;