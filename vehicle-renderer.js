import { paintColours } from './road-motion.js';

// Top-down car drawings for the 2D map, one image URL per paint colour. The nose points north, like SUMO's angle 0.
export function createCarSprites() {
  return paintColours.map((colour) => {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 88;
    const ctx = canvas.getContext('2d');
    const box = (x, y, width, height, radius, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, radius);
      ctx.fill();
    };
    box(9, 8, 33, 75, 10, '#00000055');
    for (const [x, y] of [[5, 20], [35, 20], [5, 61], [35, 61]]) box(x, y, 8, 15, 2, '#14202b');
    box(10, 5, 28, 76, 9, '#eff5f5');
    box(12, 7, 24, 72, 8, colour);
    box(14, 11, 20, 14, 5, '#ffffff28');
    box(14, 28, 20, 15, 4, '#173449');
    box(16, 30, 15, 3, 1, '#a7d6e1');
    box(15, 44, 18, 16, 3, colour);
    box(14, 61, 20, 10, 3, '#234356');
    for (const x of [12, 30]) {
      box(x, 11, 6, 4, 1, '#fff7cc');
      box(x, 73, 6, 4, 1, '#ad312c');
    }
    return canvas.toDataURL();
  });
}
