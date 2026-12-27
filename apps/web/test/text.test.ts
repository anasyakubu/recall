import { describe, expect, it } from 'vitest';
import { findQuote } from '../src/data/passages';
import { plain } from '../src/data/store';
import { parsePages } from '../src/screens/generate';
import { toHtml } from '../src/ui/rich-text';

describe('Markdown from cards and files', () => {
  it.each(['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '[x](javascript:alert(1))', '<a href="javascript:alert(1)">x</a>', '<svg onload=alert(1)>', '<iframe src="https://example.com"></iframe>', '<span style="position:fixed">x</span>', '$<img src=x onerror=alert(1)>$', '![x](https://example.com/track.png)', '<form action="https://example.com"><input></form>'])('%s cannot run or load anything', (s) => {
    const box = document.createElement('div'); box.innerHTML = toHtml(s).html;
    expect(box.querySelector('script, img, iframe, svg, form, input')).toBeNull();
    for (const e of box.querySelectorAll('*')) for (const a of e.attributes) { expect(a.name).not.toMatch(/^on|^style$/); if (a.name === 'href') expect(a.value).not.toMatch(/javascript/i); }
  });
  it('keeps formatting and opens links outside the app', () => {
    const { html } = toHtml('**bold** and `code` and [link](https://example.com)');
    expect(html).toContain('<strong>bold</strong>'); expect(html).toContain('<code>code</code>'); expect(html).toContain('rel="noopener noreferrer"');
  });
  it('finds math but leaves prices alone', () => { expect(toHtml('$x^2$').needsMath).toBe(true); expect(toHtml('It costs $5 and $6').needsMath).toBe(false); });
  it('makes one plain line for lists', () => { expect(plain('**Osmosis** is $\\frac{a}{b}$\n- {{c1::water}}')).toBe('Osmosis is a / b - water'); });
});

describe('finding a citation in its page', () => {
  it('survives different spaces and line breaks', () => {
    const text = 'Water moves.\nOsmosis is the\n movement of   water.', at = findQuote(text, 'Osmosis is the movement of water.')!;
    expect(text.slice(...at)).toBe('Osmosis is the\n movement of   water');
  });
  it('says so when it is not there', () => { expect(findQuote('Something else', 'Osmosis is the movement of water.')).toBeNull(); });
});

describe('page ranges', () => {
  it.each([['1-3, 7', 10, [{ from: 0, to: 2 }, { from: 6, to: 6 }]], ['4', 4, [{ from: 3, to: 3 }]], ['8-20', 10, [{ from: 7, to: 9 }]], ['2 to 3', 5, [{ from: 1, to: 2 }]], ['0', 5, null], ['6', 5, null], ['3-1', 5, null], ['a', 5, null], ['', 5, null]])('%s of %i', (t, n, want) => { expect(parsePages(t, n)).toEqual(want); });
});
