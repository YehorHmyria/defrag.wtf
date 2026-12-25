/** New Year decorations: shown by the visitor's own date from 15 December to 10 January, then gone by themselves. */
export function isFestiveSeason(date = new Date()) {
  const m = date.getMonth(), d = date.getDate();
  return (m === 11 && d >= 15) || (m === 0 && d <= 10);
}

/** The year being greeted: next year in December, this year in January. */
export const greetedYear = (date = new Date()) => date.getFullYear() + (date.getMonth() === 11 ? 1 : 0);
