"""Genera audios DE PRUEBA (música sintetizada + narración con voz sintética).
Reemplazar luego por la voz grabada y la música real (Audacity) con el mismo nombre de archivo.
Uso: python3 tools/generar_audio.py   (requiere numpy, ffmpeg y espeak-ng)"""
import numpy as np, subprocess, wave, os, sys
sys.path.insert(0, os.path.dirname(__file__))
SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'audio')
TMP = os.environ.get('TMPDIR_RV', '/tmp')
rng = np.random.default_rng(7)

def pluck(freq, dur, decay=0.996):
    n = int(SR * dur); p = int(SR / freq)
    buf = rng.uniform(-1, 1, p); out = np.zeros(n)
    for i in range(n):
        out[i] = buf[i % p]
        buf[i % p] = decay * 0.5 * (buf[i % p] + buf[(i + 1) % p])
    return out

def violin(freq, dur):
    t = np.arange(int(SR * dur)) / SR
    vib = 1 + 0.006 * np.sin(2 * np.pi * 5.5 * t)
    ph = 2 * np.pi * freq * np.cumsum(vib) / SR
    s = sum(np.sin(k * ph) / k for k in range(1, 9))
    env = np.minimum(1, t / 0.08) * np.minimum(1, (dur - t) / 0.1)
    return 0.35 * s * env

def shaker(dur):
    n = int(SR * dur); env = np.exp(-np.arange(n) / (SR * 0.03))
    return rng.uniform(-1, 1, n) * env * 0.25

def drum(dur):
    t = np.arange(int(SR * dur)) / SR
    return 0.8 * np.sin(2 * np.pi * 70 * t * np.exp(-t * 6)) * np.exp(-t * 9)

N = {'A3':220,'C4':261.6,'D4':293.7,'E4':329.6,'G4':392,'A4':440,'C5':523.3,'D5':587.3,'E5':659.3,'G5':784,'A2':110,'E3':164.8,'G3':196,'D3':146.8,'C3':130.8}

def track(melody, beat, total, inst):
    out = np.zeros(int(SR * total) + SR); t = 0.0
    while t < total:
        for note, b in melody:
            if t >= total: break
            s = int(t * SR); snd = inst(N[note], b * beat * 1.6)
            out[s:s + len(snd)] += snd[:len(out) - s]; t += b * beat
    return out[:int(SR * total)]

def place(out, snd, t):
    s = int(t * SR); e = min(len(out), s + len(snd)); out[s:e] += snd[:e - s]

def musica(escena, total):
    beat = 0.33  # ritmo de huayno (largo-corto-corto)
    if escena == 'nac':
        mel = [('E4',1),('G4',.5),('A4',.5),('A4',1),('G4',.5),('E4',.5),('D4',1),('E4',.5),('G4',.5),('E4',2),
               ('A4',1),('C5',.5),('D5',.5),('C5',1),('A4',.5),('G4',.5),('E4',1),('D4',.5),('C4',.5),('A3',2)]
        out = 0.55 * track(mel, beat, total, lambda f, d: pluck(f, min(d, 1.2)))
        bass = [('A2',2),('E3',2),('C3',2),('G3',2)]
        out += 0.5 * track(bass, beat, total, lambda f, d: pluck(f, min(d, 1.5), 0.998))
        t = 0
        while t < total: place(out, shaker(0.2), t); place(out, shaker(0.12) * .6, t + beat); t += beat * 2
    else:
        mel = [('A4',.5),('C5',.5),('E5',1),('D5',.5),('C5',.5),('A4',1),('G4',.5),('A4',.5),('C5',1),('A4',2),
               ('E5',.5),('G5',.5),('E5',1),('D5',.5),('C5',.5),('D5',1),('C5',.5),('A4',.5),('G4',1),('A4',2)]
        out = 0.5 * track(mel, beat * .9, total, violin)
        arp = [('A2',.5),('E3',.5),('A3',.5),('C4',.5),('G3',.5),('D3',.5),('G3',.5),('D4',.5)]
        out += 0.45 * track(arp, beat * .9, total, lambda f, d: pluck(f, 0.9, 0.997))
        t = 0
        while t < total:  # tijeras de acero: "clic" metálico
            n = int(SR * .05); clk = np.sin(2*np.pi*3200*np.arange(n)/SR) * np.exp(-np.arange(n)/(SR*.008)) * .35
            place(out, clk, t); place(out, clk, t + beat * .45); place(out, drum(.25) * .5, t); t += beat * 1.8
    fade = np.minimum(1, np.minimum(np.arange(len(out)) / (SR * 1.5), (len(out) - np.arange(len(out))) / (SR * 3)))
    out *= fade
    return out / (np.abs(out).max() + 1e-9) * 0.9

def leer_wav(p):
    with wave.open(p) as w:
        d = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float) / 32768
        return d, w.getframerate()

if __name__ == '__main__':
    from_js = open(os.path.join(os.path.dirname(__file__), '..', 'src', 'escenas.js'), encoding='utf-8').read()
    import re
    textos = dict(zip(re.findall(r"id: '(\w+)'", from_js), [re.sub(r"'\s*\+\s*'", '', t) for t in re.findall(r"narracion:\s*\n?\s*('(?:[^']|'\s*\+\s*')*')", from_js)]))
    for esc, txt in textos.items():
        txt = txt.strip("'")
        vpath = os.path.join(TMP, f'voz_{esc}.wav')
        subprocess.run(['espeak-ng', '-v', 'es-419', '-s', '138', '-p', '45', '-w', vpath, txt], check=True)
        voz, sr = leer_wav(vpath)
        voz = np.interp(np.arange(0, len(voz), sr / SR), np.arange(len(voz)), voz)  # remuestrear a 44.1 kHz
        inicio = 2.5; total = inicio + len(voz) / SR + 3.5
        mus = musica(esc, total)
        mezcla = mus * 0.30
        s = int(inicio * SR); mezcla[s:s + len(voz)] += voz * 0.95
        mezcla = np.clip(mezcla / max(1, np.abs(mezcla).max()), -1, 1)
        wpath = os.path.join(TMP, f'{esc}.wav')
        with wave.open(wpath, 'w') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((mezcla * 32000).astype(np.int16).tobytes())
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wpath, '-b:a', '96k', os.path.join(OUT, f'{esc}.mp3')], check=True)
        print(esc, f'{total:.1f} s')
