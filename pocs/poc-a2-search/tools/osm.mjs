export function decodeOverpass(text) {
  try {
    return {...JSON.parse(text), truncated: false};
  } catch (error) {
    const lastCompleteElement = text.lastIndexOf('\n},\n{\n  "type":');
    if (lastCompleteElement < 0) throw error;
    return {...JSON.parse(text.slice(0, lastCompleteElement + 2) + '\n]}'), truncated: true};
  }
}

export const tileId = ({id, type}) => ({node: 1, way: 2, relation: 3}[type] * 2 ** 44 + id);
