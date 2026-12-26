// What a Hero's choices write on its section. The component and the design tool's live sample both write these, so
// they cannot drift apart. The default of a choice has no attribute, and side is absent when no picture stands beside the text.
export const heroAttributes = ({ side, height, place = 'center', align = 'start' }) => ({
  'data-konzilo-picture': side,
  'data-konzilo-height': height,
  'data-konzilo-place': place === 'center' ? undefined : place,
  'data-konzilo-align': align === 'start' ? undefined : align,
});
