import type { Theme } from '../api';
import type { BoardShape, BoardTone } from './model';

export const boardTones: { value: BoardTone; name: string }[] = [
  { value: 'sand', name: 'Sand' }, { value: 'mint', name: 'Mint' }, { value: 'lilac', name: 'Lilac' },
  { value: 'clay', name: 'Clay' }, { value: 'slate', name: 'Slate' },
];

export const boardShapes: { value: BoardShape; name: string }[] = [
  { value: 'rectangle', name: 'Rectangle' }, { value: 'ellipse', name: 'Oval' }, { value: 'diamond', name: 'Diamond' },
];

const colors = {
  light: {
    sand: ['#f0dfae', '#bd9c56', '#3b3021'], mint: ['#cee6db', '#78a591', '#223d35'],
    lilac: ['#e1daf0', '#a196bb', '#362c47'], clay: ['#ead4cc', '#b8897c', '#46302c'],
    slate: ['#e0e6ec', '#8696a9', '#273748'],
  },
  dark: {
    sand: ['#52452b', '#b89b5d', '#f4e5bb'], mint: ['#293f3a', '#7ab19e', '#d5eee3'],
    lilac: ['#3d354c', '#a698c4', '#eae0fa'], clay: ['#49342f', '#bd8a7c', '#f4ddd5'],
    slate: ['#303b49', '#91a5bb', '#e0eaf5'],
  },
};

export function boardColor(tone: BoardTone = 'slate', theme: Theme) {
  const [fill, border, ink] = colors[theme][tone];
  return { fill, border, ink };
}
