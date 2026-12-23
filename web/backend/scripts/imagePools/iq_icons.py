"""Flat vector icons for the Image Questions pool. Each draws in a 100x100 box; `c` is the main colour."""
DARK = '#3a2a1a'
OUT = 'stroke="#222" stroke-width="2.5" stroke-linejoin="round"'

def apple(c):
    return (f'<path d="M50 30 C35 18 12 26 14 50 C16 74 34 92 50 84 C66 92 84 74 86 50 C88 26 65 18 50 30 Z" fill="{c}" {OUT}/>'
            f'<path d="M50 30 C50 22 52 14 56 8" stroke="{DARK}" stroke-width="5" fill="none" stroke-linecap="round"/>'
            '<path d="M54 18 C62 6 76 8 80 12 C74 22 62 24 54 18 Z" fill="#3cae4a" stroke="#222" stroke-width="2"/>')

def balloon(c):
    return (f'<path d="M50 64 C52 74 46 82 50 98" stroke="#555" stroke-width="2" fill="none"/>'
            f'<ellipse cx="50" cy="36" rx="27" ry="32" fill="{c}" {OUT}/>'
            f'<path d="M45 66 L55 66 L50 60 Z" fill="{c}" {OUT}/>'
            '<ellipse cx="40" cy="24" rx="6" ry="10" fill="#fff" opacity="0.45"/>')

def star(c):
    return f'<path d="M50 6 L62 38 L96 38 L68 58 L79 92 L50 71 L21 92 L32 58 L4 38 L38 38 Z" fill="{c}" {OUT}/>'

def fish(c):
    return (f'<path d="M70 50 L96 28 L92 50 L96 72 Z" fill="{c}" {OUT}/>'
            f'<ellipse cx="44" cy="50" rx="36" ry="24" fill="{c}" {OUT}/>'
            '<circle cx="24" cy="44" r="5" fill="#fff" stroke="#222" stroke-width="2"/><circle cx="23" cy="44" r="2.5" fill="#222"/>'
            '<path d="M44 34 C50 44 50 56 44 66" stroke="#222" stroke-width="2" fill="none" opacity="0.6"/>')

def flower(c):
    center = '#f6c026' if c.lower() not in ('#fdd835',) else '#e07b00'
    petals = ''.join(f'<ellipse cx="50" cy="22" rx="11" ry="17" fill="{c}" {OUT} transform="rotate({a} 50 40)"/>' for a in range(0, 360, 60))
    return ('<path d="M50 52 L50 98" stroke="#2e8b3a" stroke-width="5"/>'
            '<path d="M50 80 C62 70 74 72 78 76 C70 86 58 86 50 80 Z" fill="#3cae4a" stroke="#222" stroke-width="2"/>'
            f'{petals}<circle cx="50" cy="40" r="10" fill="{center}" stroke="#222" stroke-width="2"/>')

def car(c):
    return (f'<path d="M8 66 L8 52 C8 48 12 46 16 45 L28 44 L38 28 C40 25 43 24 46 24 L66 24 C70 24 73 26 75 29 L84 44 C90 45 94 48 94 54 L94 66 Z" fill="{c}" {OUT}/>'
            '<path d="M42 30 L36 44 L56 44 L56 30 Z M61 30 L61 44 L78 44 L71 30 Z" fill="#bfe3f7" stroke="#222" stroke-width="2"/>'
            '<circle cx="28" cy="68" r="11" fill="#222"/><circle cx="28" cy="68" r="4" fill="#bbb"/>'
            '<circle cx="74" cy="68" r="11" fill="#222"/><circle cx="74" cy="68" r="4" fill="#bbb"/>')

def heart(c):
    return f'<path d="M50 90 C20 68 6 52 8 34 C10 18 30 10 42 20 C46 23 48 26 50 30 C52 26 54 23 58 20 C70 10 90 18 92 34 C94 52 80 68 50 90 Z" fill="{c}" {OUT}/>'

def mug(c):
    return (f'<path d="M70 38 C88 38 90 64 70 66" stroke="#222" stroke-width="11" fill="none"/>'
            f'<path d="M70 38 C88 38 90 64 70 66" stroke="{c}" stroke-width="6" fill="none"/>'
            f'<path d="M18 26 L74 26 L70 86 C70 90 66 92 62 92 L30 92 C26 92 22 90 22 86 Z" fill="{c}" {OUT}/>'
            '<ellipse cx="46" cy="27" rx="27" ry="5" fill="#6b4226" stroke="#222" stroke-width="2"/>')

def umbrella(c):
    return ('<path d="M50 50 L50 86 C50 96 36 96 36 86" stroke="#222" stroke-width="5" fill="none" stroke-linecap="round"/>'
            f'<path d="M6 50 C8 24 28 10 50 10 C72 10 92 24 94 50 C88 44 80 44 72 50 C66 44 58 44 50 50 C42 44 34 44 28 50 C20 44 12 44 6 50 Z" fill="{c}" {OUT}/>'
            '<path d="M50 10 L50 6" stroke="#222" stroke-width="4"/>')

def sailboat(c):
    return ('<path d="M50 12 L50 70" stroke="#5a3b1c" stroke-width="4"/>'
            f'<path d="M53 14 L86 64 L53 64 Z" fill="{c}" {OUT}/>'
            f'<path d="M47 24 L20 64 L47 64 Z" fill="{c}" {OUT}/>'
            '<path d="M10 70 L90 70 L78 88 L22 88 Z" fill="#8d5524" stroke="#222" stroke-width="2.5" stroke-linejoin="round"/>')

def kite(c):
    return ('<path d="M50 88 C40 92 46 98 38 100" stroke="#555" stroke-width="2" fill="none"/>'
            f'<path d="M50 4 L80 40 L50 88 L20 40 Z" fill="{c}" {OUT}/>'
            '<path d="M50 4 L50 88 M20 40 L80 40" stroke="#222" stroke-width="2"/>')

def gift(c):
    rib = '#ffffff'
    return (f'<rect x="12" y="38" width="76" height="54" rx="3" fill="{c}" {OUT}/>'
            f'<rect x="8" y="26" width="84" height="16" rx="3" fill="{c}" {OUT}/>'
            f'<rect x="44" y="26" width="12" height="66" fill="{rib}" stroke="#222" stroke-width="2"/>'
            '<path d="M50 26 C38 10 24 14 30 24 C34 28 44 27 50 26 C56 27 66 28 70 24 C76 14 62 10 50 26 Z" fill="#fff" stroke="#222" stroke-width="2"/>')

def ball(c):
    return (f'<circle cx="50" cy="50" r="40" fill="{c}" {OUT}/>'
            '<path d="M14 36 C36 46 64 46 86 36 M14 64 C36 54 64 54 86 64" stroke="#fff" stroke-width="6" fill="none"/>'
            '<circle cx="50" cy="50" r="40" fill="none" stroke="#222" stroke-width="2.5"/>')

ICONS = {'apple': apple, 'balloon': balloon, 'star': star, 'fish': fish, 'flower': flower, 'car': car, 'heart': heart,
         'mug': mug, 'umbrella': umbrella, 'sailboat': sailboat, 'kite': kite, 'gift box': gift, 'ball': ball}
PLURAL = {'gift box': 'gift boxes', 'fish': 'fish'}
def plural(name): return PLURAL.get(name, name + 's')
# The colour a player would guess without looking (never asked as "what colour is the ...?" when it is that colour).
INTRINSIC = {'apple': {'red', 'green'}, 'heart': {'red'}, 'star': {'yellow'}, 'flower': set(), 'fish': {'orange'}}
COLORS = {'red': '#e53935', 'blue': '#1e66f5', 'green': '#2e9e44', 'yellow': '#fdd835', 'orange': '#fb8c00',
          'purple': '#8e24aa', 'pink': '#f48fb1', 'brown': '#8d5524'}
