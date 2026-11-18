export const BOOKS = [
  ['Genesis',50],['Exodus',40],['Leviticus',27],['Numbers',36],['Deuteronomy',34],
  ['Joshua',24],['Judges',21],['Ruth',4],['1 Samuel',31],['2 Samuel',24],
  ['1 Kings',22],['2 Kings',25],['1 Chronicles',29],['2 Chronicles',36],['Ezra',10],
  ['Nehemiah',13],['Esther',10],['Job',42],['Psalms',150],['Proverbs',31],
  ['Ecclesiastes',12],['Song of Solomon',8],['Isaiah',66],['Jeremiah',52],['Lamentations',5],
  ['Ezekiel',48],['Daniel',12],['Hosea',14],['Joel',3],['Amos',9],['Obadiah',1],
  ['Jonah',4],['Micah',7],['Nahum',3],['Habakkuk',3],['Zephaniah',3],['Haggai',2],
  ['Zechariah',14],['Malachi',4],['Matthew',28],['Mark',16],['Luke',24],['John',21],
  ['Acts',28],['Romans',16],['1 Corinthians',16],['2 Corinthians',13],['Galatians',6],
  ['Ephesians',6],['Philippians',4],['Colossians',4],['1 Thessalonians',5],['2 Thessalonians',3],
  ['1 Timothy',6],['2 Timothy',4],['Titus',3],['Philemon',1],['Hebrews',13],['James',5],
  ['1 Peter',5],['2 Peter',3],['1 John',5],['2 John',1],['3 John',1],['Jude',1],['Revelation',22],
] as const;
export type Chapter = { book: string; chapter: number; key: string; testament: 'OT' | 'NT' };
export type Assignment = Chapter & { id: number; pass: number };
export type ReadingDay = { day: number; chapters: Assignment[] };
export type RecordValue = { checked: boolean; revision: number };
export type Progress = Record<number, RecordValue>;
export const CHAPTERS: Chapter[] = BOOKS.flatMap(([book, count], bookIndex) =>
  Array.from({ length: count }, (_, i) => ({ book, chapter: i + 1, key: `${book}:${i + 1}`, testament: bookIndex < 39 ? 'OT' as const : 'NT' as const })));
const old = CHAPTERS.filter(c => c.testament === 'OT');
const next = CHAPTERS.filter(c => c.testament === 'NT');
// Immutable plan v1: each testament cycles independently, preserving canonical order.
export const PLAN: ReadingDay[] = Array.from({ length: 360 }, (_, d) => ({
  day: d + 1,
  chapters: Array.from({ length: 5 }, (_, slot) => {
    const source = slot < 4 ? old : next;
    const offset = slot < 4 ? d * 4 + slot : d;
    return { ...source[offset % source.length], id: d * 5 + slot, pass: Math.floor(offset / source.length) + 1 };
  }),
}));
export function summarize(progress: Progress) {
  const read = PLAN.flatMap(d => d.chapters).filter(c => progress[c.id]?.checked);
  const completedDays = PLAN.filter(d => d.chapters.every(c => progress[c.id]?.checked)).length;
  const currentDay = PLAN.find(d => d.chapters.some(c => !progress[c.id]?.checked))?.day ?? null;
  return { completed: read.length, remaining: 1800 - read.length, completedDays, currentDay,
    percent: read.length / 1800 * 100, unique: new Set(read.map(c => c.key)).size };
}
export function readingLabel(chapters: Chapter[]): string {
  const groups: { book: string; start: number; end: number }[] = [];
  for (const c of chapters) {
    const last = groups.at(-1);
    if (last?.book === c.book && last.end + 1 === c.chapter) last.end = c.chapter;
    else groups.push({ book: c.book, start: c.chapter, end: c.chapter });
  }
  return groups.map(g => `${g.book} ${g.start}${g.end !== g.start ? `–${g.end}` : ''}`).join(', ');
}
