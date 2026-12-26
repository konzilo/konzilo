// What a hero's choices write on its section, for a hero in a body and an article's opening alike. The default of a
// choice has no attribute, and `side` is absent where no picture stands beside the text.
export const heroAttributes = ({ side, height, place = 'center', align = 'start' }) => ({
  'data-konzilo-picture': side,
  'data-konzilo-height': height,
  'data-konzilo-place': place === 'center' ? undefined : place,
  'data-konzilo-align': align === 'start' ? undefined : align,
});
