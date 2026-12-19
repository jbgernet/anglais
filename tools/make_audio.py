#!/usr/bin/env python3
"""Enregistre les phrases de l'app avec une voix réaliste (Google Cloud Text-to-Speech).

Usage :
  python3 tools/make_audio.py           # crée les mp3 manquants, supprime les inutiles, écrit audio/index.json
  python3 tools/make_audio.py --dry-run # compte seulement ce qu'il faudrait enregistrer
  python3 tools/make_audio.py --voices  # liste les voix en-US disponibles

À lancer après chaque ajout de séance (ou changement de data/fluency.json), avant le commit.
Clé : variable GOOGLE_TTS_API_KEY (ou en-tête X-Goog-Api-Key ajouté par le proxy).
Quota gratuit Google (voix Chirp 3 HD) : 1 million de caractères par mois. Seuls les textes
nouveaux sont envoyés : une séance de cours coûte quelques milliers de caractères.
Changer une voix (VOICES ci-dessous) réenregistre tout ce qu'elle dit (environ 60 000 caractères pour A).

Deux voix : A (féminine) dit tout, sauf les répliques du second personnage des dialogues (B, masculine).
Chaque fichier s'appelle audio/<id>.mp3, id = FNV-1a 32 bits du texte prononcé, précédé de « [B] »
pour la voix B (même calcul que audioId() dans js/speech.js). Les textes sont ceux que l'app passe à speak().
"""
import base64, io, json, os, re, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDIO = ROOT / 'audio'
VOICES = {
    'A': os.environ.get('EN_TTS_VOICE', 'en-US-Chirp3-HD-Aoede'),     # féminine, anglais américain
    'B': os.environ.get('EN_TTS_VOICE_B', 'en-US-Chirp3-HD-Charon'),  # masculine, second rôle des dialogues
}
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


def key(text, who='A'):
    return fnv(text if who == 'A' else '[' + who + '] ' + text)


def spoken():
    """(texte, voix) de tout ce que l'app peut prononcer."""
    out, dia = [TEST], []
    for f in load('data/lessons/index.json')['lessons']:
        L = load('data/lessons/' + f)
        for e in L['entries']:
            out.append(e['t'])
            out.extend(e.get('x', []))
        out.extend(s['q'] for s in L.get('speaking', []))
        for line in (L.get('dialogue') or {}).get('lines', []):
            dia.append((line['text'], line['who'].upper()))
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
    pairs = {(clean(t), 'A') for t in out} | {(clean(t), w) for t, w in dia}
    return sorted(p for p in pairs if p[0])


def call(path, body=None):
    headers = {'Content-Type': 'application/json'}
    k = os.environ.get('GOOGLE_TTS_API_KEY')
    if k:
        headers['X-Goog-Api-Key'] = k
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body else None, headers=headers)
    for attempt in range(12):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:500]
            if e.code == 429 and attempt < 11:  # limite de requêtes par minute : on attend
                time.sleep(10)
                continue
            raise SystemExit('Erreur Google %s : %s' % (e.code, msg))


def record(i, text, who):
    voice = VOICES[who]
    for _ in range(5):
        r = call('text:synthesize', {
            'input': {'text': text},
            'voice': {'languageCode': '-'.join(voice.split('-')[:2]), 'name': voice},
            'audioConfig': {'audioEncoding': 'MP3', 'sampleRateHertz': 24000},
        })
        mp3 = base64.b64decode(r['audioContent'])
        if len(mp3) >= MIN_BYTES:
            break
    else:
        print('Attention : enregistrement suspect (trop court) pour %r' % text)
    (AUDIO / (i + '.mp3')).write_bytes(mp3)


def write_index(ids):
    with io.open(AUDIO / 'index.json', 'w', encoding='utf-8') as f:
        json.dump({'voice': VOICES['A'], 'voiceB': VOICES['B'], 'ids': sorted(ids)}, f, separators=(',', ':'))
        f.write('\n')


def main():
    if '--voices' in sys.argv:
        for v in call('voices?languageCode=en-US')['voices']:
            print(v['name'], v['ssmlGender'])
        return
    dry = '--dry-run' in sys.argv
    ids = {}
    for t, w in spoken():
        i = key(t, w)
        if i in ids and ids[i] != (t, w):
            sys.exit('Collision FNV : %r / %r' % (ids[i], (t, w)))
        ids[i] = (t, w)
    AUDIO.mkdir(exist_ok=True)
    try:
        old = load('audio/index.json')
    except Exception:
        old = {}
    # Une voix a changé : on efface d'abord ce qu'elle disait, pour pouvoir reprendre
    # sans mélanger les voix si le script est interrompu.
    changed = {w for w, k in (('A', 'voice'), ('B', 'voiceB')) if old.get(k, VOICES[w]) != VOICES[w]}
    have = {f.stem for f in AUDIO.glob('*.mp3') if f.stat().st_size >= MIN_BYTES}
    stale = {i for i in have if i in ids and ids[i][1] in changed}
    have -= stale
    if changed and not dry:
        for i in stale:
            (AUDIO / (i + '.mp3')).unlink()
        write_index([])
    todo = sorted(i for i in ids if i not in have)
    print('%d textes, %d à enregistrer (%d caractères), voix %s / %s' % (
        len(ids), len(todo), sum(len(ids[i][0]) for i in todo), VOICES['A'], VOICES['B']))
    if dry:
        return
    done = 0
    with ThreadPoolExecutor(3) as ex:
        for _ in ex.map(lambda i: record(i, *ids[i]), todo):
            done += 1
            if done % 100 == 0:
                print(done, '/', len(todo), flush=True)
    for f in AUDIO.glob('*.mp3'):
        if f.stem not in ids:
            f.unlink()
    write_index(ids)
    print('ok')


if __name__ == '__main__':
    main()
