// What a printed page says, read from its PDF (python3 with pypdf reads it).
import { execFile } from 'node:child_process';

/** The text of each page of a PDF. */
const READ = 'import io, json, sys, pypdf; print(json.dumps([p.extract_text() for p in pypdf.PdfReader(io.BytesIO(sys.stdin.buffer.read())).pages]))';
/** Not waited for in one block: the made-up server of the checks beside it is in this process and must go on answering. */
export const pagesOf = (pdf) =>
  new Promise((done, failed) => {
    const reader = execFile('python3', ['-I', '-c', READ], { maxBuffer: 1 << 26 }, (error, said) => (error ? failed(error) : done(JSON.parse(said))));
    reader.stdin.on('error', failed);
    reader.stdin.end(pdf);
  });
/** How many times a page has a word. The reader gives Arabic in the order it is drawn or in the order it is read, so it is looked for both ways. */
export const times = (text, word) => {
  const plain = text.normalize('NFKC').replace(/[\u064B-\u0652\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '');
  const count = (w) => plain.split(w).length - 1;
  return Math.max(count(word), count([...word].reverse().join('')));
};
export const says = (text, word) => times(text, word) > 0;
