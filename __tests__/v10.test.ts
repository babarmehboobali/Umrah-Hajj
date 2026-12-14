import { pcm16PeakLevel, resamplePcm16 } from '../src/engines/AudioVoiceEngine';
import * as fs from 'fs';
import * as path from 'path';

function pcm(samples: number[]): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const dv = new DataView(out.buffer);
  samples.forEach((s, i) => dv.setInt16(i * 2, s, true));
  return out;
}

describe('v10 voice helpers', () => {
  it('detects silence vs speech', () => {
    expect(pcm16PeakLevel(pcm(new Array(1600).fill(0)))).toBeLessThan(0.01);
    expect(pcm16PeakLevel(pcm([0, 16000, -16000, 0]))).toBeGreaterThan(0.4);
  });
  it('resamples 48 kHz to 16 kHz (3:1)', () => {
    const src = pcm(new Array(4800).fill(1000));
    const out = resamplePcm16(src, 48000, 16000);
    expect(out.length / 2).toBeCloseTo(1600, -1);
  });
  it('is a no-op at 16 kHz', () => {
    const src = pcm([1, 2, 3, 4]);
    expect(resamplePcm16(src, 16000, 16000).length).toBe(src.length);
  });
});

describe('v10 config guards (camera + mic were stripped from the v9 APK)', () => {
  const cfg = fs.readFileSync(path.join(__dirname, '..', 'app.config.ts'), 'utf8');
  it('never passes false for camera/microphone permission to Expo plugins', () => {
    expect(cfg).not.toMatch(/cameraPermission:\s*false/);
    expect(cfg).not.toMatch(/microphonePermission:\s*false/);
  });
  it('requests CAMERA and RECORD_AUDIO and does not block them', () => {
    expect(cfg).toContain("'android.permission.CAMERA'");
    expect(cfg).toContain("'android.permission.RECORD_AUDIO'");
    const blocked = cfg.split('blockedPermissions')[1]?.split(']')[0] ?? '';
    expect(blocked).not.toContain('CAMERA');
    expect(blocked).not.toContain('RECORD_AUDIO');
    expect(blocked).toContain('ACTIVITY_RECOGNITION');
  });
  it("uses the confirmed app name and version 11.9.2 (build 30)", () => {
    expect(cfg).toContain("name: 'Hajj & Umrah Offline Chat'");
    expect(cfg).toContain("const BUILD = 30;");
    expect(cfg).toContain("const VERSION = '11.9.2';");
  });

  it('does not import Pedometer or call activity-recognition APIs', () => {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const roots = ['app', 'src', 'plugins'].map((d) => path.join(__dirname, '..', d));
    const files: string[] = [];
    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const pth = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(pth);
        else if (/\.(ts|tsx|js|jsx)$/.test(ent.name)) files.push(pth);
      }
    };
    roots.forEach(walk);
    const hits: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      if (/\bPedometer\b/.test(src) || /watchStepCount/.test(src)) {
        hits.push(path.relative(path.join(__dirname, '..'), f));
      }
    }
    expect(hits).toEqual([]);
  });
});
