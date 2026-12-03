import { Children, type ReactNode } from 'react';

const NBSP = '\u00a0';
const SHORT_WORDS = [
  'из-за', 'из-под', 'без', 'для', 'до', 'за', 'из', 'или', 'как', 'ко', 'над',
  'не', 'ни', 'об', 'от', 'по', 'под', 'при', 'про', 'со', 'что', 'а', 'в', 'во',
  'и', 'к', 'на', 'о', 'с', 'у', 'я',
];
const shortWords = new RegExp(
  `(?<![\\p{L}\\p{N}_-])(?:${SHORT_WORDS.join('|')}) +`,
  'giu',
);

export function typograf(text: string): string {
  let result = text
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[\t ]{2,}/g, ' ')
    .replace(/[\t ]+([,.!?;:…])/g, '$1')
    .replace(/(?<=\d) *[-–] *(?=\d)/g, '–')
    .replace(/ [-–] /g, ' — ')
    .replace(/\.{3}/g, '…');

  result = replaceQuotes(result)
    .replace(shortWords, (word) => `${word.trimEnd()}${NBSP}`)
    .replace(/ +((?:же|ли|бы)(?![\p{L}\p{N}_-]))/giu, `${NBSP}$1`)
    .replace(/(\d) +(?=\p{L})/gu, `$1${NBSP}`)
    .replace(/([№§]) +(?=\S)/g, `$1${NBSP}`);

  return result;
}

export function typografChildren(children: ReactNode): ReactNode {
  return Children.map(children, (child) => typeof child === 'string' ? typograf(child) : child);
}

function replaceQuotes(text: string): string {
  const opening = ['«', '„'];
  const closing = ['»', '“'];
  let depth = 0;

  return Array.from(text).map((character, index, characters) => {
    if (character !== '"') return character;
    const previous = characters[index - 1];
    const shouldOpen = !previous || /[\s([{<—–-]/.test(previous);
    if (shouldOpen) {
      const quote = opening[Math.min(depth, 1)];
      depth += 1;
      return quote;
    }
    depth = Math.max(0, depth - 1);
    return closing[depth];
  }).join('');
}
