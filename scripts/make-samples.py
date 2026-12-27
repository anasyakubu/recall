"""Builds the sample files in samples/. Needs: pip install reportlab pillow pillow-heif python-pptx python-docx"""
import hashlib, io, json, math, os, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader, simpleSplit
import pillow_heif

OUT = os.path.join(os.path.dirname(__file__), '..', 'samples')
random.seed(7)

CELL = [
  ('Cell structure', ['The cell membrane is a thin layer that controls what enters and leaves the cell.', 'The nucleus is the part of the cell that stores DNA and directs protein production.', 'Cytoplasm is the gel-like fluid that holds the organelles in place.', 'Plant cells also have a rigid cell wall made of cellulose.']),
  ('Mitochondria', ['Mitochondria are the organelles that release energy from glucose by aerobic respiration.', 'The inner membrane is folded into cristae, which increase the surface area for reactions.', 'Muscle cells contain many mitochondria because they use a lot of energy.']),
  ('Diffusion', ['Diffusion is the net movement of particles from a higher to a lower concentration.', 'It is a passive process, so it needs no energy from the cell.', 'A larger surface area and a steeper gradient both make diffusion faster.']),
  ('Osmosis', ['Osmosis is the net movement of water through a partially permeable membrane.', 'Water moves from a dilute solution to a more concentrated solution.', 'A plant cell placed in pure water becomes turgid because its wall stops it from bursting.']),
  ('Active transport', ['Active transport is the movement of particles against a concentration gradient using energy.', 'Root hair cells use active transport to take up mineral ions from soil.', 'The energy comes from respiration in the mitochondria.']),
  ('Cell division', ['Mitosis is a type of cell division that produces two identical daughter cells.', 'Before mitosis, the cell copies its DNA and makes more organelles.', 'Meiosis is the type of division that produces four different gametes.']),
]

def text_pdf(path):
    c = canvas.Canvas(path, pagesize=A4, invariant=1); w, h = A4
    c.setTitle('Cell biology notes')
    for i, (title, lines) in enumerate(CELL):
        c.setFont('Helvetica-Bold', 22); c.drawString(60, h - 80, title)
        c.setFont('Helvetica', 12); y = h - 120
        for s in lines:
            for part in simpleSplit(s, 'Helvetica', 12, w - 120):
                c.drawString(60, y, part); y -= 17
            y -= 12
        c.setFont('Helvetica', 9); c.drawCentredString(w / 2, 30, str(i + 1)); c.showPage()
    c.save()

def paper(size, lines, title, hand=False):
    img = Image.new('RGB', size, (250, 248, 240) if not hand else (243, 238, 226)); d = ImageDraw.Draw(img)
    base = '/usr/share/fonts/truetype/'
    f = lambda n, s: ImageFont.truetype(base + n, s)
    body = f('dejavu/DejaVuSans.ttf', 40) if not hand else f('dejavu/DejaVuSans.ttf', 46)
    if hand:
        for y in range(180, size[1], 84): d.line([(0, y), (size[0], y)], fill=(180, 200, 220), width=2)
        d.line([(120, 0), (120, size[1])], fill=(220, 140, 140), width=3)
    d.text((160, 100), title, font=f('dejavu/DejaVuSans-Bold.ttf', 64), fill=(30, 30, 60))
    y = 230 if not hand else 268
    for s in lines:
        words, line = s.split(), ''
        for w in words + [None]:
            t = (line + ' ' + (w or '')).strip()
            if w is None or d.textlength(t, font=body) > size[0] - 320:
                d.text((160 + (random.randint(-6, 6) if hand else 0), y), line if w is not None else t, font=body, fill=(35, 40, 90) if hand else (30, 30, 30))
                y += 84 if hand else 64; line = w or ''
            else: line = t
        y += 0 if hand else 34
    return img

SCAN = [
  ('The water cycle', ['Evaporation is the change of liquid water into vapour using energy from the sun.', 'Condensation is the change of water vapour into droplets that form clouds.', 'Precipitation is water that falls from clouds as rain, snow or hail.']),
  ('Rivers', ['Erosion is the wearing away of rock and soil by moving water.', 'Deposition is the dropping of material when a river loses energy.', 'A meander is a bend in a river that grows as the outer bank erodes.']),
  ('Flooding', ['A flood plain is the flat land beside a river that is covered when the river overflows.', 'Impermeable rock makes flooding more likely because water cannot soak in.', 'Levees are raised banks that keep a river inside its channel.']),
]
PHOTO = ('Supply and demand', ['Demand is the amount of a good that buyers want at each price.', 'Supply is the amount of a good that sellers offer at each price.', 'Equilibrium is the price at which supply and demand are equal.', 'A shortage is a situation in which demand is greater than supply.'])

def scanned_pdf(path):
    c = canvas.Canvas(path, pagesize=A4, invariant=1)
    for title, lines in SCAN:
        img = paper((1240, 1754), lines, title).rotate(random.uniform(-.7, .7), fillcolor=(235, 235, 235)).filter(ImageFilter.GaussianBlur(.6))
        b = io.BytesIO(); img.save(b, 'JPEG', quality=70); b.seek(0)
        c.drawImage(ImageReader(b), 0, 0, *A4); c.showPage()
    c.save()

def photo():
    img = paper((1500, 1500), PHOTO[1], PHOTO[0], hand=True)
    W, H = 1700, 1700; desk = Image.new('RGB', (W, H), (96, 74, 58))
    m = Image.new('L', img.size, 255)
    desk.paste(img.rotate(-2.5, expand=True, resample=Image.BICUBIC), (70, 60), m.rotate(-2.5, expand=True))
    return desk.filter(ImageFilter.GaussianBlur(.5))

def pptx(path, slides):
    from pptx import Presentation
    from pptx.util import Inches
    p = Presentation()
    for i, (title, lines, notes, table) in enumerate(slides):
        s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = title
        tf = s.placeholders[1].text_frame; tf.text = lines[0]
        for l in lines[1:]: q = tf.add_paragraph(); q.text = l; q.level = 1 if l.startswith('For example') else 0
        if table:
            t = s.shapes.add_table(len(table), len(table[0]), Inches(1), Inches(5), Inches(8), Inches(1.5)).table
            for r, row in enumerate(table):
                for k, v in enumerate(row): t.cell(r, k).text = v
        if notes: s.notes_slide.notes_text_frame.text = notes
    p.save(path)

NET = [
  ('How the internet works', ['The internet is a global network of networks that share common rules.', 'A protocol is a set of rules that two computers follow to exchange data.'], 'A packet is a small block of data that travels on its own route. Say this slowly, because the rest depends on it.', None),
  ('IP addresses', ['An IP address is a number that identifies a device on a network.', 'For example, IPv4 addresses have 32 bits and IPv6 addresses have 128 bits.'], 'The exam often asks why IPv6 was needed: IPv4 ran out of addresses.', [['Version', 'Bits'], ['IPv4', '32'], ['IPv6', '128']]),
  ('TCP and UDP', ['TCP is a protocol that delivers data in order and resends lost packets.', 'UDP is a protocol that sends data without checking that it arrives.', 'Video calls use UDP because speed matters more than perfect delivery.'], '', [['Feature', 'TCP', 'UDP'], ['Ordered', 'Yes', 'No'], ['Speed', 'Slower', 'Faster']]),
  ('DNS', ['DNS is the system that turns domain names into IP addresses.', 'A resolver is a server that looks up names on behalf of your device.'], 'Caching is the storing of recent answers so that later lookups are faster.', None),
]
TOPICS = ['Trade routes', 'City planning', 'Bridges', 'Glass making', 'Printing', 'Clocks', 'Lenses', 'Steam power', 'Railways', 'Telegraphs']
def big():
    out = []
    for i in range(100):
        t = TOPICS[i // 10]; n = i % 10 + 1; k = f'{t.lower()} idea {i + 1}'
        out.append((f'{t}: part {n}', [f'Concept {i + 1} is a principle that engineers applied to {t.lower()} in stage {n} of the course.', f'Method {i + 101} is a technique that improved {t.lower()} by about {i + 3} percent.'], f'Remember that example {i + 201} is a case where {t.lower()} failed after {i + 11} years.' if i % 3 == 0 else '', None))
    return out

def docx(path):
    from docx import Document
    d = Document(); d.add_heading('The French Revolution', 0)
    for title, lines in [
      ('Causes', ['The Third Estate was the group of commoners who paid most of the taxes.', 'The financial crisis was a shortage of money caused by war debts and poor harvests.', 'Enlightenment ideas led people to question the power of the king.']),
      ('Key events', ['The Estates-General was a meeting of the three estates called by Louis XVI in 1789.', 'The storming of the Bastille on 14 July 1789 became a symbol of the revolution.', 'The Reign of Terror was a period in which thousands were executed between 1793 and 1794.']),
      ('Results', ['The monarchy was abolished in 1792 and France became a republic.', 'The Napoleonic Code was a set of laws that made citizens equal before the law.'])]:
        d.add_heading(title, 1)
        for l in lines: d.add_paragraph(l)
    t = d.add_table(rows=1, cols=2); t.rows[0].cells[0].text = 'Year'; t.rows[0].cells[1].text = 'Event'
    for y, e in [('1789', 'Bastille falls'), ('1792', 'Republic declared'), ('1804', 'Napoleon crowned')]:
        r = t.add_row().cells; r[0].text = y; r[1].text = e
    d.save(path)

def ocr(name, pages):
    h = hashlib.sha256(open(os.path.join(OUT, name), 'rb').read()).hexdigest()
    json.dump({str(i + 1): f'{t}\n\n' + '\n'.join(l) for i, (t, l) in enumerate(pages)}, open(os.path.join(OUT, 'ocr', h + '.json'), 'w'), indent=1)

if __name__ == '__main__':
    os.makedirs(os.path.join(OUT, 'ocr'), exist_ok=True)
    for f in os.listdir(os.path.join(OUT, 'ocr')): os.remove(os.path.join(OUT, 'ocr', f))
    j = lambda n: os.path.join(OUT, n)
    text_pdf(j('cell-biology.pdf')); scanned_pdf(j('rivers-scanned.pdf')); pptx(j('networks.pptx'), NET); pptx(j('engineering-100-slides.pptx'), big()); docx(j('french-revolution.docx'))
    img = photo(); img.save(j('economics-notes.jpg'), quality=85); img.save(j('economics-notes.png'))
    pillow_heif.register_heif_opener(); img.save(j('economics-notes.heic'), quality=60)
    os.remove(j('economics-notes.png'))
    open(j('photosynthesis.md'), 'w').write('# Photosynthesis\n\nPhotosynthesis is the process by which plants make glucose from carbon dioxide and water.\n\nChlorophyll is the green pigment that absorbs light energy.\n\n## Limiting factors\n\nA limiting factor is a condition that slows the reaction when it is in short supply. Light, carbon dioxide and temperature are the main ones.\n\n## Equation\n\n$6CO_2 + 6H_2O \\rightarrow C_6H_{12}O_6 + 6O_2$\n')
    ocr('rivers-scanned.pdf', SCAN); ocr('economics-notes.jpg', [PHOTO]); ocr('economics-notes.heic', [PHOTO])
