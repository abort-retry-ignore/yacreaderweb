// Turns scan-style file names into readable titles:
//   "100 Bullets 001 (1999) (G85 & Megan-Empire).cbr" -> "100 Bullets 001", years "1999"

const EXTENSION = /\.(cbr|cbz|cb7|cbt|pdf|epub|zip|rar|7z)$/i;
const YEARS = /\b((?:19|20)\d\d)(?:\s*[-–]\s*((?:19|20)\d\d))?\b/;
const GROUP = /\s*[([{][^()[\]{}]*[)\]}]/g;

function cleanTitle(name) {
  const base = String(name || '').trim().replace(EXTENSION, '');
  let text = base.replace(/_/g, ' ');
  if (!/\s/.test(text)) text = text.replace(/\./g, ' ');

  let years = '';
  let previous;
  do {
    previous = text;
    text = text.replace(GROUP, (group) => {
      const match = !years && group.match(YEARS);
      if (match) years = match[2] && match[2] !== match[1] ? `${match[1]}–${match[2]}` : match[1];
      return ' ';
    });
  } while (text !== previous);

  text = text.replace(/\s+/g, ' ').replace(/^[\s\-–]+|[\s\-–]+$/g, '');
  return { title: text || base, years: text ? years : '' };
}

// Clean titles for a whole listing. If two entries would end up looking the
// same, both keep their full name so they can still be told apart.
function cleanTitles(names) {
  const cleaned = names.map(cleanTitle);
  const counts = new Map();
  const key = (entry) => `${entry.title}|${entry.years}`.toLowerCase();
  cleaned.forEach((entry) => counts.set(key(entry), (counts.get(key(entry)) || 0) + 1));
  return cleaned.map((entry, index) => (
    counts.get(key(entry)) > 1
      ? { title: String(names[index] || '').trim().replace(EXTENSION, ''), years: '' }
      : entry
  ));
}

module.exports = { cleanTitle, cleanTitles };
