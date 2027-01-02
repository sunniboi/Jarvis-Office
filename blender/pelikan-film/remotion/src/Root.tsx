import React from 'react';
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/400.css';
import {AbsoluteFill, Composition, Html5Audio, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';

const SZENE = 960, ABSPANN = 72;
const schrift: React.CSSProperties = {fontFamily: 'Fredoka', fontWeight: 600, color: '#fff8ea'};

// Titel: Buchstaben huepfen nacheinander herein
const Titel: React.FC = () => {
  const f = useCurrentFrame(), {fps} = useVideoConfig();
  const weg = interpolate(f, [62, 74], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return <AbsoluteFill style={{justifyContent: 'flex-start', alignItems: 'center', paddingTop: 110, opacity: weg}}>
    <div style={{...schrift, fontSize: 190, lineHeight: 1, display: 'flex', textShadow: '0 8px 0 #1f4f9c, 0 14px 30px rgba(10,30,60,.45)'}}>
      {[...'Fischdieb!'].map((b, i) => {
        const s = spring({frame: f - 8 - i * 2, fps, config: {damping: 9, stiffness: 150}});
        return <span key={i} style={{transform: `translateY(${(1 - s) * -260}px) rotate(${(1 - s) * 25}deg)`, opacity: Math.min(1, s * 2)}}>{b}</span>;
      })}
    </div>
  </AbsoluteFill>;
};

// Kreisblende auf den Radler, danach Abspann
const Ende: React.FC<{musik: string}> = ({musik}) => {
  const f = useCurrentFrame(), {fps} = useVideoConfig();
  const r = interpolate(f, [0, 20], [1150, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: (x) => x * x * (3 - 2 * x)});
  const s = spring({frame: f - 20, fps, config: {damping: 10, stiffness: 140}});
  const k = interpolate(f, [28, 40], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return <AbsoluteFill>
    <AbsoluteFill style={{background: `radial-gradient(circle at 52% 52%, transparent ${r}px, #12305f ${r + 2}px)`}} />
    <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', textAlign: 'center'}}>
      <div style={{...schrift, fontSize: 210, transform: `scale(${s})`}}>Ende</div>
      <div style={{...schrift, fontWeight: 400, fontSize: 34, lineHeight: 1.5, opacity: k, marginTop: 30, whiteSpace: 'pre-line'}}>{musik}</div>
    </AbsoluteFill>
  </AbsoluteFill>;
};

const Film: React.FC = () => <AbsoluteFill style={{backgroundColor: '#12305f'}}>
  <Sequence durationInFrames={SZENE}><OffthreadVideo src={staticFile('szene.mp4')} muted /></Sequence>
  <Sequence from={6} durationInFrames={78}><Titel /></Sequence>
  <Sequence from={SZENE - 22}><Ende musik={'Musik: „Meatball Parade“ und „Carefree“, Kevin MacLeod (incompetech.com)\nLizenz: Creative Commons Namensnennung 4.0 (creativecommons.org/licenses/by/4.0), gekürzt\nHimmel und Oberflächen: Poly Haven (CC0)  ·  Geräusche: Freesound (CC0)'} /></Sequence>
  <Html5Audio src={staticFile('ton.wav')} />
</AbsoluteFill>;

export const Root: React.FC = () => <Composition id="Fischdieb" component={Film} width={1920} height={1080} fps={24} durationInFrames={SZENE + ABSPANN} />;
