// The picture above the greeting on a signed-in Home (owner, 2026-12-06): a
// sorting belt, boxes and the app's own character with a scanner. The owner
// made the picture; it carries no company's name, mark or livery.
//
// It is decoration: the greeting under it says everything it says, so the
// alt text is empty and screen readers skip it. The width and height are the
// file's own, so the card keeps its place while the picture loads.

export const HOME_ART_SRC = 'assets/home-sorter.jpg';

export function homeArtMarkup() {
  return `<img class="home-art" src="${HOME_ART_SRC}" alt="" width="1120" height="630" decoding="async">`;
}
