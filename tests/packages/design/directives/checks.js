// The fixture design system's check of what its components hold: a series holds one list, which
// it says in words of its own, and a section on its raised surface holds something, which it
// gives by name, about the setting, with what would put it right.

export function componentProblems(name, attributes, blocks) {
  if (name === 'section' && attributes.surface === 'raised' && blocks.length === 0) {
    return [{ name: 'raised-empty', values: { surface: attributes.surface }, attribute: 'surface', acts: [{ act: 'unset', attribute: 'surface' }] }];
  }
  if (name !== 'list') return [];
  return blocks.filter((block) => block.type === 'list').length === 1 ? [] : ['a series holds one list'];
}
