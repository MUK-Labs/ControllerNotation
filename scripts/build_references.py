"""Regenerate the static reading list and UTF-8 BibTeX from docs/references.json."""
import json
import re
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GROUPS = {
    'controllers': ('Controllers & digital instruments', 'Concrete notation for faders, touch surfaces, motion sensors and laptop ensembles. The AirSticks study is included as a descriptive counterpoint.'),
    'actions': ('Actions & live electronics', 'Physical actions, triggers, electronic parts, and the relationship between the score and the performance setup.'),
    'screens': ('Screen & interactive scores', 'Animated displays and their implications for timing, coordination and reading during performance.'),
    'foundations': ('Foundations & context', 'Terminology, sound-oriented representations and the different purposes a score can serve.'),
}
START = '<!-- REFERENCES -->'
END = '<!-- END REFERENCES -->'


def tex(value):
    return str(value).replace('\\', r'\textbackslash{}').replace('&', r'\&').replace('%', r'\%').replace('#', r'\#').replace('_', r'\_')


def build():
    data = json.loads((ROOT / 'docs/references.json').read_text())
    entries = data['references']
    assert len({entry['id'] for entry in entries}) == len(entries), 'Duplicate reference IDs'
    html = []
    bib = ['% ControllerNotation: selected scholarly references', f"% Checked {data['updated']}. UTF-8; metadata notes retained.", '']
    for category, (title, intro) in GROUPS.items():
        html.append(f'<section class="reference-group" id="{category}" data-group="{category}"><h2>{escape(title)}</h2><p>{escape(intro)}</p>')
        for entry in (e for e in entries if e['category'] == category):
            eid = entry['id']
            assert re.fullmatch(r'[a-z0-9-]+', eid), eid
            html.append(f'<article class="reference" id="{eid}" data-category="{category}" data-tags="{escape(" ".join(entry.get("tags", [])), quote=True)}">')
            html.append(f'<p class="reference-meta">{entry["year"]} · {escape(entry["type"])}</p>')
            html.append(f'<h3>{escape(entry["title"])}</h3>')
            html.append(f'<p class="citation">{escape(entry["citation"])}</p>')
            html.append(f'<p class="annotation">{escape(entry["annotation"])}</p>')
            html.append(f'<p class="relevance"><strong>For controller notation:</strong> {escape(entry["relevance"])}</p>')
            links = []
            urls = set()
            for label, url in [('DOI / publication', 'https://doi.org/' + entry['doi'] if entry.get('doi') else None), ('Source record', entry.get('url')), ('Full text (PDF)', entry.get('pdf'))]:
                if url and url not in urls:
                    assert url.startswith('https://'), url
                    urls.add(url)
                    links.append(f'<a href="{escape(url, quote=True)}">{label}</a>')
            links.append(f'<a href="#{eid}" aria-label="Permanent link to {escape(entry["title"], quote=True)}">Permalink</a>')
            html.append('<p class="reference-links">' + ''.join(links) + '</p>')
            if entry.get('note'):
                html.append(f'<p class="reference-note small muted">{escape(entry["note"])}</p>')
            html.append('</article>')
            kind = {'Conference paper': 'inproceedings', 'Book chapter': 'incollection'}.get(entry['type'], 'article')
            fields = {'author': ' and '.join(entry['authors']), 'title': '{' + tex(entry['title']) + '}', 'year': entry['year']}
            fields['journal' if kind == 'article' else 'booktitle'] = tex(entry['venue'])
            for key in ['volume', 'number', 'pages', 'publisher', 'note']:
                if entry.get(key): fields[key] = tex(entry[key]).replace('–', '--') if key == 'pages' else tex(entry[key])
            if entry.get('editors'): fields['editor'] = ' and '.join(entry['editors'])
            if entry.get('doi'): fields['doi'] = entry['doi']
            fields['url'] = entry.get('url') or entry['pdf']
            fields['urldate'] = data['updated']
            bib.append('@' + kind + '{' + eid + ',\n' + ',\n'.join(f'  {k} = {{{v}}}' for k, v in fields.items()) + '\n}\n')
        html.append('</section>')
    path = ROOT / 'web/references.html'
    page = path.read_text()
    if END not in page:
        page = page.replace(START, START + '\n' + END)
    before, remaining = page.split(START, 1)
    _, after = remaining.split(END, 1)
    path.write_text(before + START + '\n' + '\n'.join(html) + '\n' + END + after)
    (ROOT / 'web/references.bib').write_text('\n'.join(bib))
    print(f'Generated {len(entries)} references and BibTeX entries.')


if __name__ == '__main__':
    build()
