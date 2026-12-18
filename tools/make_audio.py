#!/usr/bin/env python3
"""Enregistre les phrases de l'app avec une voix réaliste (Google Cloud Text-to-Speech).

Usage :
  python3 tools/make_audio.py           # crée les mp3 manquants, supprime les inutiles, écrit audio/index.json
  python3 tools/make_audio.py --dry-run # compte seulement ce qu'il faudrait enregistrer
  python3 tools/make_audio.py --voices  # liste les voix en-GB disponibles

À lancer après chaque ajout de séance (ou changement de data/fluency.json), avant le commit.
Clé : variable GOOGLE_TTS_API_KEY (ou en-tête X-Goog-Api-Key ajouté par le proxy).
Quota gratuit Google (voix Chirp 3 HD) : 1 million de caractères par mois. Seuls les textes
nouveaux sont envoyés : une séance de cours coûte quelques milliers de caractères.

Chaque fichier s'appelle audio/<id>.mp3, id = FNV-1a 32 bits du texte prononcé
(même calcul que audioId() dans js/speech.js). Les textes sont ceux que l'app passe à speak().
"""
import base64, io, json, os, re, sys, urllib.error, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDIO = ROOT / 'audio'
VOICE = os.environ.get('EN_TTS_VOICE', 'en-GB-Chirp3-HD-Charon')
MIN_BYTES = 2000
API = 'https://texttospeech.googleapis.com/v1/'
TEST = 'Having said that, I tend to think it is worth trying.'  # bouton « Tester la voix »


def load(p):
    with io.open(ROOT / p, encoding='utf-8') as f:
        return json.load(f)


def clean(t):
    """Même transformation que spoken() dans js/speech.js."""
    return re.sub(r'\[\[|\]\]', '', t).replace('…', ', ').strip()


def fnv(t):
    h = 0x811c9dc5
    b = t.encode('utf-16-le')
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8)
        h = (h * 0x01000193) & 0xffffffff
    return '%08x' % h


def texts():
    out = [TEST]
    for f in load('data/lessons/index.json')['lessons']:
        L = load('data/lessons/' + f)
        for e in L['entries']:
            out.append(e['t'])
            out.extend(e.get('x', []))
        out.extend(s['q'] for s in L.get('speaking', []))
    F = load('data/fluency.json')
    for g in F['groups']:
        for i in g['items']:
            out.append(i['t'])
            out.extend(i.get('x', []))
    out.extend(t['after'] for t in F.get('tips', []))
    out.extend(p['right'].split(' / ')[0] for p in F.get('pitfalls', []))
    for p in F.get('prompts', []):
        out.append(p['q'])
        if p.get('model'):
            out.append(p['model'])
    return sorted({clean(t) for t in out if clean(t)})


def call(path, body=None):
    headers = {'Content-Type': 'application/json'}
    key = os.environ.get('GOOGLE_TTS_API_KEY')
    if key:
        headers['X-Goog-Api-Key'] = key
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body else None, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit('Erreur Google %s : %s' % (e.code, e.read().decode()[:500]))


def main():
    if '--voices' in sys.argv:
        for v in call('voices?languageCode=en-GB')['voices']:
            print(v['name'], v['ssmlGender'])
        return
    ids = {}
    for t in texts():
        i = fnv(t)
        if i in ids and ids[i] != t:
            sys.exit('Collision FNV : %r / %r' % (ids[i], t))
        ids[i] = t
    AUDIO.mkdir(exist_ok=True)
    # Un mp3 de moins de 2 Ko est un enregistrement raté (silence) : on le refait.
    have = {f.stem for f in AUDIO.glob('*.mp3') if f.stat().st_size >= MIN_BYTES}
    todo = sorted(i for i in ids if i not in have)
    print('%d textes, %d à enregistrer (%d caractères), voix %s' % (len(ids), len(todo), sum(len(ids[i]) for i in todo), VOICE))
    if '--dry-run' in sys.argv:
        return
    for n, i in enumerate(todo, 1):
        for _ in range(5):
            r = call('text:synthesize', {
                'input': {'text': ids[i]},
                'voice': {'languageCode': 'en-GB', 'name': VOICE},
                'audioConfig': {'audioEncoding': 'MP3', 'sampleRateHertz': 24000},
            })
            mp3 = base64.b64decode(r['audioContent'])
            if len(mp3) >= MIN_BYTES:
                break
        else:
            print('Attention : enregistrement suspect (trop court) pour %r' % ids[i])
        (AUDIO / (i + '.mp3')).write_bytes(mp3)
        if n % 25 == 0:
            print(n, '/', len(todo))
    for f in AUDIO.glob('*.mp3'):
        if f.stem not in ids:
            f.unlink()
    with io.open(AUDIO / 'index.json', 'w', encoding='utf-8') as f:
        json.dump({'voice': VOICE, 'ids': sorted(ids)}, f, separators=(',', ':'))
        f.write('\n')
    print('ok')


if __name__ == '__main__':
    main()
