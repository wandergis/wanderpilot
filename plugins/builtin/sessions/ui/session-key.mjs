/**
 * The short id shown on a session row, and the filter that lets people type it.
 *
 * Kept out of `sessions.mjs` because both halves have to agree: the string the row
 * prints is the string the search has to accept. They lived in different closures
 * until a user tried to search by the id they could see on screen and got nothing.
 */

/**
 * Four of the timestamp, then four of the random group: `01a2-17f4`.
 *
 * Not the first eight characters of the uuid. Session ids are UUIDv7, whose leading
 * bits are a millisecond timestamp — two sessions started in the same second share
 * the whole first group, and an earlier version of this printed the same label on
 * two adjacent rows. The hyphen keeps the two halves from reading as one number.
 */
export function shortId(id) {
  const [stamp = "", random = ""] = String(id ?? "").split("-");
  return `${stamp.slice(0, 4)}-${random.slice(0, 4)}`;
}

/**
 * Whether a session matches what the user typed into the filter.
 *
 * Searches the name, the first message, and the short id — in both spellings. The
 * id is the one thing that tells two identically-named sessions apart, so it is
 * useless if it cannot be typed; and nobody types the hyphen in the middle of a
 * token, so `09ac` also has to work.
 */
export function matchesFilter(session, filter) {
  if (!filter) return true;
  const key = shortId(session.id).toLowerCase();
  const haystack = `${session.name ?? ""} ${session.firstMessage ?? ""} ${key} ${key.replace(
    "-",
    "",
  )}`;
  // Both sides lowered. Lowering only the haystack made an upper-case id — the
  // form the row prints in some fonts — silently match nothing.
  return haystack.toLowerCase().includes(String(filter).toLowerCase());
}